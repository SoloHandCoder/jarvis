const path = require('path');
const { app } = require('electron');

let transformers = null;
let asr = null;
let loadedModel = null;
let loading = null;

async function ensure(model, onStatus) {
  if (asr && loadedModel === model) return asr;
  if (loading) return loading;
  loading = (async () => {
    if (!transformers) {
      transformers = await import('@huggingface/transformers');
      transformers.env.cacheDir = path.join(app.getPath('userData'), 'models');
      transformers.env.allowLocalModels = false;
    }
    onStatus?.(`Loading speech model (${model.split('/').pop()})… first run downloads it`);
    asr = await transformers.pipeline('automatic-speech-recognition', model, {
      dtype: { encoder_model: 'fp32', decoder_model_merged: 'q8' },
    });
    loadedModel = model;
    onStatus?.('');
    return asr;
  })();
  try {
    return await loading;
  } finally {
    loading = null;
  }
}

async function transcribe(float32, model, onStatus) {
  const pipe = await ensure(model, onStatus);
  const out = await pipe(float32, { chunk_length_s: 30 });
  let text = (out?.text || '').trim();
  if (/^\[.*\]$|^\(.*\)$/.test(text) || /^(thank you\.?|thanks for watching!?|you)$/i.test(text)) text = '';
  return text;
}

module.exports = { transcribe, ensure };
