'use strict';

// Test doubles: a fake Shopify Admin client holding products in memory, and a fake
// Anthropic client that returns canned structured output.

function product(n = 1, extra = {}) {
  return {
    id: `gid://shopify/Product/${n}`,
    title: 'Canvas Tote Bag',
    descriptionHtml: '<p>A tote bag in cotton canvas with an inner pocket.</p>',
    productType: 'Bags',
    vendor: 'Acme',
    tags: ['cotton canvas', 'inner pocket'],
    options: [{ name: 'Color', values: ['Natural', 'Black'] }],
    faq: null,
    ...extra,
  };
}

const stored = (items) => ({ value: JSON.stringify(items) });

function fakeShopify(records, { reject = () => false, defined = false } = {}) {
  const calls = [];
  const state = { defined };
  return {
    calls,
    records,
    state,
    async query(query, variables) {
      calls.push({ query, variables });
      if (query.includes('FaqWriterProductsById')) {
        return { nodes: variables.ids.map((id) => records.find((r) => r.id === id) || null) };
      }
      if (query.includes('FaqWriterProducts(')) {
        const start = variables.after ? Number(variables.after) : 0;
        const nodes = records.slice(start, start + variables.first).map((r) => ({ ...r }));
        const end = start + nodes.length;
        return { products: { nodes, pageInfo: { hasNextPage: end < records.length, endCursor: String(end) } } };
      }
      if (query.includes('FaqWriterDefine')) {
        if (state.defined) {
          return { metafieldDefinitionCreate: { createdDefinition: null, userErrors: [{ field: ['definition'], message: 'Taken', code: 'TAKEN' }] } };
        }
        state.defined = true;
        return { metafieldDefinitionCreate: { createdDefinition: { id: 'gid://shopify/MetafieldDefinition/1' }, userErrors: [] } };
      }
      if (query.includes('FaqWriterSet')) {
        const [{ ownerId, value }] = variables.metafields;
        if (reject(ownerId)) return { metafieldsSet: { metafields: [], userErrors: [{ field: ['metafields', '0'], message: 'Rejected', code: 'INVALID_VALUE' }] } };
        records.find((r) => r.id === ownerId).faq = { value };
        return { metafieldsSet: { metafields: [{ id: 'gid://shopify/Metafield/1' }], userErrors: [] } };
      }
      throw new Error(`Unexpected query: ${query.slice(0, 40)}`);
    },
  };
}

const ANSWER = {
  enough_facts: true,
  faqs: [
    { question: 'What is the tote bag made of?', answer: 'It is made of cotton canvas.' },
    { question: 'Does the tote bag have a pocket?', answer: 'Yes, there is an inner pocket.' },
    { question: 'Which colors does it come in?', answer: 'It comes in Natural and Black.' },
  ],
  missing: '',
};

function message(json, extra = {}) {
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [{ type: 'text', text: typeof json === 'string' ? json : JSON.stringify(json) }],
    usage: { input_tokens: 10, output_tokens: 10 },
    ...extra,
  };
}

function fakeAnthropic(respond = () => message(ANSWER)) {
  const requests = [];
  const create = async (request) => {
    requests.push(request);
    return respond(request, requests.length);
  };
  return { requests, messages: { create }, beta: { messages: { create } } };
}

function io() {
  const out = [];
  const files = new Map();
  return {
    files,
    text: () => out.join(''),
    deps: {
      env: {},
      out: (t) => out.push(t),
      err: () => {},
      readFile: (p) => {
        if (!files.has(p)) throw new Error(`no file ${p}`);
        return files.get(p);
      },
      writeFile: (p, t) => files.set(p, t),
    },
  };
}

module.exports = { ANSWER, product, stored, fakeShopify, fakeAnthropic, message, io };
