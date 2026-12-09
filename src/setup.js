const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { nativeImage } = require('electron');

const base = (url) => url.replace(/\/$/, '');
const OLLAMA_DIR = path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Ollama');

async function ollamaStatus(url) {
  try {
    const r = await fetch(`${base(url)}/api/tags`, { signal: AbortSignal.timeout(2500) });
    const j = await r.json();
    return { running: true, installed: true, models: (j.models || []).map((m) => m.name) };
  } catch {
    const installed = fs.existsSync(path.join(OLLAMA_DIR, 'ollama.exe'));
    return { running: false, installed, models: [] };
  }
}

async function startOllama(url) {
  const app = path.join(OLLAMA_DIR, 'ollama app.exe');
  const cli = path.join(OLLAMA_DIR, 'ollama.exe');
  if (fs.existsSync(app)) spawn(app, [], { detached: true, stdio: 'ignore' }).unref();
  else if (fs.existsSync(cli)) spawn(cli, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  else return false;
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if ((await ollamaStatus(url)).running) return true;
  }
  return false;
}

const hasModel = (models, name) => models.some((m) => m === name || m === `${name}:latest` || (!name.includes(':') && m.startsWith(name + ':')));

async function pull(url, model, onProgress) {
  const res = await fetch(`${base(url)}/api/pull`, { method: 'POST', body: JSON.stringify({ model, stream: true }) });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      const j = JSON.parse(line);
      if (j.error) throw new Error(j.error);
      onProgress?.({ text: j.status, pct: j.total ? Math.round((j.completed || 0) / j.total * 100) : null });
    }
  }
}

async function ensureModel(url, model, onProgress) {
  const st = await ollamaStatus(url);
  if (!st.running) return { ok: false, error: st.installed ? 'ollama-stopped' : 'ollama-missing' };
  if (!hasModel(st.models, model)) {
    try { await pull(url, model, onProgress); } catch (e) { return { ok: false, error: 'pull', message: e.message }; }
  }
  return { ok: true };
}

async function testChat(url, model, onProgress) {
  const ready = await ensureModel(url, model, onProgress);
  if (!ready.ok) return ready;
  onProgress?.({ text: 'Asking the model a test question…', pct: null });
  const t = Date.now();
  try {
    const r = await fetch(`${base(url)}/api/chat`, {
      method: 'POST',
      body: JSON.stringify({ model, stream: false, keep_alive: '5m', messages: [{ role: 'user', content: 'Reply with exactly one word: ready' }] }),
      signal: AbortSignal.timeout(120000),
    });
    const j = await r.json();
    if (j.error) return { ok: false, error: 'test', message: j.error };
    const reply = (j.message?.content || '').trim();
    return reply ? { ok: true, reply, ms: Date.now() - t } : { ok: false, error: 'test', message: 'The model gave an empty reply.' };
  } catch (e) {
    return { ok: false, error: 'test', message: e.message };
  }
}

// A small red square: a vision model should be able to name the color
function testImage() {
  const w = 64, h = 64, px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) { px[i * 4] = 30; px[i * 4 + 1] = 30; px[i * 4 + 2] = 220; px[i * 4 + 3] = 255; } // BGRA
  return nativeImage.createFromBitmap(px, { width: w, height: h }).toPNG().toString('base64');
}

async function testVision(url, model, onProgress) {
  const ready = await ensureModel(url, model, onProgress);
  if (!ready.ok) return ready;
  onProgress?.({ text: 'Showing the model a test picture…', pct: null });
  const t = Date.now();
  try {
    const r = await fetch(`${base(url)}/api/chat`, {
      method: 'POST',
      body: JSON.stringify({ model, stream: false, keep_alive: '1m',
        messages: [{ role: 'user', content: 'What color is this image? Answer with one word.', images: [testImage()] }] }),
      signal: AbortSignal.timeout(180000),
    });
    const j = await r.json();
    if (j.error) return { ok: false, error: 'test', message: j.error };
    const reply = (j.message?.content || '').trim();
    if (!/red/i.test(reply)) return { ok: false, error: 'test', message: `It answered "${reply}" for a red picture. Try a different vision model.` };
    return { ok: true, reply, ms: Date.now() - t };
  } catch (e) {
    return { ok: false, error: 'test', message: e.message };
  }
}

module.exports = { ollamaStatus, startOllama, testChat, testVision };
