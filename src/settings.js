const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  assistantName: 'Jarvis',
  userName: 'sir',
  hotkey: 'Control+Alt+J',
  alwaysOnTop: false,
  startWithWindows: false,
  speakResponses: true,
  wakeWord: true,
  wakeSensitivity: 0.5,
  smartActions: true,
  followUp: true,
  bargeIn: true,
  ttsEngine: 'kokoro',
  kokoroVoice: 'bm_george',
  openaiTtsKey: '',
  openaiVoice: 'onyx',
  elevenKey: '',
  elevenVoice: '',
  gameModeApps: ['OneDrive', 'ms-teams', 'Teams', 'PhoneExperienceHost', 'Widgets'],
  spotify: { clientId: '', refreshToken: '', accessToken: '', expiresAt: 0 },
  setupDone: false,
  memorySaver: true,
  micId: '',
  speakerId: '',
  micSensitivity: 0.5,
  endSilenceMs: 1100,
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  voiceVolume: 1,
  wakeChime: true,
  popOnWake: true,
  startHidden: false,
  autoGameMode: true,
  quietWhileGaming: true,
  duckSpotify: true,
  miniOrb: 'gaming',
  gameExes: [],
  homeCity: '',
  braveKey: '',
  tempUnit: 'celsius',
  visionModel: 'qwen2.5vl:3b',
  discordKeys: { mute: 'F13', deafen: 'F14', disconnect: 'F15' },
  voice: '',
  rate: 1.05,
  pitch: 1.0,
  sttModel: 'Xenova/whisper-base.en',
  provider: 'ollama',
  providers: {
    ollama: { url: 'http://127.0.0.1:11434', model: 'qwen2.5:3b' },
    anthropic: { apiKey: '', model: 'claude-opus-5-5' },
    openai: { apiKey: '', model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com/v1' },
    groq: { apiKey: '', model: 'llama-3.3-70b-versatile', baseUrl: 'https://api.groq.com/openai/v1' },
    openrouter: { apiKey: '', model: 'meta-llama/llama-3.3-70b-instruct', baseUrl: 'https://openrouter.ai/api/v1' },
    custom: { apiKey: '', model: '', baseUrl: 'http://127.0.0.1:1234/v1' },
  },
  systemPrompt:
    'You are {name}, a witty, helpful personal voice assistant running on the user\'s Windows PC. ' +
    'Your replies are spoken aloud, so keep them short (1-3 sentences unless asked for more), ' +
    'conversational, and never use markdown, lists, code blocks or emojis. Address the user as {user}.',
  aliases: [],
};

function file() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function merge(base, over) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const k of Object.keys(over || {})) {
    const v = over[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      out[k] = merge(base[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

let current = null;

function load() {
  try {
    const saved = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (!('setupDone' in saved)) saved.setupDone = true; // set up before the setup screen existed
    current = merge(DEFAULTS, saved);
  } catch {
    current = merge(DEFAULTS, {});
  }
  if (current.hotkey === 'Control+Shift+Space') current.hotkey = DEFAULTS.hotkey; // old default clashed with games
  return current;
}

function get() {
  return current || load();
}

function save(next) {
  current = merge(DEFAULTS, next);
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(current, null, 2));
  return current;
}

module.exports = { get, save, load, DEFAULTS };
