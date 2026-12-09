/* global $, api, settings, restartMic, syncMic, previewMicId, prettyHotkey, applySettings */
const STEPS = ['ai', 'vision', 'speech', 'mic', 'done'];
const picks = { aiModel: null, visionModel: null, micId: null };
const speech = { speech: false, voice: false };
let stepIndex = 0;

function showStep(name) {
  stepIndex = STEPS.indexOf(name);
  document.querySelectorAll('.setup-step').forEach((el) => el.classList.toggle('active', el.dataset.step === name));
  $('setupDots').innerHTML = STEPS.map((s, i) => `<i class="${i < stepIndex ? 'done' : i === stepIndex ? 'now' : ''}"></i>`).join('');
  if (name === 'speech') updateSpeechStep();
  if (name === 'mic') fillSetupMics();
}
const next = () => showStep(STEPS[stepIndex + 1]);

function setResult(id, kind, html) {
  const el = $(id);
  el.className = 'setup-result ' + kind;
  el.innerHTML = html;
}

function setProgress(id, pct, show = true) {
  const el = $(id);
  el.classList.toggle('hidden', !show);
  el.classList.toggle('busy', pct == null);
  el.firstElementChild.style.width = pct == null ? '35%' : pct + '%';
}

async function refreshModels() {
  const st = await api.setupStatus();
  $('setupModels').innerHTML = st.models.map((m) => `<option value="${m}">`).join('');
  return st;
}

// ---------- AI and vision steps share the same test flow ----------
async function runTest(kind) {
  const isAi = kind === 'ai';
  const input = $(isAi ? 'setupAiModel' : 'setupVisionModel');
  const result = isAi ? 'setupAiResult' : 'setupVisionResult';
  const progress = isAi ? 'setupAiProgress' : 'setupVisionProgress';
  const nextBtn = $(isAi ? 'setupAiNext' : 'setupVisionNext');
  const testBtn = $(isAi ? 'setupAiTest' : 'setupVisionTest');
  const model = input.value.trim();
  if (!model) return setResult(result, 'bad', 'Type a model name first.');
  nextBtn.disabled = true;
  testBtn.disabled = true;
  setResult(result, '', 'Checking Ollama…');
  setProgress(progress, null);
  const r = await (isAi ? api.setupTestChat(model) : api.setupTestVision(model));
  testBtn.disabled = false;
  setProgress(progress, 0, false);
  if (r.ok) {
    picks[isAi ? 'aiModel' : 'visionModel'] = model;
    setResult(result, 'good', `✓ Works. It answered “${r.reply.slice(0, 40)}” in ${(r.ms / 1000).toFixed(1)} s.`);
    nextBtn.disabled = false;
    refreshModels();
    return;
  }
  if (r.error === 'ollama-missing') {
    setResult(result, 'bad', 'Ollama isn\'t installed yet. <a href="https://ollama.com/download/windows" target="_blank">Download Ollama</a>, install it, then press Test again.');
  } else if (r.error === 'ollama-stopped') {
    setResult(result, 'bad', 'Ollama is installed but not running. <button type="button" class="link" id="startOllama">Start Ollama</button>');
    $('startOllama').onclick = async () => {
      setResult(result, '', 'Starting Ollama…');
      if (await api.setupStartOllama()) runTest(kind);
      else setResult(result, 'bad', 'Ollama did not start. Open it from the Start menu, then press Test again.');
    };
  } else if (r.error === 'pull') {
    setResult(result, 'bad', `Couldn't download <b>${model}</b>: ${r.message}. Check the name on <a href="https://ollama.com/library" target="_blank">ollama.com/library</a>.`);
  } else {
    setResult(result, 'bad', `The test failed: ${r.message}`);
  }
}

api.onSetupProgress((p) => {
  if (p.step === 'ai' || p.step === 'vision') {
    const id = p.step === 'ai' ? 'setupAiProgress' : 'setupVisionProgress';
    setProgress(id, p.pct ?? null);
    setResult(p.step === 'ai' ? 'setupAiResult' : 'setupVisionResult', '', `${p.text || 'Working…'}${p.pct != null ? ` ${p.pct}%` : ''}`);
    return;
  }
  // speech / voice downloads running in the background
  const bar = p.step === 'speech' ? 'setupSpeechProgress' : 'setupVoiceProgress';
  const text = p.step === 'speech' ? 'setupSpeechText' : 'setupVoiceText';
  if (p.error) { $(text).textContent = 'Failed: ' + p.error; $(text).className = 'bad'; return; }
  if (p.done) { speech[p.step] = true; setProgress(bar, 100); $(text).textContent = '✓ Ready'; $(text).className = 'good'; }
  else { setProgress(bar, p.pct); $(text).textContent = `Downloading… ${p.pct}%`; }
  updateSpeechStep();
});

function updateSpeechStep() {
  $('setupSpeechNext').disabled = !(speech.speech && speech.voice);
}

async function fillSetupMics() {
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
  const sel = $('setupMic');
  sel.innerHTML = '<option value="">Windows default</option>' + devices.map((d, i) => `<option value="${d.deviceId}">${d.label || 'Microphone ' + (i + 1)}</option>`).join('');
  sel.value = settings.micId || '';
}

$('setupMic').onchange = () => { previewMicId = $('setupMic').value; restartMic(); };

$('setupAiTest').onclick = () => runTest('ai');
$('setupVisionTest').onclick = () => runTest('vision');
$('setupAiModel').addEventListener('input', () => { $('setupAiNext').disabled = true; });
$('setupVisionModel').addEventListener('input', () => { $('setupVisionNext').disabled = true; });
$('setupAiNext').onclick = next;
$('setupAiSkip').onclick = next;
$('setupVisionNext').onclick = next;
$('setupVisionSkip').onclick = () => { picks.visionModel = null; next(); };
$('setupSpeechNext').onclick = next;
$('setupMicNext').onclick = () => { picks.micId = $('setupMic').value; next(); };
$('setupFinish').onclick = async () => {
  settings = await api.setupFinish(picks);
  previewMicId = null;
  applySettings();
  document.body.classList.remove('setup-open');
  $('setup').setAttribute('aria-hidden', 'true');
  restartMic();
};

async function openSetup() {
  document.body.classList.add('setup-open');
  $('setup').setAttribute('aria-hidden', 'false');
  $('setupAiModel').value = settings.providers.ollama.model;
  $('setupVisionModel').value = settings.visionModel;
  $('setupHotkey').innerHTML = prettyHotkey(settings.hotkey);
  api.setupPrepareSpeech(); // downloads while the user goes through the other steps
  if (settings.ttsEngine !== 'kokoro') { speech.voice = true; $('setupVoiceText').textContent = '✓ Not needed for your voice setting'; }
  showStep('ai');
  syncMic();
  const st = await refreshModels();
  if (!st.running) setResult('setupAiResult', '', st.installed ? 'Ollama is installed but not running yet. Press Test to start it.' : 'Ollama isn\'t installed yet. <a href="https://ollama.com/download/windows" target="_blank">Download Ollama</a> first, or skip for now.');
}
window.openSetup = openSetup;
