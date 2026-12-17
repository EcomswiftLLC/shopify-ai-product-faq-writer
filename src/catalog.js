'use strict';

const { PRODUCTS, PRODUCTS_BY_ID, DEFINE_FAQ, SET_FAQ } = require('./queries');
const { NAMESPACE, KEY } = require('./faq');

const PAGE_SIZE = 50;

async function fetchAllProducts(client, { query = null } = {}) {
  const all = [];
  let after = null;
  do {
    const data = await client.query(PRODUCTS, { first: PAGE_SIZE, after, query });
    all.push(...data.products.nodes);
    after = data.products.pageInfo.hasNextPage ? data.products.pageInfo.endCursor : null;
  } while (after);
  return all;
}

async function fetchProducts(client, ids) {
  const byId = new Map();
  for (let i = 0; i < ids.length; i += PAGE_SIZE) {
    const data = await client.query(PRODUCTS_BY_ID, { ids: ids.slice(i, i + PAGE_SIZE) });
    for (const node of data.nodes) if (node && node.id) byId.set(node.id, node);
  }
  return byId;
}

// Creates the product metafield definition custom.faq (JSON) so themes and the editor can
// use it. Returns { created } or { exists }; throws with the store's message otherwise.
async function defineFaqMetafield(client) {
  const data = await client.query(DEFINE_FAQ, {
    definition: {
      name: 'Product FAQ',
      namespace: NAMESPACE,
      key: KEY,
      type: 'json',
      ownerType: 'PRODUCT',
      description: 'Questions and answers shown on the product page. A list of {question, answer} objects.',
    },
  });
  const errors = data.metafieldDefinitionCreate.userErrors;
  if (!errors.length) return { created: true };
  if (errors.every((e) => e.code === 'TAKEN')) return { exists: true };
  throw new Error(errors.map((e) => e.message).join('; '));
}

// Returns null on success, or the error message.
async function writeFaq(client, productId, value) {
  try {
    const data = await client.query(SET_FAQ, {
      metafields: [{ ownerId: productId, namespace: NAMESPACE, key: KEY, type: 'json', value }],
    });
    const errors = data.metafieldsSet.userErrors;
    return errors.length ? errors.map((e) => e.message).join('; ') : null;
  } catch (err) {
    return err.message;
  }
}

module.exports = { fetchAllProducts, fetchProducts, defineFaqMetafield, writeFaq };
