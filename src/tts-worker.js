let tts = null;
let loading = null;

async function load(cacheDir) {
  if (tts) return tts;
  if (!loading) {
    loading = (async () => {
      const transformers = await import('@huggingface/transformers');
      transformers.env.cacheDir = cacheDir;
      const { KokoroTTS } = await import('kokoro-js');
      tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
        dtype: 'fp32', device: 'cpu',
        progress_callback: (p) => process.parentPort.postMessage({ type: 'progress', data: { status: p.status, file: p.file, loaded: p.loaded, total: p.total } }),
      });
      return tts;
    })();
    loading.catch(() => { loading = null; });
  }
  return loading;
}

let queue = Promise.resolve();
let cancelUpTo = 0; // skip queued sentences when the user interrupts
process.parentPort.on('message', ({ data }) => {
  if (data.type === 'cancel') { cancelUpTo = data.upTo; return; }
  queue = queue.then(() => handle(data));
});

async function handle(data) {
  const { id, type, text, voice, speed, cacheDir } = data;
  if (type === 'speak' && id <= cancelUpTo) { process.parentPort.postMessage({ id, error: 'cancelled' }); return; }
  try {
    const t = await load(cacheDir);
    if (type === 'voices') {
      process.parentPort.postMessage({ id, voices: Object.entries(t.voices).map(([key, v]) => ({ id: key, name: v.name, language: v.language, gender: v.gender })) });
      return;
    }
    if (type === 'load') { process.parentPort.postMessage({ id, ok: true }); return; }
    const audio = await t.generate(text, { voice: voice || 'bm_george', speed: speed || 1 });
    const pcm = Float32Array.from(audio.audio);
    process.parentPort.postMessage({ id, pcm: Buffer.from(pcm.buffer), sampleRate: audio.sampling_rate });
  } catch (e) {
    process.parentPort.postMessage({ id, error: String(e?.message || e) });
  }
}

process.on('uncaughtException', (e) => process.parentPort.postMessage({ id: -1, error: String(e?.message || e) }));
