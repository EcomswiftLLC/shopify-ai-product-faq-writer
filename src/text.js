'use strict';

const crypto = require('crypto');

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', times: 'x', deg: '°' };

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body) => {
    if (body[0] !== '#') return ENTITIES[body.toLowerCase()] ?? match;
    const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : Number(body.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function htmlToText(html) {
  const stripped = String(html || '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|ul|ol|table)>|<br\s*\/?>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' ')
    .replace(/<[^>]*>/g, '');
  return decodeEntities(stripped)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

// The facts a FAQ may be built from. The store's current FAQ is not part of them: it is
// passed separately so the model can avoid repeating it.
function productFacts(product) {
  const options = (product.options || [])
    .filter((o) => !(o.name === 'Title' && o.values.length === 1 && o.values[0] === 'Default Title'))
    .map((o) => `${o.name}: ${o.values.join(', ')}`);
  const description = htmlToText(product.descriptionHtml);
  return [
    `Title: ${product.title}`,
    product.productType ? `Product type: ${product.productType}` : null,
    product.vendor ? `Vendor: ${product.vendor}` : null,
    product.tags && product.tags.length ? `Tags: ${product.tags.join(', ')}` : null,
    options.length ? `Options: ${options.join('; ')}` : null,
    description ? `Description:\n${description}` : null,
  ].filter(Boolean).join('\n');
}

const storedFaq = (product) => (product.faq && typeof product.faq.value === 'string' ? product.faq.value : '');

// Changes whenever anything a draft was based on changes, including the stored FAQ.
const sourceHash = (product) => `h${crypto.createHash('sha256')
  .update(`${productFacts(product)}\n${product.descriptionHtml || ''}\n${storedFaq(product)}`)
  .digest('hex').slice(0, 16)}`;

module.exports = { htmlToText, productFacts, storedFaq, sourceHash };
