'use strict';

// Code-side checks on drafted FAQ entries. They catch common kinds of invented detail;
// they do not prove an answer is true.

// Wording that makes a promise a customer could hold the store to. Each is allowed only
// when the product facts already use it.
const CLAIMS = [
  'waterproof', 'water[- ]resistant', 'fireproof', 'shatterproof', 'unbreakable',
  'organic', 'vegan', 'cruelty[- ]free', 'biodegradable', 'recycled', 'recyclable', 'eco[- ]friendly', 'sustainable',
  'hypoallergenic', 'non[- ]toxic', 'bpa[- ]free', 'antibacterial', 'antimicrobial', 'dermatologist', 'clinically',
  'fda', 'certified', 'warranty', 'guarantee[d]?', 'lifetime', 'free shipping', 'free returns', 'money[- ]back',
  'returns?', 'refunds?', 'exchanges?', 'ships?', 'shipping', 'delivery', 'delivered', 'dishwasher', 'machine[- ]wash(?:able)?',
  'handmade', 'hand[- ]crafted', 'made in', 'imported', 'best[- ]selling', 'bestseller', 'award[- ]winning',
  'cure[sd]?', 'heals?', 'treats?', 'relieves?', 'prevents?', 'safe for', 'compatible',
  'cotton', 'linen', 'wool', 'silk', 'leather', 'polyester', 'nylon', 'cashmere', 'bamboo',
  'stainless', 'aluminium', 'aluminum', 'brass', 'sterling', 'solid gold', 'oak', 'walnut', 'ceramic', 'porcelain',
];

const CLAIM_PATTERNS = CLAIMS.map((c) => new RegExp(`(?<![\\p{L}])(?:${c})(?![\\p{L}])`, 'iu'));

const numbersIn = (text) => (String(text).match(/\d+(?:[.,]\d+)*/g) || []).map((n) => n.replace(/,(?=\d{3}\b)/g, ''));

// Returns a list of problems for the drafted entries; an empty list means nothing was flagged.
function checkFaqs(items, facts) {
  const problems = [];
  const text = items.map((i) => `${i.question} ${i.answer}`).join('\n');
  const known = new Set(numbersIn(facts));
  const numbers = [...new Set(numbersIn(text).filter((n) => !known.has(n)))];
  if (numbers.length) problems.push(`numbers not in the product facts: ${numbers.join(', ')}`);
  const claims = [];
  for (const pattern of CLAIM_PATTERNS) {
    const hit = pattern.exec(text);
    if (hit && !pattern.test(facts)) claims.push(hit[0].toLowerCase());
  }
  if (claims.length) problems.push(`claims not in the product facts: ${claims.join(', ')}`);
  const noMark = items.filter((i) => !/\?\s*$/.test(i.question)).length;
  if (noMark) problems.push(`${noMark} question(s) do not end with a question mark`);
  return problems;
}

module.exports = { checkFaqs, numbersIn };
