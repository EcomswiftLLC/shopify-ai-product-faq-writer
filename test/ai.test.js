'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { buildRequest, draftFaq } = require('../src/ai');
const { ANSWER, product, fakeAnthropic, message } = require('./helpers');

test('the default request asks for structured output with the refusal fallback', () => {
  const request = buildRequest('Title: x', { tone: 'calm', language: 'German', count: 5 });
  assert.strictEqual(request.model, 'claude-opus-5-5');
  assert.strictEqual(request.fallbacks, 'default');
  assert.deepStrictEqual(request.betas, ['server-side-fallback-2026-07-01']);
  assert.strictEqual(request.output_config.format.type, 'json_schema');
  assert.match(request.messages[0].content, /up to 5 new entries[\s\S]*Tone: calm\nLanguage: German/);
  assert.doesNotMatch(request.messages[0].content, /existing_faq/);
});

test('the existing FAQ is sent so it is not repeated', () => {
  const request = buildRequest('Title: x', { existing: [{ question: 'Old?', answer: 'Yes.' }] });
  assert.match(request.messages[0].content, /<existing_faq>\nQ: Old\?\nA: Yes\.\n<\/existing_faq>/);
});

test('no fallback when switched off or for a model without it', () => {
  assert.strictEqual(buildRequest('t', { fallback: false }).fallbacks, undefined);
  assert.strictEqual(buildRequest('t', { model: 'claude-haiku-5-5' }).fallbacks, undefined);
});

test('a clean draft, a doubtful draft and a thin product', async () => {
  const run = (answer, existing) => draftFaq(fakeAnthropic(() => message(answer)), product(), existing);
  const clean = await run(ANSWER);
  assert.deepStrictEqual([clean.state, clean.items.length, clean.notes], ['drafted', 3, '']);

  const doubtful = await run({ ...ANSWER, faqs: [{ question: 'Is it waterproof?', answer: 'Yes, up to 40 cm deep.' }] });
  assert.strictEqual(doubtful.state, 'check');
  assert.match(doubtful.notes, /40.*waterproof/);

  const thin = await run({ enough_facts: false, faqs: [], missing: 'material' });
  assert.deepStrictEqual([thin.state, thin.items, thin.notes], ['needs-facts', [], 'not enough facts: material']);
});

test('existing entries come first and repeated questions are dropped', async () => {
  const existing = [{ question: 'What is the tote bag made of?', answer: 'Our own words.' }];
  const result = await draftFaq(fakeAnthropic(), product(), existing);
  assert.strictEqual(result.items.length, 3);
  assert.deepStrictEqual(result.items[0], existing[0]);
  assert.ok(result.items.slice(1).every((i) => i.answer !== 'It is made of cotton canvas.'));
});

test('a draft that would pass ten entries is trimmed and flagged', async () => {
  const existing = Array.from({ length: 9 }, (_, i) => ({ question: `Old ${i}?`, answer: 'Yes.' }));
  const result = await draftFaq(fakeAnthropic(), product(), existing);
  assert.strictEqual(result.items.length, 10);
  assert.strictEqual(result.state, 'check');
  assert.match(result.notes, /only 10 entries fit, 2 dropped/);
});

test('refusals, cut-offs and bad JSON are readable errors', async () => {
  const run = (response) => draftFaq(fakeAnthropic(() => response), product());
  await assert.rejects(run(message('', { stop_reason: 'refusal', stop_details: { category: 'bio' } })), /declined this product \(bio\)/);
  await assert.rejects(run(message('{', { stop_reason: 'max_tokens' })), /cut off/);
  await assert.rejects(run(message('nope')), /not valid JSON/);
});

test('over-long product text is not sent', async () => {
  const client = fakeAnthropic();
  await assert.rejects(draftFaq(client, product(1, { descriptionHtml: 'a'.repeat(21000) })), /over the/);
  assert.strictEqual(client.requests.length, 0);
});

test('the real SDK sends the expected request', async () => {
  const Anthropic = require('@anthropic-ai/sdk');
  const Client = Anthropic.default || Anthropic;
  let seen;
  const client = new Client({
    apiKey: 'test-key',
    maxRetries: 0,
    fetch: async (url, init) => {
      seen = { url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) };
      return new Response(JSON.stringify(message(ANSWER)), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  const result = await draftFaq(client, product());
  assert.strictEqual(result.state, 'drafted');
  assert.match(seen.url, /\/v1\/messages/);
  assert.match(seen.headers.get('anthropic-beta'), /server-side-fallback-2026-07-01/);
  assert.strictEqual(seen.body.fallbacks, 'default');
  assert.strictEqual(seen.body.model, 'claude-opus-5-5');
  assert.strictEqual(seen.body.output_config.format.type, 'json_schema');
});
