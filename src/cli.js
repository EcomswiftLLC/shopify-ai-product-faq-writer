'use strict';

const fs = require('fs');
const { ShopifyGraphQLClient } = require('./graphql-client');
const { fetchAllProducts, fetchProducts, defineFaqMetafield, writeFaq } = require('./catalog');
const { auditProducts, DEFAULT_MIN_FAQS } = require('./audit');
const { draftFaq, DEFAULT_MODEL } = require('./ai');
const { sourceHash, storedFaq } = require('./text');
const { draftsToCsv, parseDraftsCsv, planApply, isApproved } = require('./drafts');
const pkg = require('../package.json');

const HELP = `spfaq - draft product FAQs from your product facts, review them, publish to a metafield

Usage:
  spfaq setup [--write]
  spfaq audit [--query <search>] [--min-faqs <n>] [--json]
  spfaq draft --out <faqs.csv> [--query <search>] [--min-faqs <n>] [--limit <n>] [--count <n>]
              [--tone <text>] [--language <name>] [--model <id>] [--no-fallback]
  spfaq apply <faqs.csv> [--write] [--force]
  spfaq --help | --version

Commands:
  setup   Create the product metafield custom.faq (JSON) that holds the entries. Dry run unless --write.
  audit   List products with no FAQ, an unreadable FAQ or fewer than --min-faqs entries. Read-only, no AI.
  draft   Have Claude draft entries for those products into a CSV. Nothing in the store changes.
  apply   Publish the rows you marked "yes" in the approve column. Dry run unless --write is given.

Options:
  --query <search>   Shopify product search, for example "status:active"
  --min-faqs <n>     Products with fewer entries than this are thin (default ${DEFAULT_MIN_FAQS})
  --limit <n>        draft: stop after n flagged products
  --count <n>        draft: new entries to ask for per product (default 4)
  --tone <text>      draft: for example "plain and friendly"
  --language <name>  draft: for example "German"
  --model <id>       draft: Claude model (default ${DEFAULT_MODEL})
  --no-fallback      draft: do not use the server-side refusal fallback
  --out <file>       draft: CSV file to write
  --json             audit: machine-readable report
  --write            setup, apply: actually change the store
  --force            apply: write even if the product changed or its stored FAQ is unreadable

Environment:
  SHOPIFY_STORE_DOMAIN        my-store.myshopify.com
  SHOPIFY_ADMIN_ACCESS_TOKEN  Admin API token (see README for scopes)
  ANTHROPIC_API_KEY           Claude API key (draft only)
`;

const VALUED = new Set(['query', 'min-faqs', 'limit', 'count', 'tone', 'language', 'model', 'out']);
const SWITCHES = new Set(['json', 'no-fallback', 'write', 'force', 'help', 'version']);

// Unknown options are an error, so a typo such as --wrte never silently changes what runs.
function parseArgs(argv) {
  const args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      args._.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (VALUED.has(name)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`--${name} needs a value`);
      args.flags[name] = value;
      i += 1;
    } else if (SWITCHES.has(name)) {
      args.flags[name] = true;
    } else {
      throw new Error(`Unknown option --${name}. Run spfaq --help.`);
    }
  }
  return args;
}

function positive(args, name, fallback) {
  if (args.flags[name] === undefined) return fallback;
  const n = Number(args.flags[name]);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} must be a positive whole number`);
  return n;
}

function shopifyClient(deps) {
  if (deps.shopify) return deps.shopify;
  const { env } = deps;
  if (!env.SHOPIFY_STORE_DOMAIN || !env.SHOPIFY_ADMIN_ACCESS_TOKEN) {
    throw new Error('Set SHOPIFY_STORE_DOMAIN and SHOPIFY_ADMIN_ACCESS_TOKEN first (see README).');
  }
  return new ShopifyGraphQLClient({ shop: env.SHOPIFY_STORE_DOMAIN, accessToken: env.SHOPIFY_ADMIN_ACCESS_TOKEN });
}

function anthropicClient(deps) {
  if (deps.anthropic) return deps.anthropic;
  // Loaded only for `draft`, so the other commands work without any AI credentials.
  const Anthropic = require('@anthropic-ai/sdk');
  const AnthropicClient = Anthropic.default || Anthropic;
  return new AnthropicClient();
}

async function flaggedProducts(args, shopify) {
  const minFaqs = positive(args, 'min-faqs', DEFAULT_MIN_FAQS);
  const products = await fetchAllProducts(shopify, { query: args.flags.query || null });
  return { scanned: products.length, flagged: auditProducts(products, { minFaqs }) };
}

async function runSetup(args, deps) {
  if (!args.flags.write) {
    deps.out('Dry run: would create the product metafield definition custom.faq (type JSON). Add --write to create it.\n');
    return 0;
  }
  const result = await defineFaqMetafield(shopifyClient(deps));
  deps.out(result.created
    ? 'Created the product metafield definition custom.faq.\n'
    : 'The product metafield definition custom.faq already exists. Nothing to do.\n');
  return 0;
}

async function runAudit(args, deps) {
  const { scanned, flagged } = await flaggedProducts(args, shopifyClient(deps));
  if (args.flags.json) {
    deps.out(`${JSON.stringify({
      scanned,
      flagged: flagged.map(({ product, count, issues }) => ({ id: product.id, title: product.title, entries: count, issues })),
    }, null, 2)}\n`);
  } else {
    deps.out(`Scanned ${scanned} product(s): ${flagged.length} need a product FAQ.\n`);
    for (const { product, count, issues } of flagged) {
      deps.out(`  ${issues.join(', ').padEnd(10)} ${String(count).padStart(2)} entries  ${product.title}\n`);
    }
  }
  return flagged.length ? 1 : 0;
}

async function runDraft(args, deps) {
  const outPath = args.flags.out;
  if (!outPath) throw new Error('draft needs --out <file.csv>');
  const limit = positive(args, 'limit', Infinity);
  const ai = {
    model: args.flags.model || DEFAULT_MODEL,
    fallback: !args.flags['no-fallback'],
    tone: args.flags.tone || null,
    language: args.flags.language || null,
    count: positive(args, 'count', 4),
  };
  const shopify = shopifyClient(deps);
  const anthropic = anthropicClient(deps);
  const todo = (await flaggedProducts(args, shopify)).flagged.slice(0, limit);
  if (!todo.length) {
    deps.out('Nothing to draft: every matching product has enough FAQ entries.\n');
    return 0;
  }

  const rows = [];
  const counts = { drafted: 0, check: 0, 'needs-facts': 0 };
  let failed = 0;
  for (const [index, { product, stored, issues }] of todo.entries()) {
    deps.err(`Writing ${index + 1}/${todo.length}: ${product.title}\n`);
    try {
      const result = await draftFaq(anthropic, product, stored.items, ai);
      counts[result.state] += 1;
      const unreadable = issues.includes('invalid') ? 'the stored FAQ is not readable and is replaced only with --force' : '';
      rows.push({
        productId: product.id,
        productTitle: product.title,
        issues: issues.join(', '),
        items: result.items,
        notes: [result.notes, unreadable].filter(Boolean).join('; '),
        currentJson: storedFaq(product),
        sourceHash: sourceHash(product),
      });
    } catch (err) {
      failed += 1;
      deps.out(`  not drafted  ${product.title}: ${err.message}\n`);
    }
    // Save after every product, so an interrupted run keeps the work already paid for.
    deps.writeFile(outPath, draftsToCsv(rows));
  }

  deps.out(`Wrote ${rows.length} row(s) to ${outPath}: ${counts.drafted} drafted, ${counts.check} to check, ${counts['needs-facts']} need more facts.\n`);
  if (failed) deps.out(`${failed} product(s) could not be drafted.\n`);
  deps.out(`Review the file, put "yes" in the approve column, then run: spfaq apply ${outPath}\n`);
  return failed ? 1 : 0;
}

async function runApply(args, deps) {
  const file = args._[1];
  if (!file) throw new Error('apply needs a drafts CSV file');
  const { rows, error } = parseDraftsCsv(deps.readFile(file));
  if (error) throw new Error(error);
  const approved = rows.filter(isApproved);
  if (!approved.length) {
    deps.out('No approved rows. Put "yes" in the approve column for the rows you want to publish.\n');
    return 0;
  }

  const shopify = shopifyClient(deps);
  const ids = [...new Set(approved.map((r) => r.product_id).filter((id) => /^gid:\/\/shopify\/Product\/\d+$/.test(id)))];
  const products = await fetchProducts(shopify, ids);
  const plan = planApply(rows, products, { force: Boolean(args.flags.force) });

  for (const item of plan.invalid) deps.out(`  invalid  row ${item.line}  ${item.label}: ${item.reason}\n`);
  for (const item of plan.skip) deps.out(`  skip     row ${item.line}  ${item.label}: ${item.reason}\n`);

  if (!args.flags.write) {
    for (const item of plan.write) deps.out(`  write    row ${item.line}  ${item.label} (${item.count} entries)\n`);
    deps.out(`Dry run: ${plan.write.length} to write, ${plan.skip.length} skipped, ${plan.invalid.length} invalid. Add --write to apply.\n`);
    return plan.invalid.length ? 1 : 0;
  }

  let written = 0;
  let failed = 0;
  for (const item of plan.write) {
    const problem = await writeFaq(shopify, item.productId, item.value);
    if (problem) {
      failed += 1;
      deps.out(`  failed   row ${item.line}  ${item.label}: ${problem}\n`);
    } else {
      written += 1;
      deps.out(`  written  row ${item.line}  ${item.label} (${item.count} entries)\n`);
    }
  }
  deps.out(`Written ${written}, failed ${failed}, skipped ${plan.skip.length}, invalid ${plan.invalid.length}.\n`);
  return failed || plan.invalid.length ? 1 : 0;
}

const COMMANDS = new Map([['setup', runSetup], ['audit', runAudit], ['draft', runDraft], ['apply', runApply]]);

async function run(argv, overrides = {}) {
  const deps = {
    env: process.env,
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
    readFile: (path) => fs.readFileSync(path, 'utf8'),
    // A byte-order mark makes spreadsheet programs read accented and non-Latin text as UTF-8.
    writeFile: (path, text) => fs.writeFileSync(path, `﻿${text}`),
    ...overrides,
  };
  const args = parseArgs(argv);
  const command = args._[0];
  if (args.flags.version) {
    deps.out(`${pkg.version}\n`);
    return 0;
  }
  if (!command || args.flags.help || command === 'help') {
    deps.out(HELP);
    return 0;
  }
  if (!COMMANDS.has(command)) throw new Error(`Unknown command "${command}". Run spfaq --help.`);
  return COMMANDS.get(command)(args, deps);
}

module.exports = { run, parseArgs };
