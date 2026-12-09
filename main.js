const { app, BrowserWindow, ipcMain, globalShortcut, Tray, Menu, nativeImage, session, shell, screen } = require('electron');
const path = require('path');
// for automated tests: a separate profile and a window that renders off-screen
if (process.env.JARVIS_PROFILE_DIR) app.setPath('userData', process.env.JARVIS_PROFILE_DIR);
const settings = require('./src/settings');
const stt = require('./src/stt');
const llm = require('./src/llm');
const commands = require('./src/commands');
const wakeword = require('./src/wakeword');
const tools = require('./src/tools');
const tts = require('./src/tts');
const spotify = require('./src/spotify');
const discord = require('./src/discord');
const web = require('./src/web');
const setup = require('./src/setup');
const gamewatch = require('./src/gamewatch');
const gamemode = require('./src/gamemode');

const OFFSCREEN = process.env.JARVIS_OFFSCREEN === '1';

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let tray = null;
let quitting = false;
let history = []; // chat memory: [{role, content}]

const send = (ch, ...a) => win && !win.isDestroyed() && win.webContents.send(ch, ...a);

function createWindow() {
  const s = settings.get();
  win = new BrowserWindow({
    width: 440,
    height: 680,
    minWidth: 360,
    minHeight: 520,
    frame: false,
    transparent: false,
    backgroundColor: '#05080f',
    alwaysOnTop: s.alwaysOnTop,
    show: !s.startHidden && !OFFSCREEN,
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    title: s.assistantName,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      offscreen: OFFSCREEN,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('render-process-gone', (_e, d) => console.error('renderer gone:', JSON.stringify(d)));
  win.on('close', (e) => {
    if (!quitting) { e.preventDefault(); win.hide(); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

function showWindow() {
  if (!win || OFFSCREEN) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function registerHotkey() {
  globalShortcut.unregisterAll();
  const key = settings.get().hotkey;
  if (!key) return true;
  try {
    return globalShortcut.register(key, () => {
      showWindow();
      send('toggle-listen');
    });
  } catch {
    return false;
  }
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray32.png')));
  const menu = Menu.buildFromTemplate([
    { label: 'Show', click: showWindow },
    { label: 'Listen', click: () => { showWindow(); send('toggle-listen'); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setToolTip(settings.get().assistantName);
  tray.setContextMenu(menu);
  tray.on('click', () => (win.isVisible() && win.isFocused() ? win.hide() : showWindow()));
}

async function runTools(calls, s, ctx, userText = '') {
  const said = [];
  let webQuery = null;
  for (const c of calls.slice(0, 3)) {
    const fn = commands.actions[c.name];
    if (!fn || !tools.validate(c.name, c.args, userText)) continue;
    try {
      const r = await fn(c.args, s, ctx);
      if (r && typeof r === 'object' && r.webQuery) webQuery = r.webQuery;
      else said.push(r);
    } catch (e) { said.push(`That didn't work: ${e.message}`); }
  }
  return { said: said.filter(Boolean).join(' '), webQuery };
}

async function answerWithWeb(query, s) {
  send('assistant-start');
  let results = [];
  try { results = await web.search(query, s); } catch { /* offline */ }
  if (!results.length) {
    send('assistant-token', "I couldn't find anything online about that.");
    history.push({ role: 'assistant', content: "I couldn't find anything online about that." });
    return send('assistant-end');
  }
  const last = history[history.length - 1];
  const note = `[Web search results from ${new Date().toDateString()}. Answer from them in 1-3 spoken sentences; if they don't answer it, say so.]`;
  const msgs = [...history.slice(0, -1), { role: 'user', content: [last.content, '', note, ...results.map((r) => '- ' + r)].join('\n') }];
  try {
    const { text: reply } = await llm.chat({ ...s, smartActions: false, gaming: quietMode() }, msgs, (tok) => send('assistant-token', tok));
    history.push({ role: 'assistant', content: reply });
    send('assistant-end');
  } catch (e) {
    if (e.name === 'AbortError') return send('assistant-end');
    send('assistant-error', e.message || String(e));
  }
}

const MUSIC_TOOLS = ['spotify_play', 'youtube'];

// "play ..." -> the AI turns it into the best search (song, artist, album or playlist)
async function playMusic(text, s, ctx) {
  history.push({ role: 'user', content: text });
  let said = '';
  if (s.smartActions !== false) {
    const calls = await llm.pickTool(s, text, MUSIC_TOOLS, llm.MUSIC_PROMPT);
    if (calls.length) said = (await runTools(calls.slice(0, 1), s, ctx, text)).said;
  }
  if (!said) {
    // AI unavailable or unsure: search for the words after "play"
    const q = text.replace(/^[\s\S]*?\b(play|put on|queue up|blast|hear|listen to)\b\s*/i, '').replace(/\s*on (spotify|youtube)[.!?]*$/i, '').replace(/[.!?]+$/, '').trim();
    if (/youtube/i.test(text) || !spotify.usable()) {
      shell.openExternal('https://www.youtube.com/results?search_query=' + encodeURIComponent(q));
      said = `Finding ${q} on YouTube.`;
    } else {
      said = await spotify.play(q, 'track');
    }
  }
  history.push({ role: 'assistant', content: said });
  send('assistant-full', said);
}

// "open ..." that isn't an exact app name: the AI decides between an app/site and the user's own files
async function openWithAi(text, name, s, ctx) {
  history.push({ role: 'user', content: text });
  let said = '';
  if (s.smartActions !== false) {
    const prompt = `${llm.OPEN_PROMPT}\nApps installed on this PC (for open_app, use one of these names when it fits): ${commands.appNames().join(', ')}`;
    const calls = await llm.pickTool(s, text, ['open_app', 'open_file'], prompt);
    if (calls.length) said = (await runTools(calls.slice(0, 1), s, ctx, text)).said;
  }
  if (!said) said = await commands.openThing(name, s);
  history.push({ role: 'assistant', content: said });
  send('assistant-full', said, { listenAgain: /\?$/.test(said) });
}

async function processText(text, opts = {}) {
  const s = settings.get();
  send('user-text', text, opts);
  const ctx = {
    announce: (msg) => { if (!win.isVisible()) win.showInactive(); send('assistant-full', msg, { announce: true }); },
    clearHistory: () => { history = []; },
    hide: () => win.hide(),
  };
  try {
    const result = await commands.handle(text, s, ctx);
    if (result?.webQuery) {
      history.push({ role: 'user', content: text });
      return answerWithWeb(result.webQuery, s);
    }
    if (result?.musicQuery) return playMusic(text, s, ctx);
    if (result?.openQuery) return openWithAi(text, result.name, s, ctx);
    if (result) {
      send('assistant-full', result.say || '✓', { listenAgain: !!result.listenAgain, silent: !result.say });
      return;
    }
  } catch (e) {
    console.error('command error', e);
  }

  history.push({ role: 'user', content: text });
  history = history.slice(-16);

  let routed = await llm.route(s, history);
  // music guessed by the general pass gets the focused music pass for a better search
  if (routed?.some((c) => c.name === 'spotify_play')) {
    const better = await llm.pickTool(s, text, MUSIC_TOOLS, llm.MUSIC_PROMPT);
    if (better.length) routed = better;
  }
  if (routed?.length) {
    const { said, webQuery } = await runTools(routed, s, ctx, text);
    if (webQuery) return answerWithWeb(webQuery, s);
    if (said) {
      history.push({ role: 'assistant', content: said });
      send('assistant-full', said);
      return;
    }
  }

  send('assistant-start');
  try {
    const { text: reply, toolCalls } = await llm.chat({ ...s, gaming: quietMode() }, history, (tok) => send('assistant-token', tok));
    let said = '';
    if (toolCalls.length) {
      const r = await runTools(toolCalls, s, ctx, text);
      said = r.said;
      if (r.webQuery) { send('assistant-end'); return answerWithWeb(r.webQuery, s); }
    }
    if (said) send('assistant-token', (reply ? ' ' : '') + said);
    history.push({ role: 'assistant', content: [reply, said].filter(Boolean).join(' ') || '(done)' });
    send('assistant-end');
  } catch (e) {
    history.pop();
    if (e.name === 'AbortError') return send('assistant-end');
    let msg = e.message || String(e);
    if (/ECONNREFUSED|fetch failed/i.test(msg) && s.provider === 'ollama') msg = "I can't reach Ollama. Is it running?";
    send('assistant-error', msg);
  }
}

const { execFile: execFileGaming } = require('child_process');
const VOLUME_SCRIPT = path.join(__dirname, 'assets', 'appvolume.ps1').replace('app.asar', 'app.asar.unpacked');
let autoGameModeOn = false;
let orbWin = null;
let orbHideTimer = null;
let duckedFrom = null;

function appVolume(name, volume) {
  return new Promise((resolve) => execFileGaming('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', VOLUME_SCRIPT, '-Name', name, '-Volume', String(volume)],
    { windowsHide: true, timeout: 10000 }, (_e, out) => resolve(parseFloat((out || '').trim()))));
}

function quietMode() {
  return settings.get().quietWhileGaming && gamewatch.isGaming();
}

function orbWindow() {
  if (orbWin && !orbWin.isDestroyed()) return orbWin;
  const { workArea } = screen.getPrimaryDisplay();
  orbWin = new BrowserWindow({
    width: 120, height: 120, x: workArea.x + workArea.width - 140, y: workArea.y + 20,
    frame: false, transparent: true, resizable: false, movable: false, focusable: false, skipTaskbar: true,
    alwaysOnTop: true, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'orb-preload.js'), contextIsolation: true, backgroundThrottling: false },
  });
  orbWin.setAlwaysOnTop(true, 'screen-saver');
  orbWin.setIgnoreMouseEvents(true);
  orbWin.loadFile(path.join(__dirname, 'renderer', 'orb.html'));
  return orbWin;
}

function onUiState(state) {
  const s = settings.get();
  if (state === 'listening') warmModels(); // load while you're still talking
  const wantOrb = s.miniOrb === 'always' || (s.miniOrb === 'gaming' && gamewatch.isGaming());
  const mainVisible = win && win.isVisible() && !win.isMinimized() && win.isFocused();
  if (wantOrb && !mainVisible && state !== 'idle') {
    clearTimeout(orbHideTimer);
    const o = orbWindow();
    o.webContents.send('orb-state', state);
    if (!o.isVisible()) o.showInactive(); // never takes focus
  } else if (orbWin && !orbWin.isDestroyed()) {
    orbWin.webContents.send('orb-state', state);
    clearTimeout(orbHideTimer);
    orbHideTimer = setTimeout(() => orbWin && !orbWin.isDestroyed() && orbWin.hide(), state === 'idle' ? 1200 : 0);
  }
  if (quietMode() && s.duckSpotify !== false) {
    if (state === 'speaking' && duckedFrom === null) {
      duckedFrom = -2; // pending
      appVolume('Spotify', 0.2).then((v) => { duckedFrom = v >= 0 ? v : null; });
    } else if (state !== 'speaking' && duckedFrom !== null && duckedFrom >= 0) {
      const back = duckedFrom; duckedFrom = null;
      appVolume('Spotify', back);
    }
  } else if (duckedFrom >= 0) {
    const back = duckedFrom; duckedFrom = null;
    appVolume('Spotify', back);
  }
}

const prettyGame = (g) => ({ 'fortniteclient-win64-shipping': 'Fortnite', rocketleague: 'Rocket League', 'valorant-win64-shipping': 'Valorant', cs2: 'Counter-Strike 2', r5apex: 'Apex Legends', robloxplayerbeta: 'Roblox', 'minecraft.windows': 'Minecraft' }[g] || g);

function checkForUpdates() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => send('status', `Update ${info.version} is ready and installs when you quit Jarvis.`));
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  check();
  setInterval(check, 6 * 60 * 60 * 1000);
}

function startGameWatch() {
  gamewatch.start(() => settings.get(), async (game) => {
    const s = settings.get();
    send('gaming', game ? prettyGame(game) : null);
    if (game) {
      setTimeout(() => send('status', ''), 4000);
      if (s.autoGameMode && !gamemode.isOn()) { autoGameModeOn = true; await gamemode.enable(s); }
    } else if (autoGameModeOn) {
      autoGameModeOn = false;
      await gamemode.disable();
    }
  });
}

function progressTracker(step) {
  const files = {};
  return (p) => {
    if (!p || p.status !== 'progress' || !p.total) return;
    files[p.file] = { loaded: p.loaded, total: p.total };
    const all = Object.values(files);
    const pct = Math.round(all.reduce((s, f) => s + f.loaded, 0) / all.reduce((s, f) => s + f.total, 0) * 100);
    send('setup-progress', { step, pct, text: 'Downloading…' });
  };
}

let speechJob = null;
function prepareSpeech() {
  if (speechJob) return speechJob;
  const s = settings.get();
  tts.setProgressHandler(progressTracker('voice'));
  const whisper = stt.ensure(s.sttModel, () => {}, progressTracker('speech'))
    .then(() => send('setup-progress', { step: 'speech', pct: 100, done: true }))
    .catch((e) => send('setup-progress', { step: 'speech', error: e.message }));
  const voice = (s.ttsEngine === 'kokoro' ? tts.preload({ ...s, ttsEngine: 'kokoro' }, () => {}) : Promise.resolve())
    .then(() => send('setup-progress', tts.isReady() || s.ttsEngine !== 'kokoro' ? { step: 'voice', pct: 100, done: true } : { step: 'voice', error: 'The voice model could not be loaded.' }));
  speechJob = Promise.all([whisper, voice]).finally(() => { speechJob = null; tts.setProgressHandler(null); });
  return speechJob;
}

const setupProgress = (step) => (p) => send('setup-progress', { step, ...p });
ipcMain.handle('setup:status', () => setup.ollamaStatus(settings.get().providers.ollama.url));
ipcMain.handle('setup:startOllama', () => setup.startOllama(settings.get().providers.ollama.url));
ipcMain.handle('setup:testChat', (_e, model) => setup.testChat(settings.get().providers.ollama.url, model, setupProgress('ai')));
ipcMain.handle('setup:testVision', (_e, model) => setup.testVision(settings.get().providers.ollama.url, model, setupProgress('vision')));
ipcMain.on('setup:prepareSpeech', () => { prepareSpeech(); });
ipcMain.handle('setup:finish', (_e, picks) => {
  const s = settings.get();
  const next = { ...s, setupDone: true, provider: picks.aiModel ? 'ollama' : s.provider, visionModel: picks.visionModel || s.visionModel, micId: picks.micId ?? s.micId };
  if (picks.aiModel) next.providers = { ...s.providers, ollama: { ...s.providers.ollama, model: picks.aiModel } };
  const saved = settings.save(next);
  llm.warmup(saved);
  return saved;
});

ipcMain.handle('settings:get', () => settings.get());
ipcMain.handle('settings:save', (_e, next) => {
  const prev = settings.get();
  next.spotify = { ...prev.spotify, clientId: (next.spotify?.clientId ?? prev.spotify.clientId).trim() };
  const s = settings.save(next);
  win.setAlwaysOnTop(!!s.alwaysOnTop);
  app.setLoginItemSettings({ openAtLogin: !!s.startWithWindows });
  tray?.setToolTip(s.assistantName);
  const hotkeyOk = registerHotkey();
  llm.warmup(s);
  applyMemorySaver(s);
  if (s.sttModel !== prev.sttModel && !s.memorySaver) stt.ensure(s.sttModel, (m) => send('status', m)).catch(() => {});
  if (s.ttsEngine === 'kokoro' && !s.memorySaver) tts.preload(s, (m) => send('status', m));
  return { settings: s, hotkeyOk };
});
ipcMain.handle('ollama:models', (_e, url) => llm.listOllamaModels(url));
ipcMain.handle('tts:synth', async (_e, text, over) => {
  try { return await tts.synth({ ...settings.get(), ...(over || {}) }, text); } catch (e) { return { error: e.message }; }
});
ipcMain.on('tts:cancel', () => tts.cancel());
ipcMain.handle('tts:voices', async () => { try { return await tts.kokoroVoices(); } catch { return []; } });
ipcMain.handle('spotify:connect', async (_e, clientId) => {
  try {
    const cur = settings.get();
    settings.save({ ...cur, spotify: { ...cur.spotify, clientId: clientId.trim() } });
    await spotify.connect(clientId.trim());
    showWindow();
    return { ok: true, settings: settings.get() };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('discord:sendKey', async (_e, key, delayMs) => { await new Promise((r) => setTimeout(r, delayMs || 0)); await discord.sendKey(key); return true; });
ipcMain.handle('discord:status', () => discord.status());
ipcMain.handle('spotify:disconnect', () => { spotify.disconnect(); return settings.get(); });
ipcMain.handle('transcribe', async (_e, buf) => {
  const audio = new Float32Array(buf);
  try {
    return await stt.transcribe(audio, settings.get().sttModel, (m) => send('status', m));
  } catch (e) {
    send('status', 'Speech model error: ' + e.message);
    return '';
  }
});
ipcMain.on('process-text', (_e, text, opts) => processText(text, opts));
ipcMain.on('ui-state', (_e, state) => onUiState(state));
let lastWake = 0;
ipcMain.on('wake:feed', async (_e, buf, seq, whileSpeaking) => {
  const s = settings.get();
  if (!s.wakeWord) return;
  const score = await wakeword.feed(new Float32Array(buf));
  let threshold = 0.85 - 0.5 * (s.wakeSensitivity ?? 0.5);
  if (whileSpeaking) threshold = Math.max(threshold, 0.8); // stricter while Jarvis talks, so its own voice can't trigger it
  if (score >= threshold && Date.now() - lastWake > 2500) {
    lastWake = Date.now();
    if (s.popOnWake && !gamewatch.isGaming() && (!win.isVisible() || win.isMinimized())) win.showInactive();
    send('wake', seq);
    wakeword.reset();
  }
});
ipcMain.on('abort', () => llm.abort());
ipcMain.on('win:minimize', () => win.minimize());
ipcMain.on('win:hide', () => win.hide());
ipcMain.on('app:quit', () => { quitting = true; app.quit(); });

app.whenReady().then(() => {
  app.setAppUserModelId('com.local.jarvis');
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media'));
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => perm === 'media');
  createWindow();
  if (!OFFSCREEN) {
    createTray();
    registerHotkey();
  }
  const s = settings.get();
  spotify.init({ get: () => settings.get().spotify, save: (sp) => settings.save({ ...settings.get(), spotify: sp }) });
  applyMemorySaver(s);
  wakeword.load().catch((e) => send('status', 'Wake word failed to load: ' + e.message));
  // everything else waits until the window is up, so Jarvis appears right away
  setTimeout(() => {
    llm.warmup(s);
    commands.indexApps();
    startGameWatch();
    checkForUpdates();
    if (!s.memorySaver) warmModels();
  }, 4000);
});

// With memory saver on, the speech and voice models load when you start talking and unload after 10 idle minutes
function applyMemorySaver(s) {
  const minutes = s.memorySaver ? 10 : 0;
  stt.setIdleUnload(minutes);
  tts.setIdleUnload(minutes);
}

function warmModels() {
  const s = settings.get();
  stt.ensure(s.sttModel, (msg) => send('status', msg)).catch((e) => send('status', 'Speech model failed to load: ' + e.message));
  tts.preload(s, (msg) => send('status', msg));
}

app.on('second-instance', showWindow);
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', (e) => e.preventDefault());
