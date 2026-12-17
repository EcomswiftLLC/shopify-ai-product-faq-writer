'use strict';

const { storedFaq } = require('./text');
const { parseStored } = require('./faq');

const DEFAULT_MIN_FAQS = 3;

// Flags each product as missing a FAQ, holding an unreadable one, or having too few entries.
// Products that pass are left out.
function auditProducts(products, { minFaqs = DEFAULT_MIN_FAQS } = {}) {
  return products.map((product) => {
    const stored = parseStored(storedFaq(product));
    const issues = [];
    if (stored.state === 'missing') issues.push('missing');
    else if (stored.state === 'invalid') issues.push('invalid');
    else if (stored.items.length < minFaqs) issues.push('thin');
    return { product, stored, count: stored.items.length, issues };
  }).filter((r) => r.issues.length);
}

module.exports = { auditProducts, DEFAULT_MIN_FAQS };
