const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const file = () => path.join(app.getPath('userData'), 'memory.json');
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

function list() {
  try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return []; }
}

function save(items) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(items, null, 2));
}

function add(text) {
  const fact = text.trim().replace(/[.!]+$/, '');
  if (!fact) return null;
  const items = list().filter((m) => norm(m.text) !== norm(fact));
  items.push({ text: fact, at: new Date().toISOString() });
  save(items.slice(-200));
  return fact;
}

function remove(query) {
  const words = norm(query).split(' ').filter((w) => w.length > 2);
  const items = list();
  let best = -1, bestScore = 0;
  items.forEach((m, i) => {
    const t = norm(m.text);
    const score = words.filter((w) => t.includes(w)).length;
    if (score > bestScore) { best = i; bestScore = score; }
  });
  if (best < 0) return null;
  const [gone] = items.splice(best, 1);
  save(items);
  return gone.text;
}

function clear() { save([]); }

function forPrompt() {
  const items = list();
  if (!items.length) return '';
  return ' Things the user asked you to remember (use them when relevant): ' + items.map((m) => `- ${m.text}`).join(' ');
}

module.exports = { list, add, remove, clear, forPrompt };
