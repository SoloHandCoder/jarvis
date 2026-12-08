const fs = require('fs');
const path = require('path');
const ort = require('onnxruntime-node');

const CHUNK = 1280; // 80 ms
const DIR = path.join(__dirname, '..', 'assets', 'wakeword');

let mel, emb, cls;
let raw = new Float32Array(0);       // recent raw audio (as int16 values in float)
let pending = new Float32Array(0);   // audio not yet processed (< 1 chunk)
let melBuf = [];                     // array of Float32Array(32) frames
let feats = [];                      // array of Float32Array(96) embeddings
let frames = 0;
let queue = Promise.resolve();

async function session(file) {
  return ort.InferenceSession.create(fs.readFileSync(path.join(DIR, file)), { intraOpNumThreads: 1, interOpNumThreads: 1 });
}

async function load() {
  if (cls) return;
  [mel, emb, cls] = await Promise.all([
    session('melspectrogram.onnx'),
    session('embedding_model.onnx'),
    session('hey_jarvis_v0.1.onnx'),
  ]);
  await reset();
}

async function embedWindow(win) {
  const data = new Float32Array(76 * 32);
  win.forEach((f, i) => data.set(f, i * 32));
  const out = await emb.run({ [emb.inputNames[0]]: new ort.Tensor('float32', data, [1, 76, 32, 1]) });
  return Float32Array.from(out[emb.outputNames[0]].data);
}

async function melFrames(samples) {
  const out = await mel.run({ [mel.inputNames[0]]: new ort.Tensor('float32', samples, [1, samples.length]) });
  const d = out[mel.outputNames[0]].data;
  const n = d.length / 32;
  const res = [];
  for (let i = 0; i < n; i++) res.push(Float32Array.from(d.subarray(i * 32, i * 32 + 32), (x) => x / 10 + 2));
  return res;
}

async function reset() {
  raw = new Float32Array(0);
  pending = new Float32Array(0);
  melBuf = Array.from({ length: 76 }, () => new Float32Array(32).fill(1));
  frames = 0;
  const noise = Float32Array.from({ length: 16000 * 2 }, () => Math.round(Math.random() * 2000 - 1000));
  const spec = await melFrames(noise);
  feats = [];
  for (let i = 0; i + 76 <= spec.length; i += 8) feats.push(await embedWindow(spec.slice(i, i + 76)));
  feats = feats.slice(-16);
}

async function processChunk(chunk) {
  const joined = new Float32Array(raw.length + chunk.length);
  joined.set(raw); joined.set(chunk, raw.length);
  raw = joined.slice(-(CHUNK + 480));
  melBuf.push(...(await melFrames(raw)));
  if (melBuf.length > 200) melBuf = melBuf.slice(-200);
  feats.push(await embedWindow(melBuf.slice(-76)));
  if (feats.length > 16) feats = feats.slice(-16);
  const input = new Float32Array(16 * 96);
  feats.forEach((f, i) => input.set(f, i * 96));
  const out = await cls.run({ [cls.inputNames[0]]: new ort.Tensor('float32', input, [1, 16, 96]) });
  frames++;
  return frames < 5 ? 0 : out[cls.outputNames[0]].data[0];
}

function feed(float32) {
  const run = async () => {
    await load();
    const s16 = Float32Array.from(float32, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32767))));
    const all = new Float32Array(pending.length + s16.length);
    all.set(pending); all.set(s16, pending.length);
    let best = 0, o = 0;
    for (; o + CHUNK <= all.length; o += CHUNK) best = Math.max(best, await processChunk(all.subarray(o, o + CHUNK)));
    pending = all.slice(o);
    return best;
  };
  queue = queue.then(run, run);
  return queue;
}

function resetQueued() {
  const run = async () => { if (cls) await reset(); };
  queue = queue.then(run, run);
  return queue;
}

module.exports = { load, feed, reset: resetQueued };
