const path = require('path');
const { app } = require('electron');

let transformers = null;
let asr = null;
let loadedModel = null;
let loading = null;
let idleTimer = null;
let idleMinutes = 0;

function setIdleUnload(minutes) {
  idleMinutes = minutes || 0;
  touch();
}

function touch() {
  clearTimeout(idleTimer);
  if (idleMinutes > 0 && asr) idleTimer = setTimeout(unload, idleMinutes * 60000);
}

async function unload() {
  if (!asr || loading) return;
  const old = asr;
  asr = null;
  loadedModel = null;
  try { await old.dispose(); } catch { /* already gone */ }
}

async function ensure(model, onStatus, onProgress) {
  if (asr && loadedModel === model) { touch(); return asr; }
  if (loading) return loading;
  loading = (async () => {
    if (!transformers) {
      transformers = await import('@huggingface/transformers');
      transformers.env.cacheDir = path.join(app.getPath('userData'), 'models');
      transformers.env.allowLocalModels = false;
    }
    if (asr) await unload();
    onStatus?.(`Loading speech model (${model.split('/').pop()})…`);
    asr = await transformers.pipeline('automatic-speech-recognition', model, {
      dtype: { encoder_model: 'fp32', decoder_model_merged: 'q8' },
      // without the memory pool Whisper uses ~800 MB less RAM after the first command
      session_options: { enableCpuMemArena: false, enableMemPattern: false },
      progress_callback: onProgress,
    });
    loadedModel = model;
    onStatus?.('');
    return asr;
  })();
  try {
    return await loading;
  } finally {
    loading = null;
    touch();
  }
}

async function transcribe(float32, model, onStatus) {
  const pipe = await ensure(model, onStatus);
  const out = await pipe(float32, { chunk_length_s: 30 });
  touch();
  let text = (out?.text || '').trim();
  if (/^\[.*\]$|^\(.*\)$/.test(text) || /^(thank you\.?|thanks for watching!?|you)$/i.test(text)) text = '';
  return text;
}

module.exports = { transcribe, ensure, unload, setIdleUnload, isLoaded: () => !!asr };
