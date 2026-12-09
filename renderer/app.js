/* global jarvis */
const $ = (id) => document.getElementById(id);
const api = window.jarvis;

let settings = null;
let state = 'idle'; // idle | listening | transcribing | thinking | speaking
let level = 0; // 0..1 visual energy

const STATE_TEXT = {
  idle: 'Tap to talk',
  listening: 'Listening…',
  transcribing: 'Processing…',
  thinking: 'Thinking…',
  speaking: 'Speaking — tap to interrupt',
};
function setState(s) {
  if (s !== state) api.uiState(s);
  state = s;
  $('btnMic')?.classList.toggle('live', s === 'listening');
  $('stateText').textContent = s === 'idle' && settings?.wakeWord ? 'Say “Hey Jarvis” or tap' : STATE_TEXT[s];
  $('dot').className = 'dot' + (s === 'thinking' || s === 'transcribing' ? ' busy' : '');
}
function setStatus(t) { $('status').textContent = t || ''; }

function addMsg(cls, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + cls;
  el.textContent = text;
  $('log').appendChild(el);
  $('log').scrollTop = $('log').scrollHeight;
  while ($('log').children.length > 60) $('log').firstChild.remove();
  return el;
}

function prettyHotkey(k) {
  return (k || '').split('+').map((p) => `<kbd>${p.replace('Control', 'Ctrl').replace('CommandOrControl', 'Ctrl')}</kbd>`).join('+');
}

const canvas = $('orbCanvas');
const g = canvas.getContext('2d');
let t0 = performance.now();
function draw(now) {
  if (document.hidden) { setTimeout(() => requestAnimationFrame(draw), 500); return; }
  const t = (now - t0) / 1000;
  const W = canvas.width, C = W / 2;
  g.clearRect(0, 0, W, W);
  const busy = state === 'thinking' || state === 'transcribing';
  const color = busy ? [255, 184, 77] : [56, 224, 255];
  const rgba = (a) => `rgba(${color[0]},${color[1]},${color[2]},${a})`;

  const out = state === 'speaking' ? outputLevel() : null;
  if (out != null) level = level * 0.5 + Math.max(0.15, out) * 0.5; // react to the real voice
  else if (state === 'speaking') level = Math.max(level * 0.9, 0.25 + 0.25 * Math.abs(Math.sin(t * 9) * Math.sin(t * 3.7)));
  else if (state !== 'listening') level *= 0.92;
  const e = Math.min(1, level);
  const active = state !== 'idle';

  const glow = g.createRadialGradient(C, C, 40, C, C, W / 2);
  glow.addColorStop(0, rgba(0.18 + e * 0.25));
  glow.addColorStop(0.5, rgba(0.05 + e * 0.08));
  glow.addColorStop(1, rgba(0));
  g.fillStyle = glow;
  g.fillRect(0, 0, W, W);

  g.save();
  g.translate(C, C);
  g.rotate(t * (busy ? 0.9 : 0.08));
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const long = i % 6 === 0;
    const r1 = 212, r2 = long ? 228 : 220;
    g.strokeStyle = rgba(long ? 0.55 : 0.22);
    g.lineWidth = long ? 3 : 2;
    g.beginPath();
    g.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
    g.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
    g.stroke();
  }
  g.restore();

  const arcs = busy ? 3 : 2;
  for (let i = 0; i < arcs; i++) {
    const r = 178 - i * 22;
    const speed = (busy ? 2.4 : 0.35) * (i % 2 ? -1 : 1) * (1 + i * 0.3);
    const start = t * speed + i;
    g.strokeStyle = rgba(0.35 + e * 0.4 + (busy ? 0.25 : 0));
    g.lineWidth = 4 - i;
    g.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      g.arc(C, C, r, start + (k * Math.PI * 2) / 3, start + (k * Math.PI * 2) / 3 + (busy ? 0.9 : 1.4));
      g.stroke();
    }
  }

  const base = 112;
  g.beginPath();
  for (let i = 0; i <= 180; i++) {
    const a = (i / 180) * Math.PI * 2;
    const wob = active
      ? Math.sin(a * 6 + t * 5) * 6 * e + Math.sin(a * 11 - t * 7) * 9 * e + Math.sin(a * 3 + t * 2) * 3
      : Math.sin(a * 3 + t * 1.2) * 2;
    const r = base + wob + e * 18;
    const x = C + Math.cos(a) * r, y = C + Math.sin(a) * r;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.closePath();
  g.strokeStyle = rgba(0.85);
  g.lineWidth = 2.5;
  g.shadowColor = rgba(1);
  g.shadowBlur = 18 + e * 30;
  g.stroke();
  g.shadowBlur = 0;

  const breathe = active ? 0 : Math.sin(t * 1.6) * 0.06;
  const core = g.createRadialGradient(C, C, 0, C, C, 90);
  core.addColorStop(0, `rgba(230,250,255,${0.85 + e * 0.15})`);
  core.addColorStop(0.25, rgba(0.75 + breathe));
  core.addColorStop(0.6, rgba(0.18 + e * 0.2));
  core.addColorStop(1, rgba(0));
  g.fillStyle = core;
  g.beginPath();
  g.arc(C, C, 62 + e * 22 + breathe * 30, 0, Math.PI * 2);
  g.fill();

  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

let mic = null;        // { stream, ctx, proc }
let rec = null;        // current recording
let seq = 0;           // frame counter, used to line up wake detections with audio
const recent = [];     // last few frames: [{ seq, data }]

function micConstraints(withDevice = true) {
  const c = {
    channelCount: 1,
    echoCancellation: settings?.echoCancellation !== false,
    noiseSuppression: settings?.noiseSuppression !== false,
    autoGainControl: settings?.autoGainControl !== false,
  };
  const id = previewMicId ?? settings?.micId;
  if (withDevice && id) c.deviceId = { exact: id };
  return c;
}

async function getMicStream() {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: micConstraints(true) });
  } catch (e) {
    if (!(previewMicId ?? settings?.micId)) throw e;
    // the chosen mic is unplugged: use the default one for now
    setStatus('Selected microphone not found, using the default one.');
    setTimeout(() => setStatus(''), 4000);
    return navigator.mediaDevices.getUserMedia({ audio: micConstraints(false) });
  }
}

async function openMic() {
  if (mic) return mic;
  const stream = await getMicStream();
  const ctx = new AudioContext({ sampleRate: 16000 });
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(2048, 1, 1);
  proc.onaudioprocess = (ev) => onFrame(new Float32Array(ev.inputBuffer.getChannelData(0)));
  src.connect(proc);
  proc.connect(ctx.destination);
  stream.getTracks()[0].onended = () => { closeMic(); setTimeout(syncMic, 2000); }; // mic unplugged etc.
  mic = { stream, ctx, proc };
  return mic;
}

function closeMic() {
  if (!mic) return;
  mic.proc.disconnect();
  mic.stream.getTracks().forEach((t) => t.stop());
  mic.ctx.close();
  mic = null;
}

const wakeEnabled = () => !!settings?.wakeWord;
const settingsOpen = () => $('drawer').classList.contains('open') || document.body.classList.contains('setup-open');
async function syncMic() {
  if (wakeEnabled() || settingsOpen()) {
    try { await openMic(); setStatus(''); } catch (e) { setStatus('Microphone problem: ' + e.message); }
  } else if (!rec) closeMic();
}

// reopen the mic with new settings (different device, noise suppression, ...)
async function restartMic() {
  if (rec) return;
  closeMic();
  await syncMic();
}

let meterPeak = 0;
function updateMicMeter(d) {
  let sum = 0;
  for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
  // decibel scale: -60 dB (silence) to -10 dB (loud speech)
  const db = 20 * Math.log10(Math.sqrt(sum / d.length) + 1e-6);
  const v = Math.max(0, Math.min(1, (db + 60) / 50));
  meterPeak = Math.max(v, meterPeak * 0.9);
  document.querySelectorAll('.mic-meter-bar').forEach((bar) => { bar.style.width = Math.round(meterPeak * 100) + '%'; });
}

navigator.mediaDevices.addEventListener('devicechange', () => {
  if (settingsOpen()) fillDevices();
  restartMic();
});

function onFrame(d) {
  const id = ++seq;
  recent.push({ seq: id, data: d });
  if (recent.length > 8) recent.shift();
  if (rec) return recordFrame(d);
  if (settingsOpen()) return updateMicMeter(d);
  if (!wakeEnabled()) return;
  if (state === 'idle') api.wakeFeed(d, id, false);
  else if (settings.bargeIn && (state === 'speaking' || state === 'thinking')) api.wakeFeed(d, id, true);
}

function recordFrame(d) {
  const r = rec;
  r.chunks.push(d);
  let sum = 0;
  for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
  const rms = Math.sqrt(sum / d.length);
  level = Math.min(1, level * 0.6 + Math.min(1, rms * 14) * 0.4);
  const now = performance.now();
  if (r.calibrated < 3) { r.noise = r.calibrated ? (r.noise + rms) / 2 : rms; r.calibrated++; return; }
  const k = 1.5 - (settings.micSensitivity ?? 0.5); // higher sensitivity = lower threshold
  const thr = r.followUp ? Math.max(0.035, r.noise * 6) * k : Math.max(0.012, r.noise * 3) * k;
  if (rms > thr) { r.lastLoud = now; if (!r.speechAt) r.speechAt = now; }
  else if (!r.speechAt) r.noise = r.noise * 0.95 + rms * 0.05;
  if (r.speechAt && now - r.lastLoud > (settings.endSilenceMs || 1100)) stopListening(); // finished talking
  else if (!r.speechAt && now - r.startedAt > r.noSpeechMs) stopListening(true); // never said anything
  else if (now - r.startedAt > 25000) stopListening();                          // hard limit
}

async function startListening(afterSeq = null, { followUp = false } = {}) {
  if (rec) return;
  stopSpeaking();
  api.abort();
  setState('listening');
  try { await openMic(); } catch (e) {
    setState('idle');
    addMsg('err', 'Microphone access failed: ' + e.message);
    return;
  }
  const pre = afterSeq == null ? [] : recent.filter((f) => f.seq > afterSeq).map((f) => f.data);
  rec = { chunks: pre, startedAt: performance.now(), speechAt: 0, lastLoud: 0, noise: 0.004, calibrated: afterSeq == null ? 0 : 3,
    noSpeechMs: followUp ? 5000 : 7000, followUp };
  if (afterSeq != null) rec.noise = 0.006;
  if (followUp) $('stateText').textContent = 'Listening for a follow-up…';
}

async function stopListening(cancel = false) {
  const r = rec;
  if (!r) return;
  rec = null;
  syncMic();
  if (cancel) { setState('idle'); return; }

  const len = r.chunks.reduce((n, c) => n + c.length, 0);
  if (len < 16000 * 0.4 || !r.speechAt) { setState('idle'); return; }
  const audio = new Float32Array(len);
  let o = 0;
  for (const c of r.chunks) { audio.set(c, o); o += c.length; }

  setState('transcribing');
  const text = await api.transcribe(audio);
  if (!text) {
    setState('idle');
    if (!r.followUp) { setStatus("Didn't catch that."); setTimeout(() => setStatus(''), 2500); }
    return;
  }
  lastInputVoice = true;
  followUpCount = r.followUp ? followUpCount + 1 : 0;
  api.processText(text, { voice: true });
}

function toggleListen() {
  if (rec) stopListening();
  else startListening();
}

const audioPrefs = () => testAudio || settings || {};
function setSink(ctx) {
  const id = audioPrefs().speakerId || '';
  if (ctx.setSinkId && ctx.sinkId !== id) ctx.setSinkId(id).catch(() => {});
}

function chime() {
  if (settings?.wakeChime === false) return;
  const ctx = new AudioContext();
  setSink(ctx);
  [660, 990].forEach((f, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    const t = ctx.currentTime + i * 0.09;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.3);
  });
  setTimeout(() => ctx.close(), 700);
}

api.onWake((atSeq) => {
  if (rec || state === 'transcribing') return;
  if (state === 'speaking' || state === 'thinking') { // interrupted mid-reply
    stopSpeaking();
    api.abort();
    llmDone = true;
    followUpNext = false;
  }
  chime();
  startListening(atSeq);
});

let ttsBuffer = '';
let pending = 0;          // sentences queued or playing
let llmDone = true;
let listenAfter = false;  // the command asked a question (e.g. "are you sure?")
let followUpNext = false; // listen for a follow-up after this reply
let lastInputVoice = false;
let followUpCount = 0;    // follow-ups in a row without the wake word (capped)
let speakGen = 0;         // bumps on interrupt so stale audio never plays
let chain = Promise.resolve();
let audioCtx = null, analyser = null, currentSrc = null;
let ttsOverride = null; // unsaved voice settings while testing in Settings

function cleanForSpeech(s) {
  return s.replace(/```[\s\S]*?```/g, ' code block omitted. ').replace(/[*_#`>|~]/g, '').replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').replace(/\s+/g, ' ').trim();
}

let voices = [];
function pickVoice() {
  voices = speechSynthesis.getVoices();
  if (settings?.voice) { const v = voices.find((x) => x.name === settings.voice); if (v) return v; }
  const prefs = [/ryan/i, /george/i, /guy/i, /en-GB.*male/i, /david/i, /mark/i];
  for (const p of prefs) { const v = voices.find((x) => p.test(x.name) || p.test(`${x.lang} ${x.name}`)); if (v) return v; }
  return voices.find((v) => v.lang.startsWith('en')) || voices[0];
}

function speakSystem(clean, gen, done) {
  const u = new SpeechSynthesisUtterance(clean);
  u.voice = pickVoice() || null;
  u.rate = +settings.rate || 1;
  u.pitch = +settings.pitch || 1;
  u.volume = Math.min(1, settings.voiceVolume ?? 1);
  u.onstart = () => { if (gen === speakGen) setState('speaking'); };
  u.onboundary = () => { level = Math.min(1, level + 0.35); };
  u.onend = u.onerror = () => done();
  speechSynthesis.speak(u);
}

let voiceGain = null;
function output() {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    voiceGain = audioCtx.createGain();
    analyser.connect(voiceGain);
    voiceGain.connect(audioCtx.destination);
  }
  voiceGain.gain.value = audioPrefs().voiceVolume ?? 1;
  setSink(audioCtx);
  return audioCtx;
}

const outBuf = new Float32Array(1024);
function outputLevel() {
  if (!analyser || !currentSrc) return null;
  analyser.getFloatTimeDomainData(outBuf);
  let sum = 0;
  for (let i = 0; i < outBuf.length; i++) sum += outBuf[i] * outBuf[i];
  return Math.min(1, Math.sqrt(sum / outBuf.length) * 5);
}

async function playAudio(r, gen) {
  const ctx = output();
  if (ctx.state === 'suspended') await ctx.resume();
  let buf;
  if (r.pcm) {
    buf = ctx.createBuffer(1, r.pcm.length, r.sampleRate);
    buf.copyToChannel(r.pcm, 0);
  } else {
    buf = await ctx.decodeAudioData(r.encoded.slice(0));
  }
  if (gen !== speakGen) return;
  setState('speaking');
  await new Promise((resolve) => {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(analyser);
    src.onended = () => { if (currentSrc === src) currentSrc = null; resolve(); };
    currentSrc = src;
    src.start();
  });
}

function speak(text) {
  const clean = cleanForSpeech(text);
  if (!clean || !settings.speakResponses) return;
  const gen = speakGen;
  pending++;
  const done = () => { if (gen === speakGen) { pending = Math.max(0, pending - 1); maybeFinish(); } };
  if ((settings.ttsEngine || 'system') === 'system') { speakSystem(clean, gen, done); return; }
  const job = api.synth(clean, ttsOverride); // starts generating now, while earlier sentences still play
  chain = chain.then(async () => {
    if (gen !== speakGen) return;
    const r = await job;
    if (gen !== speakGen) return;
    if (r.error) {
      if (r.error !== 'cancelled') {
        if (!/loading/i.test(r.error)) setStatus(r.error);
        await new Promise((res) => speakSystem(clean, gen, res)); // fall back to the Windows voice
      }
      return;
    }
    await playAudio(r, gen);
  }).catch((e) => console.error(e)).finally(done);
}

function flushSentences(final = false) {
  const re = /^([\s\S]*?[.!?…:;])(\s+|$)/;
  let m;
  while ((m = ttsBuffer.match(re)) && (m[2] || final) && m[1].trim().length > 1) {
    speak(m[1]);
    ttsBuffer = ttsBuffer.slice(m[0].length);
  }
  if (final && ttsBuffer.trim()) { speak(ttsBuffer); ttsBuffer = ''; }
}

function stopSpeaking() {
  speakGen++;
  pending = 0;
  ttsBuffer = '';
  chain = Promise.resolve();
  speechSynthesis.cancel();
  try { currentSrc?.stop(); } catch { /* already stopped */ }
  currentSrc = null;
  api.cancelSynth();
}

function maybeFinish() {
  if (!llmDone || pending > 0) return;
  if (state === 'speaking' || state === 'thinking') setState('idle');
  const again = listenAfter || (followUpNext && settings.followUp);
  listenAfter = false;
  followUpNext = false;
  if (again) setTimeout(() => { if (state === 'idle' && !rec) startListening(null, { followUp: true }); }, 350);
}

let botEl = null;
api.onUserText((t) => { addMsg('user', t); setState('thinking'); });
api.onAssistantStart(() => { llmDone = false; botEl = addMsg('bot', ''); ttsBuffer = ''; });
api.onAssistantToken((tok) => {
  if (!botEl) botEl = addMsg('bot', '');
  botEl.textContent += tok;
  $('log').scrollTop = $('log').scrollHeight;
  ttsBuffer += tok;
  flushSentences();
});
api.onAssistantEnd(() => {
  llmDone = true;
  followUpNext = lastInputVoice && settings.speakResponses && followUpCount < 2; // a spoken conversation: keep it going
  flushSentences(true);
  botEl = null;
  maybeFinish();
});
api.onAssistantFull((text, opts = {}) => {
  if (opts.announce && (state !== 'idle' || rec)) { addMsg('bot', text); return; } // don't talk over the user
  llmDone = true;
  listenAfter = !!opts.listenAgain;
  if (!opts.silent) { addMsg('bot', text); speak(text); } else addMsg('bot', '✓ Done');
  maybeFinish();
});
api.onAssistantError((msg) => { llmDone = true; addMsg('err', msg); $('dot').className = 'dot err'; setState('idle'); });
api.onStatus(setStatus);
api.onToggleListen(toggleListen);

$('orb').addEventListener('click', () => {
  if (state === 'speaking' || state === 'thinking') { stopSpeaking(); api.abort(); llmDone = true; setState('idle'); startListening(); return; }
  if (state === 'transcribing') return;
  toggleListen();
});
$('askForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = $('askInput').value.trim();
  if (!t) return;
  $('askInput').value = '';
  stopSpeaking();
  lastInputVoice = false;
  api.processText(t);
});
$('btnMic').onclick = () => $('orb').click();
$('btnMin').onclick = () => api.minimize();
$('btnClose').onclick = () => api.hide();
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if ($('drawer').classList.contains('open')) closeSettings();
    else { stopSpeaking(); api.abort(); if (rec) stopListening(true); setState('idle'); }
  }
  if (e.code === 'Space' && document.activeElement === document.body) { e.preventDefault(); $('orb').click(); }
});

const form = $('settingsForm');
const PROVIDER_FIELDS = {
  ollama: [['url', 'Ollama URL'], ['model', 'Model', 'ollama']],
  anthropic: [['apiKey', 'API key (blank = use ANTHROPIC_API_KEY / ant auth login)', 'password'], ['model', 'Model']],
  openai: [['apiKey', 'API key', 'password'], ['model', 'Model'], ['baseUrl', 'Base URL']],
  groq: [['apiKey', 'API key', 'password'], ['model', 'Model'], ['baseUrl', 'Base URL']],
  openrouter: [['apiKey', 'API key', 'password'], ['model', 'Model'], ['baseUrl', 'Base URL']],
  custom: [['baseUrl', 'Base URL'], ['model', 'Model'], ['apiKey', 'API key (optional)', 'password']],
};
let draftProviders = {};

async function renderProviderFields() {
  const p = $('providerSelect').value;
  const box = $('providerFields');
  box.innerHTML = '';
  for (const [key, label, kind] of PROVIDER_FIELDS[p]) {
    const l = document.createElement('label');
    l.textContent = label;
    const input = document.createElement('input');
    input.value = draftProviders[p][key] || '';
    if (kind === 'password') input.type = 'password';
    input.oninput = () => { draftProviders[p][key] = input.value; };
    l.appendChild(input);
    if (kind === 'ollama') {
      const list = document.createElement('datalist');
      list.id = 'ollamaModels';
      input.setAttribute('list', 'ollamaModels');
      (await api.ollamaModels(draftProviders.ollama.url)).forEach((m) => { const o = document.createElement('option'); o.value = m; list.appendChild(o); });
      l.appendChild(list);
      const hint = document.createElement('small');
      hint.textContent = list.children.length ? `${list.children.length} models installed — click the box to pick` : 'Ollama not reachable';
      l.appendChild(hint);
    }
    box.appendChild(l);
  }
}

function aliasRow(a = { phrase: '', target: '' }) {
  const row = document.createElement('div');
  row.className = 'alias';
  row.innerHTML = '<input placeholder="phrase, e.g. my mod" /><input placeholder="C:\\path, URL or program" /><button type="button" aria-label="Remove">✕</button>';
  row.children[0].value = a.phrase;
  row.children[1].value = a.target;
  row.children[2].onclick = () => row.remove();
  $('aliases').appendChild(row);
}

function fillVoices() {
  const sel = $('voiceSelect');
  const vs = speechSynthesis.getVoices();
  sel.innerHTML = '<option value="">Auto (best available)</option>' + vs.map((v) => `<option value="${v.name}">${v.name} (${v.lang})</option>`).join('');
  sel.value = settings?.voice || '';
}
speechSynthesis.onvoiceschanged = fillVoices;

function showEngineFields() {
  const eng = $('ttsEngine').value;
  document.querySelectorAll('[data-engine]').forEach((el) => { el.style.display = el.dataset.engine === eng ? '' : 'none'; });
}

async function fillKokoroVoices() {
  const sel = $('kokoroVoice');
  const list = await api.kokoroVoices();
  if (!list.length) return;
  const label = (v) => `${v.name} (${v.language === 'en-gb' ? 'British' : 'American'} ${String(v.gender).toLowerCase()})`;
  list.sort((a, b) => (a.language === b.language ? a.id.localeCompare(b.id) : a.language === 'en-gb' ? -1 : 1));
  sel.innerHTML = list.map((v) => `<option value="${v.id}">${label(v)}</option>`).join('');
  sel.value = settings.kokoroVoice;
}

function spotifyUi() {
  const sp = settings.spotify || {};
  const on = !!sp.refreshToken;
  $('spotifyClientId').value = sp.clientId || '';
  $('spotifyStatus').textContent = on ? '● Connected. Say “play Blinding Lights on Spotify”.' : 'Web API not connected (not needed on Spotify Free).';
  $('spotifyStatus').className = 'muted' + (on ? ' on' : '');
  $('btnSpotify').textContent = on ? 'Disconnect' : 'Connect';
}

let previewMicId = null; // mic picked in Settings but not saved yet
let testAudio = null;    // speaker/volume picked in Settings while pressing Test

async function fillDevices() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const clean = (l) => l.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '');
  const fill = (sel, kind, current) => {
    const list = devices.filter((d) => d.kind === kind && d.deviceId !== 'default' && d.deviceId !== 'communications');
    sel.innerHTML = '<option value="">Windows default</option>' +
      list.map((d, i) => `<option value="${d.deviceId}">${clean(d.label) || `${kind === 'audioinput' ? 'Microphone' : 'Speaker'} ${i + 1}`}</option>`).join('');
    sel.value = list.some((d) => d.deviceId === current) ? current : '';
  };
  fill($('micSelect'), 'audioinput', previewMicId ?? settings.micId);
  fill($('speakerSelect'), 'audiooutput', settings.speakerId);
}

function openSettings() {
  const s = settings;
  for (const el of form.elements) {
    if (!el.name || !(el.name in s)) continue;
    if (el.type === 'checkbox') el.checked = !!s[el.name];
    else if (Array.isArray(s[el.name])) el.value = s[el.name].join(String.fromCharCode(10));
    else el.value = s[el.name];
  }
  showEngineFields();
  fillKokoroVoices();
  spotifyUi();
  $('discordStatus').textContent = 'Discord: checking…';
  api.discordStatus().then((s) => { $('discordStatus').textContent = 'Discord: ' + s; });
  draftProviders = JSON.parse(JSON.stringify(s.providers));
  $('aliases').innerHTML = '';
  (s.aliases || []).forEach(aliasRow);
  fillVoices();
  renderProviderFields();
  $('saveMsg').textContent = '';
  $('drawer').classList.add('open');
  $('drawer').setAttribute('aria-hidden', 'false');
  previewMicId = null;
  fillDevices();
  syncMic(); // keep the mic on for the level meter
}
function closeSettings() {
  $('drawer').classList.remove('open');
  $('drawer').setAttribute('aria-hidden', 'true');
  const previewed = previewMicId !== null && previewMicId !== settings.micId;
  previewMicId = null;
  if (previewed) restartMic(); else syncMic();
}

$('micSelect').onchange = () => {
  previewMicId = $('micSelect').value;
  restartMic();
};

$('btnSettings').onclick = () => ($('drawer').classList.contains('open') ? closeSettings() : openSettings());
$('btnCloseSettings').onclick = closeSettings;
$('providerSelect').onchange = renderProviderFields;
$('btnAddAlias').onclick = () => aliasRow();
$('btnQuit').onclick = () => api.quit();
$('btnRunSetup').onclick = () => { closeSettings(); window.openSetup(); };
$('ttsEngine').onchange = showEngineFields;
$('btnTestVoice').onclick = () => {
  const prev = { ...settings };
  ttsOverride = { ttsEngine: form.ttsEngine.value, kokoroVoice: form.kokoroVoice.value, openaiVoice: form.openaiVoice.value,
    openaiTtsKey: form.openaiTtsKey.value, elevenKey: form.elevenKey.value, elevenVoice: form.elevenVoice.value, rate: parseFloat(form.rate.value) };
  settings = { ...settings, ...ttsOverride, voice: $('voiceSelect').value, pitch: form.pitch.value, speakResponses: true };
  testAudio = { speakerId: $('speakerSelect').value, voiceVolume: parseFloat(form.voiceVolume.value) };
  setTimeout(() => { testAudio = null; }, 15000);
  stopSpeaking();
  speak(`Good evening, ${form.userName.value || 'sir'}. All systems are online.`);
  settings = prev;
  ttsOverride = null;
};
document.querySelectorAll('[data-sendkey]').forEach((b) => {
  b.onclick = async () => {
    const key = b.dataset.sendkey;
    const label = b.textContent;
    b.disabled = true;
    for (let n = 3; n > 0; n--) { b.textContent = `Switch to Discord… ${n}`; await new Promise((r) => setTimeout(r, 1000)); }
    await api.discordSendKey(key, 0);
    b.textContent = `Sent ${key} ✓`;
    setTimeout(() => { b.textContent = label; b.disabled = false; }, 1500);
  };
});
$('btnSpotify').onclick = async () => {
  if (settings.spotify?.refreshToken) {
    settings = await api.spotifyDisconnect();
    return spotifyUi();
  }
  $('spotifyStatus').textContent = 'Waiting for you to log in to Spotify in your browser…';
  const res = await api.spotifyConnect($('spotifyClientId').value);
  if (res.ok) settings = res.settings;
  spotifyUi();
  if (!res.ok) $('spotifyStatus').textContent = 'Could not connect: ' + res.error;
};

$('hotkeyInput').addEventListener('keydown', (e) => {
  e.preventDefault();
  if (e.key === 'Backspace' || e.key === 'Delete') { e.target.value = ''; return; }
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
  const parts = [];
  if (e.ctrlKey) parts.push('Control');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Super');
  let k = e.code.replace(/^Key/, '').replace(/^Digit/, '');
  if (k === 'Space') k = 'Space';
  if (!parts.length && !/^F\d+$/.test(k)) return; // require a modifier unless it's an F-key
  parts.push(k);
  e.target.value = parts.join('+');
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const next = { ...settings };
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') next[el.name] = el.checked;
    else if (el.type === 'range') next[el.name] = parseFloat(el.value);
    else next[el.name] = el.value;
  }
  next.gameModeApps = form.gameModeApps.value.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
  next.gameExes = form.gameExes.value.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
  next.spotify = { clientId: $('spotifyClientId').value };
  next.providers = draftProviders;
  next.aliases = [...$('aliases').children]
    .map((r) => ({ phrase: r.children[0].value.trim(), target: r.children[1].value.trim() }))
    .filter((a) => a.phrase && a.target);
  const micKeys = ['micId', 'echoCancellation', 'noiseSuppression', 'autoGainControl'];
  const micChanged = micKeys.some((k) => next[k] !== settings[k]);
  const res = await api.saveSettings(next);
  settings = res.settings;
  previewMicId = null;
  applySettings();
  if (micChanged) restartMic(); else syncMic();
  if (state === 'idle') setState('idle');
  $('saveMsg').textContent = res.hotkeyOk ? 'Saved ✓' : 'Saved, but that hotkey is taken by another app';
  if (res.hotkeyOk) setTimeout(closeSettings, 600);
});

let gameName = null;
function renderChips() {
  if (!settings) return;
  const p = settings.provider;
  const model = p === 'ollama' ? settings.providers.ollama.model : settings.providers[p]?.model || p;
  const chips = [
    [`AI · ${model}`, true],
    ['Hey Jarvis', settings.wakeWord],
    [{ kokoro: 'Natural voice', system: 'Windows voice', openai: 'OpenAI voice', elevenlabs: 'ElevenLabs voice' }[settings.ttsEngine] || 'Voice', settings.speakResponses],
  ];
  $('chips').innerHTML = chips.map(([t, on]) => `<span class="chip${on ? ' on' : ''}"><i></i>${t}</span>`).join('') +
    (gameName ? `<span class="chip game"><i></i>Playing ${gameName}</span>` : '');
}
api.onGaming?.((name) => { gameName = name; renderChips(); });

function applySettings() {
  renderChips();
  $('brandName').textContent = settings.assistantName.toUpperCase();
  document.title = settings.assistantName;
  $('hint').innerHTML = settings.hotkey ? `or press ${prettyHotkey(settings.hotkey)} anywhere` : '';
}

(async () => {
  settings = await api.getSettings();
  applySettings();
  setState('idle');
  syncMic();
  if (!settings.setupDone) {
    // setup.js loads after this file, so it may not exist yet
    if (window.openSetup) window.openSetup();
    else window.addEventListener('DOMContentLoaded', () => window.openSetup?.());
  }
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  addMsg('bot', `${greet}, ${settings.userName || 'sir'}. How can I help?`);
})();
