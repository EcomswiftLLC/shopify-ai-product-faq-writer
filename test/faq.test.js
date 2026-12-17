'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { parseStored, faqToText, textToFaq, validateItems, toValue } = require('../src/faq');
const { auditProducts } = require('../src/audit');
const { checkFaqs } = require('../src/checks');
const { product, stored } = require('./helpers');

const item = (n) => ({ question: `Question ${n}?`, answer: `Answer ${n}.` });

test('stored values are missing, invalid or ok', () => {
  assert.strictEqual(parseStored('').state, 'missing');
  assert.strictEqual(parseStored(null).state, 'missing');
  assert.strictEqual(parseStored('{oops').state, 'invalid');
  assert.strictEqual(parseStored('{"question":"a"}').state, 'invalid');
  assert.strictEqual(parseStored('[{"question":"a"}]').state, 'invalid');
  const ok = parseStored('[{"question":" a? ","answer":" b "}]');
  assert.deepStrictEqual(ok, { state: 'ok', items: [{ question: 'a?', answer: 'b' }] });
});

test('the review text round-trips', () => {
  const items = [item(1), item(2)];
  assert.deepStrictEqual(textToFaq(faqToText(items)), { items, error: null });
});

test('review text accepts wrapped lines and lower-case markers', () => {
  const { items, error } = textToFaq('q: Is it big?\na: It is\n  quite big.\n\nQ: Colour?\nA: Black.');
  assert.strictEqual(error, null);
  assert.deepStrictEqual(items, [{ question: 'Is it big?', answer: 'It is quite big.' }, { question: 'Colour?', answer: 'Black.' }]);
});

test('review text errors are readable', () => {
  assert.match(textToFaq('hello').error, /Text before the first question/);
  assert.match(textToFaq('A: x').error, /before any question/);
  assert.match(textToFaq('Q: One?').error, /has no answer/);
  assert.match(textToFaq('Q: One?\nQ: Two?\nA: x').error, /"One\?" has no answer/);
  assert.match(textToFaq('Q: One?\nA: x\nA: y').error, /two answers/);
});

test('validation catches empty, long, repeated and HTML entries', () => {
  assert.deepStrictEqual(validateItems([item(1), item(2)]), []);
  assert.match(validateItems([]).join(), /no questions/);
  assert.match(validateItems(Array.from({ length: 11 }, (_, i) => item(i))).join(), /more than 10/);
  assert.match(validateItems([{ question: '', answer: 'x' }]).join(), /empty question/);
  assert.match(validateItems([{ question: 'x?', answer: 'a'.repeat(801) }]).join(), /over 800/);
  assert.match(validateItems([{ question: 'x?', answer: '<b>x</b>' }]).join(), /HTML/);
  assert.match(validateItems([item(1), { question: ' QUESTION 1? ', answer: 'z' }]).join(), /repeats/);
});

test('toValue stores only question and answer', () => {
  assert.strictEqual(toValue([{ question: 'q?', answer: 'a', extra: 1 }]), '[{"question":"q?","answer":"a"}]');
});

test('the audit flags missing, invalid and thin FAQs and passes complete ones', () => {
  const products = [
    product(1),
    product(2, { faq: { value: 'not json' } }),
    product(3, { faq: stored([item(1)]) }),
    product(4, { faq: stored([item(1), item(2), item(3)]) }),
  ];
  const flagged = auditProducts(products);
  assert.deepStrictEqual(flagged.map((f) => [f.product.id.slice(-1), f.issues[0], f.count]), [['1', 'missing', 0], ['2', 'invalid', 0], ['3', 'thin', 1]]);
  assert.strictEqual(auditProducts(products, { minFaqs: 1 }).length, 2);
});

test('checks flag invented numbers, claims and missing question marks', () => {
  const facts = 'Title: Tote\nTags: cotton canvas';
  assert.deepStrictEqual(checkFaqs([{ question: 'What is it made of?', answer: 'Cotton canvas.' }], facts), []);
  const problems = checkFaqs([
    { question: 'Is it waterproof', answer: 'Yes, and it holds 20 litres with free shipping.' },
  ], facts).join(' | ');
  assert.match(problems, /numbers not in the product facts: 20/);
  assert.match(problems, /claims not in the product facts: waterproof, free shipping/);
  assert.match(problems, /1 question\(s\) do not end with a question mark/);
});

test('policy words are flagged when the facts say nothing about them', () => {
  const problems = checkFaqs([{ question: 'Can I return it?', answer: 'Returns are accepted within the window.' }], 'Title: Tote').join();
  assert.match(problems, /claims not in the product facts: return/);
});
