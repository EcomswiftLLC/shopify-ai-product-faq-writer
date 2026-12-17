'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { run, parseArgs } = require('../src/cli');
const { parseDraftsCsv } = require('../src/drafts');
const { product, stored, fakeShopify, fakeAnthropic, message, io } = require('./helpers');

const catalog = () => [
  product(1),
  product(2, { title: 'Linen Market Bag' }),
  product(3, { title: 'Complete Bag', faq: stored([1, 2, 3].map((n) => ({ question: `Q${n}?`, answer: `A${n}.` }))) }),
];

async function cli(args, { shopify = fakeShopify(catalog()), anthropic = fakeAnthropic(), files = {} } = {}) {
  const harness = io();
  for (const [name, text] of Object.entries(files)) harness.files.set(name, text);
  const code = await run(args, { ...harness.deps, shopify, anthropic });
  return { code, text: harness.text(), files: harness.files, shopify };
}

// Puts "yes" in the approve cell of the first data row.
const approveFirst = (csv) => csv.split('\n').map((line, i) => (i === 1 ? `yes${line}` : line)).join('\n');

async function draftFirst(shopify, extra = {}) {
  const drafted = await cli(['draft', '--out', 'f.csv'], { shopify, ...extra });
  return approveFirst(drafted.files.get('f.csv'));
}

test('option parsing rejects typos and missing values', () => {
  assert.throws(() => parseArgs(['apply', '--wrte']), /Unknown option --wrte/);
  assert.throws(() => parseArgs(['draft', '--out']), /--out needs a value/);
  assert.deepStrictEqual(parseArgs(['audit', '--json']).flags, { json: true });
});

test('help, version and unknown commands', async () => {
  assert.match((await cli(['--help'])).text, /spfaq - draft product FAQs/);
  assert.match((await cli(['--version'])).text, /^1\.0\.0\n$/);
  await assert.rejects(cli(['nope']), /Unknown command "nope"/);
});

test('audit lists products that need a FAQ and exits 1', async () => {
  const result = await cli(['audit']);
  assert.strictEqual(result.code, 1);
  assert.match(result.text, /Scanned 3 product\(s\): 2 need a product FAQ\./);
  assert.match(result.text, /missing\s+0 entries\s+Canvas Tote Bag/);
  const json = JSON.parse((await cli(['audit', '--json'])).text);
  assert.deepStrictEqual(json.flagged.map((f) => f.title), ['Canvas Tote Bag', 'Linen Market Bag']);
});

test('audit exits 0 when every product has a FAQ', async () => {
  const result = await cli(['audit'], { shopify: fakeShopify([catalog()[2]]) });
  assert.strictEqual(result.code, 0);
});

test('setup is a dry run until --write, and is safe to repeat', async () => {
  const shopify = fakeShopify(catalog());
  const dry = await cli(['setup'], { shopify });
  assert.match(dry.text, /Dry run/);
  assert.strictEqual(shopify.calls.length, 0);
  assert.match((await cli(['setup', '--write'], { shopify })).text, /Created the product metafield definition/);
  assert.match((await cli(['setup', '--write'], { shopify })).text, /already exists/);
  const { definition } = shopify.calls[0].variables;
  assert.deepStrictEqual([definition.namespace, definition.key, definition.type, definition.ownerType], ['custom', 'faq', 'json', 'PRODUCT']);
});

test('draft needs --out and writes one row per flagged product', async () => {
  await assert.rejects(cli(['draft']), /needs --out/);
  const result = await cli(['draft', '--out', 'faqs.csv']);
  assert.strictEqual(result.code, 0);
  assert.match(result.text, /Wrote 2 row\(s\) to faqs\.csv: 2 drafted, 0 to check, 0 need more facts\./);
  const { rows, error } = parseDraftsCsv(result.files.get('faqs.csv'));
  assert.strictEqual(error, null);
  assert.strictEqual(rows.length, 2);
  assert.match(rows[0].faqs, /^Q: What is the tote bag made of\?\nA: It is made of cotton canvas\./);
  assert.strictEqual(rows[0].approve, '');
});

test('draft --limit stops early and a failed product is reported', async () => {
  const limited = await cli(['draft', '--out', 'f.csv', '--limit', '1']);
  assert.match(limited.text, /Wrote 1 row/);
  const failed = await cli(['draft', '--out', 'f.csv'], { anthropic: fakeAnthropic(() => message('nope')) });
  assert.strictEqual(failed.code, 1);
  assert.match(failed.text, /not drafted {2}Canvas Tote Bag: The response was not valid JSON/);
  assert.match(failed.text, /2 product\(s\) could not be drafted/);
});

test('the CSV is guarded against spreadsheet formulas', async () => {
  const anthropic = fakeAnthropic(() => message({ enough_facts: true, faqs: [{ question: '=2+2?', answer: 'Cotton canvas.' }], missing: '' }));
  const result = await cli(['draft', '--out', 'f.csv'], { anthropic });
  const { rows } = parseDraftsCsv(result.files.get('f.csv'));
  assert.match(rows[0].faqs, /^Q: =2\+2\?/);
});

test('apply: nothing approved means nothing happens', async () => {
  const shopify = fakeShopify(catalog());
  const { files } = await cli(['draft', '--out', 'f.csv'], { shopify });
  const result = await cli(['apply', 'f.csv'], { files: { 'f.csv': files.get('f.csv') }, shopify });
  assert.match(result.text, /No approved rows/);
});

test('apply: approved rows are a dry run first, then written with --write', async () => {
  const shopify = fakeShopify(catalog());
  const edited = await draftFirst(shopify);

  const dry = await cli(['apply', 'f.csv'], { files: { 'f.csv': edited }, shopify });
  assert.match(dry.text, /write {4}row 2 {2}Canvas Tote Bag \(3 entries\)/);
  assert.match(dry.text, /Dry run: 1 to write, 0 skipped, 0 invalid/);
  assert.strictEqual(shopify.records[0].faq, null);

  const live = await cli(['apply', 'f.csv', '--write'], { files: { 'f.csv': edited }, shopify });
  assert.strictEqual(live.code, 0);
  assert.match(live.text, /written {2}row 2/);
  const value = JSON.parse(shopify.records[0].faq.value);
  assert.strictEqual(value.length, 3);
  assert.deepStrictEqual(Object.keys(value[0]), ['question', 'answer']);
  assert.strictEqual(shopify.records[1].faq, null);
});

test('apply skips a product that changed after drafting unless --force', async () => {
  const shopify = fakeShopify(catalog());
  const edited = await draftFirst(shopify);
  shopify.records[0].descriptionHtml = '<p>Edited after drafting.</p>';
  const skipped = await cli(['apply', 'f.csv', '--write'], { files: { 'f.csv': edited }, shopify });
  assert.match(skipped.text, /skip {5}row 2 {2}Canvas Tote Bag: the product or its FAQ changed after drafting/);
  assert.strictEqual(shopify.records[0].faq, null);
  const forced = await cli(['apply', 'f.csv', '--write', '--force'], { files: { 'f.csv': edited }, shopify });
  assert.match(forced.text, /written/);
});

test('apply reports unreadable review text as invalid and writes nothing for it', async () => {
  const shopify = fakeShopify(catalog());
  const broken = (await draftFirst(shopify)).replace('Q: What is the tote bag made of?', 'What is the tote bag made of?');
  const result = await cli(['apply', 'f.csv', '--write'], { files: { 'f.csv': broken }, shopify });
  assert.strictEqual(result.code, 1);
  assert.match(result.text, /invalid {2}row 2.*Text before the first question/);
  assert.strictEqual(shopify.records[0].faq, null);
});

test('apply refuses to replace an unreadable stored FAQ without --force', async () => {
  const shopify = fakeShopify([product(1, { faq: { value: '{broken' } })]);
  const edited = await draftFirst(shopify);
  assert.match(edited, /not readable/);
  const skipped = await cli(['apply', 'f.csv', '--write'], { files: { 'f.csv': edited }, shopify });
  assert.match(skipped.text, /skip.*not a list of question and answer pairs/);
  assert.strictEqual(shopify.records[0].faq.value, '{broken');
  const forced = await cli(['apply', 'f.csv', '--write', '--force'], { files: { 'f.csv': edited }, shopify });
  assert.match(forced.text, /written/);
});

test('apply reports a store rejection as failed', async () => {
  const shopify = fakeShopify(catalog(), { reject: (id) => id.endsWith('/1') });
  const edited = await draftFirst(shopify);
  const result = await cli(['apply', 'f.csv', '--write'], { files: { 'f.csv': edited }, shopify });
  assert.strictEqual(result.code, 1);
  assert.match(result.text, /failed {3}row 2.*Rejected/);
});

test('a thin existing FAQ is kept and new entries are added after it', async () => {
  const shopify = fakeShopify([product(1, { faq: stored([{ question: 'Is it big?', answer: 'It is quite roomy.' }]) })]);
  const edited = await draftFirst(shopify);
  await cli(['apply', 'f.csv', '--write'], { files: { 'f.csv': edited }, shopify });
  const value = JSON.parse(shopify.records[0].faq.value);
  assert.strictEqual(value.length, 4);
  assert.strictEqual(value[0].question, 'Is it big?');
});
