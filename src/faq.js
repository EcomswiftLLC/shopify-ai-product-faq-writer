'use strict';

const NAMESPACE = 'custom';
const KEY = 'faq';
const MAX_ITEMS = 10;
const MAX_QUESTION = 200;
const MAX_ANSWER = 800;

const norm = (text) => String(text).toLowerCase().replace(/\s+/g, ' ').trim();

// Reads the stored metafield value. state is 'missing' (nothing stored), 'invalid'
// (stored but not a list of question/answer pairs) or 'ok'.
function parseStored(value) {
  const raw = String(value || '').trim();
  if (!raw) return { state: 'missing', items: [] };
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { state: 'invalid', items: [] };
  }
  const valid = Array.isArray(data) && data.every((e) => e && typeof e.question === 'string' && typeof e.answer === 'string');
  if (!valid) return { state: 'invalid', items: [] };
  return { state: 'ok', items: data.map((e) => ({ question: e.question.trim(), answer: e.answer.trim() })) };
}

// The editable form used in the review CSV:  Q: ...  /  A: ...  with a blank line between pairs.
function faqToText(items) {
  return items.map((i) => `Q: ${i.question}\nA: ${i.answer}`).join('\n\n');
}

function textToFaq(text) {
  const items = [];
  let current = null;
  let field = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const q = /^Q\s*:\s*(.*)$/i.exec(line);
    const a = /^A\s*:\s*(.*)$/i.exec(line);
    if (q) {
      if (current && !current.answer) return { items: [], error: `The question "${current.question}" has no answer.` };
      current = { question: q[1].trim(), answer: '' };
      items.push(current);
      field = 'question';
    } else if (a) {
      if (!current) return { items: [], error: 'An answer line (A:) comes before any question (Q:).' };
      if (current.answer) return { items: [], error: `The question "${current.question}" has two answers.` };
      current.answer = a[1].trim();
      field = 'answer';
    } else if (current && field) {
      current[field] = `${current[field]} ${line}`.trim();
    } else {
      return { items: [], error: 'Text before the first question. Each entry starts with "Q:".' };
    }
  }
  if (current && !current.answer) return { items: [], error: `The question "${current.question}" has no answer.` };
  return { items, error: null };
}

// Problems that stop a write. An empty list means the entries can be stored.
function validateItems(items) {
  const problems = [];
  if (!items.length) problems.push('no questions');
  if (items.length > MAX_ITEMS) problems.push(`more than ${MAX_ITEMS} questions`);
  const seen = new Set();
  items.forEach((item, i) => {
    const label = `entry ${i + 1}`;
    if (!item.question) problems.push(`${label}: empty question`);
    else if (item.question.length > MAX_QUESTION) problems.push(`${label}: question over ${MAX_QUESTION} characters`);
    if (!item.answer) problems.push(`${label}: empty answer`);
    else if (item.answer.length > MAX_ANSWER) problems.push(`${label}: answer over ${MAX_ANSWER} characters`);
    if (/<[a-z/!]/i.test(`${item.question} ${item.answer}`)) problems.push(`${label}: contains HTML tags`);
    const key = norm(item.question);
    if (key && seen.has(key)) problems.push(`${label}: repeats an earlier question`);
    seen.add(key);
  });
  return problems;
}

const toValue = (items) => JSON.stringify(items.map((i) => ({ question: i.question, answer: i.answer })));

module.exports = {
  NAMESPACE, KEY, MAX_ITEMS, MAX_QUESTION, MAX_ANSWER,
  norm, parseStored, faqToText, textToFaq, validateItems, toValue,
};
