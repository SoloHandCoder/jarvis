const path = require('path');
const { app, utilityProcess } = require('electron');

let worker = null;
let nextId = 1;
const waiting = new Map();
let onStatus = () => {};
let onProgress = () => {};
const setProgressHandler = (fn) => { onProgress = fn || (() => {}); };

function startWorker() {
  if (worker) return worker;
  worker = utilityProcess.fork(path.join(__dirname, 'tts-worker.js'), [], { serviceName: 'Jarvis voice', stdio: 'ignore' });
  worker.on('message', (msg) => {
    if (msg.type === 'progress') { onProgress(msg.data); return; }
    const w = waiting.get(msg.id);
    if (!w) return;
    waiting.delete(msg.id);
    msg.error ? w.reject(new Error(msg.error)) : w.resolve(msg);
  });
  worker.on('exit', () => {
    worker = null;
    kokoroReady = false;
    for (const w of waiting.values()) w.reject(new Error('Voice engine stopped'));
    waiting.clear();
  });
  return worker;
}

function ask(payload, timeout = 600000) {
  const w = startWorker();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    w.postMessage({ id, cacheDir: path.join(app.getPath('userData'), 'models'), ...payload });
    setTimeout(() => { if (waiting.delete(id)) reject(new Error('Voice engine timed out')); }, timeout);
  });
}

let kokoroReady = false;
let kokoroLoading = null;
let idleTimer = null;
let idleMinutes = 0;

function setIdleUnload(minutes) {
  idleMinutes = minutes || 0;
  touch();
}

function touch() {
  clearTimeout(idleTimer);
  if (idleMinutes > 0 && worker) idleTimer = setTimeout(unload, idleMinutes * 60000);
}

// The voice runs in its own process, so ending that process gives all its memory back
function unload() {
  if (!worker || kokoroLoading) return;
  worker.kill();
  worker = null;
  kokoroReady = false;
}

function preload(settings, status) {
  onStatus = status || onStatus;
  if (settings.ttsEngine !== 'kokoro' || kokoroReady) { touch(); return Promise.resolve(); }
  if (kokoroLoading) return kokoroLoading;
  const quiet = setTimeout(() => onStatus('Loading natural voice…'), 1500); // only mention it if it's slow (first download)
  kokoroLoading = ask({ type: 'load' })
    .then(() => { kokoroReady = true; })
    .catch((e) => onStatus('Natural voice failed to load: ' + e.message))
    .finally(() => { clearTimeout(quiet); onStatus(''); kokoroLoading = null; touch(); });
  return kokoroLoading;
}

async function kokoroVoices() {
  const r = await ask({ type: 'voices' });
  return r.voices;
}

async function synth(settings, text) {
  const engine = settings.ttsEngine;
  if (engine === 'kokoro') {
    if (!kokoroReady) {
      // usually it's already loading since you started talking; wait a little before falling back
      await Promise.race([preload(settings), new Promise((r) => setTimeout(r, 6000))]);
      if (!kokoroReady) throw new Error('Natural voice still loading');
    }
    touch();
    const r = await ask({ type: 'speak', text, voice: settings.kokoroVoice, speed: settings.rate }, 120000);
    const buf = Buffer.from(r.pcm);
    const copy = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    return { pcm: new Float32Array(copy), sampleRate: r.sampleRate };
  }
  if (engine === 'openai') {
    const key = settings.openaiTtsKey || settings.providers.openai.apiKey;
    if (!key) throw new Error('Add an OpenAI API key for the OpenAI voice in Settings.');
    const r = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: settings.openaiVoice || 'onyx', input: text, response_format: 'mp3', speed: settings.rate || 1,
        instructions: 'Speak like a calm, witty British butler AI assistant.' }),
    });
    if (!r.ok) throw new Error(`OpenAI voice error ${r.status}`);
    return { encoded: await r.arrayBuffer() };
  }
  if (engine === 'elevenlabs') {
    if (!settings.elevenKey) throw new Error('Add an ElevenLabs API key in Settings.');
    const voice = settings.elevenVoice || 'JBFqnCBsd6RMkjVDRZzb'; // "George", a premade British voice
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': settings.elevenKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: 'eleven_flash_v2_5' }),
    });
    if (!r.ok) throw new Error(`ElevenLabs error ${r.status}`);
    return { encoded: await r.arrayBuffer() };
  }
  throw new Error('Unknown voice engine ' + engine);
}

function cancel() { worker?.postMessage({ type: 'cancel', upTo: nextId - 1 }); }

module.exports = { synth, preload, kokoroVoices, cancel, unload, setIdleUnload, setProgressHandler, isReady: () => kokoroReady };
