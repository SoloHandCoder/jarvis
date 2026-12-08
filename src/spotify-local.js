const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile, spawn } = require('child_process');

const PORT = 9898;
const EXE = path.join(os.homedir(), 'AppData', 'Roaming', 'Spotify', 'Spotify.exe');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args) => new Promise((res) => execFile(cmd, args, { windowsHide: true }, (_e, out) => res(out || '')));

const available = () => fs.existsSync(EXE); // classic installer (the Microsoft Store version can't take launch options)

async function pageInfo() {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json`, { signal: AbortSignal.timeout(1500) })).json();
    return list.find((p) => p.type === 'page' && p.url.includes('xpui')) || null;
  } catch { return null; }
}

async function isRunning() {
  return (await run('tasklist', ['/FI', 'IMAGENAME eq Spotify.exe', '/NH'])).toLowerCase().includes('spotify.exe');
}

async function ensure() {
  if (await pageInfo()) return true;
  if (!available()) return false;
  if (await isRunning()) {
    await run('taskkill', ['/IM', 'Spotify.exe', '/F']);
    await wait(1500);
  }
  spawn(EXE, [`--remote-debugging-port=${PORT}`, '--remote-debugging-address=127.0.0.1', '--minimized'], { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 40; i++) {
    await wait(500);
    if (await pageInfo()) break;
  }
  for (let i = 0; i < 30; i++) {
    if (await evaluate(`!![...document.querySelectorAll('input')].find((i) => i.placeholder === 'What do you want to play?')`).catch(() => false)) return true;
    await wait(500);
  }
  return false;
}

async function session(fn) {
  const page = await pageInfo();
  if (!page) throw new Error('Spotify control port not available');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('Could not connect to Spotify')); });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); pending.get(d.id)?.(d); pending.delete(d.id); };
  const call = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => {
    const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'Spotify script error');
    return r.result?.result?.value;
  };
  try { return await fn({ ev, call }); } finally { ws.close(); }
}

const evaluate = (expr) => session(({ ev }) => ev(expr));

const PICK = (kind, query) => `(() => {
  const box = document.querySelector('[role=listbox]');
  if (!box) return null;
  const q = ${JSON.stringify(String(query).toLowerCase().slice(0, 4))};
  const fresh = [...box.querySelectorAll('a[href^="/search/"]')].some((a) => decodeURIComponent(a.getAttribute('href')).slice(8).toLowerCase().startsWith(q));
  if (!fresh) return null;
  const els = [...box.querySelectorAll('button[aria-label^="Play "], a[href]')];
  const items = [];
  els.forEach((el, i) => {
    if (el.tagName !== 'BUTTON') return;
    const link = els.slice(i + 1).find((x) => x.tagName === 'A' && /^\\/(track|album|artist|playlist)\\//.test(x.getAttribute('href')));
    if (!link) return;
    const type = link.getAttribute('href').split('/')[1];
    const by = els.slice(els.indexOf(link) + 1).find((x) => x.tagName === 'A' && x.getAttribute('href').startsWith('/artist/'));
    items.push({ i, type, name: link.innerText.trim(), by: by && type !== 'artist' ? by.innerText.trim() : '' });
  });
  const want = ${JSON.stringify(kind)};
  const pick = items.find((x) => x.type === want) || (want === 'track' ? items.find((x) => x.type === 'album') : null) || items[0];
  if (!pick) return null;
  els[pick.i].click();
  return pick;
})()`;

async function play(query, kind = 'track') {
  if (!(await ensure())) return null;
  return session(async ({ ev, call }) => {
    await ev(`(() => { const i = [...document.querySelectorAll('input')].find((i) => i.placeholder === 'What do you want to play?'); i.focus(); i.select(); return 1; })()`);
    await call('Input.insertText', { text: query });
    let picked = null;
    for (let i = 0; i < 25 && !picked; i++) { await wait(250); picked = await ev(PICK(kind, query)); }
    await ev(`(() => { const i = [...document.querySelectorAll('input')].find((i) => i.placeholder === 'What do you want to play?'); i.select(); return 1; })()`);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await ev('document.activeElement && document.activeElement.blur(), 1');
    return picked;
  });
}

async function playLiked() {
  if (!(await ensure())) return false;
  return session(async ({ ev }) => ev(`(async () => {
    let link = null;
    for (let i = 0; i < 40; i++) {
      const direct = document.querySelector('button[aria-label="Play Liked Songs"]');
      if (direct) { direct.click(); return true; }
      link = document.querySelector('a[href="/collection/tracks"]');
      if (link) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!link) return false;
    link.click();
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const b = document.querySelector('[data-testid="action-bar-row"] [data-testid="play-button"]');
      if (b) { if (b.getAttribute('aria-label')?.startsWith('Play')) b.click(); return true; }
    }
    return false;
  })()`));
}

async function likeCurrent() {
  if (!(await pageInfo())) return null;
  return evaluate(`(() => {
    let bar = document.querySelector('[data-testid="control-button-playpause"]');
    for (let i = 0; i < 15 && bar; i++) {
      bar = bar.parentElement;
      if (!bar) break;
      const add = bar.querySelector('button[aria-label="Add to Liked Songs"]');
      if (add) { add.click(); return 'added'; }
      if (bar.querySelector('button[aria-label="Add to playlist"][aria-checked="true"]')) return 'already';
    }
    return null;
  })()`);
}

async function shuffle(on) {
  if (!(await pageInfo())) return null;
  return evaluate(`(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /^(Enable|Disable) [Ss]huffle/.test(x.getAttribute('aria-label') || ''));
    if (!b) return null;
    const isOn = /^Disable/.test(b.getAttribute('aria-label'));
    if (isOn !== ${!!on}) b.click();
    return true;
  })()`);
}

module.exports = { available, ensure, play, playLiked, likeCurrent, shuffle };
