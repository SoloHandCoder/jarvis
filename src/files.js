const fs = require('fs');
const path = require('path');
const os = require('os');

const home = os.homedir();
const ROOTS = {
  desktop: [path.join(home, 'Desktop'), path.join(home, 'OneDrive', 'Desktop')],
  documents: [path.join(home, 'Documents'), path.join(home, 'OneDrive', 'Documents')],
  downloads: [path.join(home, 'Downloads')],
  pictures: [path.join(home, 'Pictures'), path.join(home, 'OneDrive', 'Pictures')],
  videos: [path.join(home, 'Videos')],
  music: [path.join(home, 'Music')],
};
const SKIP = /^(node_modules|\.git|\.gradle|\.idea|\.vs|\.vscode|__pycache__|\$recycle\.bin|appdata|cache|caches|temp|tmp|build|dist|out|bin|obj|target|library|venv|\.venv|site-packages|browser_profile|user data|default)$|cache$|^crashpad|^blob_storage$/i;
// app internals that should never be the answer to "open ..."
const JUNK = /cache|crashpad|blob_storage|^local storage$|^session storage$|^indexeddb$|^gpu|^dawn/i;
const RUNNABLE = /\.(exe|msi|bat|cmd|ps1|vbs|vbe|js|jse|wsf|jar|scr|com|reg)$/i;

const norm = (s) => s.toLowerCase().replace(/\.[a-z0-9]{1,5}$/, '').replace(/[^a-z0-9]+/g, ' ').trim();

function score(query, name) {
  const q = norm(query), n = norm(name);
  if (!q || !n) return 0;
  if (n === q) return 100;
  if (n.replace(/ /g, '') === q.replace(/ /g, '')) return 95;
  if (n.startsWith(q)) return 85;
  if (n.includes(q)) return 75;
  const qt = q.split(' ').filter((w) => w.length > 1), nt = n.split(' ');
  const hits = qt.filter((w) => nt.some((x) => x.startsWith(w) || (w.length > 3 && x.includes(w)))).length;
  return hits ? Math.round((hits / qt.length) * 65 - Math.max(0, nt.length - hits) * 1.5) : 0;
}

// Walk the user's folders (not system or program folders) for a few seconds at most
async function walk(roots, onEntry, { maxDepth = 5, maxEntries = 40000, maxMs = 2500 } = {}) {
  const started = Date.now();
  let seen = 0;
  const queue = roots.filter((r) => fs.existsSync(r)).map((r) => ({ dir: r, depth: 0 }));
  const visited = new Set();
  while (queue.length) {
    if (Date.now() - started > maxMs || seen > maxEntries) break;
    const { dir, depth } = queue.shift();
    if (visited.has(dir.toLowerCase())) continue;
    visited.add(dir.toLowerCase());
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      seen++;
      if (e.name.startsWith('.') || e.name.startsWith('~$') || e.name === 'desktop.ini') continue;
      const full = path.join(dir, e.name);
      const isDir = e.isDirectory();
      onEntry({ path: full, name: e.name, isDir, depth });
      if (isDir && depth < maxDepth && !SKIP.test(e.name)) queue.push({ dir: full, depth: depth + 1 });
    }
  }
}

async function find({ query = '', location = 'anywhere', type = 'any', latest = false, _dir = null }) {
  const roots = _dir ? [_dir] : location && ROOTS[location] ? ROOTS[location] : Object.values(ROOTS).flat();
  if (latest) {
    // newest item directly inside the folder ("the last thing I downloaded")
    let newest = null;
    for (const r of roots) {
      let entries = [];
      try { entries = await fs.promises.readdir(r, { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        if (e.name.startsWith('.') || e.name === 'desktop.ini' || /\.(crdownload|tmp|part)$/i.test(e.name)) continue;
        // a folder named like the query ("screenshots") is where to look for the newest file
        if (type === 'file' && e.isDirectory() && query && score(query, e.name) >= 60) {
          const inner = await find({ query: '', type: 'file', latest: true, _dir: path.join(r, e.name) });
          if (inner.length && (!newest || inner[0].mtime > newest.mtime)) newest = inner[0];
          continue;
        }
        if (type === 'file' && e.isDirectory()) continue;
        if (type === 'folder' && !e.isDirectory()) continue;
        if (query && score(query, e.name) < 40) continue;
        const full = path.join(r, e.name);
        try {
          const st = await fs.promises.stat(full);
          if (!newest || st.mtimeMs > newest.mtime) newest = { path: full, name: e.name, isDir: e.isDirectory(), mtime: st.mtimeMs };
        } catch { /* gone */ }
      }
    }
    // "my newest screenshot" matches the Screenshots folder: open the newest file inside it instead
    if (newest?.isDir && query && type !== 'folder') {
      const inner = await find({ query: '', location: null, type: 'file', latest: true, _dir: newest.path });
      if (inner.length) return inner;
    }
    return newest ? [newest] : [];
  }
  if (!query.trim()) {
    // just the folder itself ("open my pictures")
    const r = roots.find((x) => fs.existsSync(x));
    return r ? [{ path: r, name: path.basename(r), isDir: true }] : [];
  }
  const hits = [];
  await walk(roots, (e) => {
    if (type === 'file' && e.isDir) return;
    if (type === 'folder' && !e.isDir) return;
    if (JUNK.test(e.name)) return;
    const s = score(query, e.name);
    if (s >= 50) hits.push({ ...e, score: s - e.depth * 2 });
  });
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, 5);
}

const isRunnable = (p) => RUNNABLE.test(p);

module.exports = { find, isRunnable, ROOTS };
