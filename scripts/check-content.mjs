// Checks data/content.json. Run: node scripts/check-content.mjs [file]
import { readFileSync } from 'node:fs';

const MAX_ACTION = 45;
const MAX_SAY = 80;
const MIN_CARDS = 5;
const RESERVED = ['about', 'my-cards']; // Screen addresses a behavior cannot use.

const repoFile = (path) => new URL(`../${path}`, import.meta.url);
const errors = [];
const fail = (message) => errors.push(message);

let content;
try {
  content = JSON.parse(readFileSync(process.argv[2] ?? repoFile('data/content.json'), 'utf8'));
} catch (error) {
  console.error(`Content check failed: ${error.message}`);
  process.exit(1);
}

if (content?.schemaVersion !== 1) fail('schemaVersion must be 1');

const FIELDS = {
  ages: { text: ['label'] },
  traits: { text: ['label'] },
  behaviors: { text: ['label'], tags: ['traits'] },
  sources: { text: ['title', 'author', 'url'] },
  cards: { text: ['action', 'say', 'sourceId'], tags: ['behaviors', 'ages', 'traits'] },
};

const lists = {};
const ids = {};
for (const [name, { text }] of Object.entries(FIELDS)) {
  lists[name] = [];
  ids[name] = new Set();
  if (!Array.isArray(content?.[name]) || !content[name].length) {
    fail(`${name}: missing or empty list`);
    continue;
  }
  content[name].forEach((item, i) => {
    const where = `${name}[${i}]${item?.id ? ` "${item.id}"` : ''}`;
    if (!item || typeof item !== 'object') { fail(`${where}: not an object`); return; }
    for (const field of ['id', ...text]) {
      if (typeof item[field] !== 'string' || !item[field].trim()) fail(`${where}: missing ${field}`);
    }
    if (typeof item.id === 'string' && item.id) {
      if (!/^[a-z0-9-]+$/.test(item.id)) fail(`${where}: id may use only a-z, 0-9 and -`);
      if (ids[name].has(item.id)) fail(`${where}: duplicate id`);
      ids[name].add(item.id);
    }
    lists[name].push([where, item]);
  });
}

for (const [name, { tags = [] }] of Object.entries(FIELDS)) {
  for (const [where, item] of lists[name]) {
    for (const field of tags) {
      if (!Array.isArray(item[field]) || !item[field].length) { fail(`${where}: missing ${field}`); continue; }
      for (const id of item[field]) if (!ids[field].has(id)) fail(`${where}: unknown id "${id}" in ${field}`);
      if (new Set(item[field]).size !== item[field].length) fail(`${where}: duplicate id in ${field}`);
    }
  }
}

for (const [where, { id }] of lists.behaviors) if (RESERVED.includes(id)) fail(`${where}: this id is reserved`);
for (const [where, { url }] of lists.sources) if (url && !/^https:\/\//.test(url)) fail(`${where}: url must start with https://`);

for (const [where, card] of lists.cards) {
  for (const [field, max] of [['action', MAX_ACTION], ['say', MAX_SAY]]) {
    const length = [...String(card[field] ?? '')].length;
    if (length > max) fail(`${where}: ${field} has ${length} characters, the limit is ${max}`);
  }
  if (card.sourceId && !ids.sources.has(card.sourceId)) fail(`${where}: unknown sourceId "${card.sourceId}"`);
}

const has = (list, id) => Array.isArray(list) && list.includes(id);
const counts = [];
for (const [, behavior] of lists.behaviors) {
  for (const [, age] of lists.ages) {
    for (const trait of Array.isArray(behavior.traits) ? behavior.traits : []) {
      const count = lists.cards.filter(([, card]) => has(card.behaviors, behavior.id)
        && has(card.ages, age.id) && has(card.traits, trait)).length;
      counts.push(count);
      if (count < MIN_CARDS) fail(`path ${behavior.id}/${age.id}/${trait}: ${count} cards, at least ${MIN_CARDS} needed`);
    }
  }
}

const versions = ['sw.js', 'js/app.js'].map((path) =>
  readFileSync(repoFile(path), 'utf8').match(/^const VERSION = '([^']+)'/m)?.[1]);
if (!versions[0] || versions[0] !== versions[1]) fail(`VERSION differs: sw.js ${versions[0]}, js/app.js ${versions[1]}`);

if (errors.length) {
  console.error(`Content check failed:\n${errors.map((error) => `- ${error}`).join('\n')}`);
  process.exit(1);
}
console.log(`Content check passed: ${lists.cards.length} cards, ${lists.sources.length} sources, `
  + `${counts.length} paths with ${Math.min(...counts)} to ${Math.max(...counts)} cards each.`);
