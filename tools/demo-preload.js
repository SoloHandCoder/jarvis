const { contextBridge, ipcRenderer } = require('electron');

const listeners = {};
const on = (name) => (cb) => { (listeners[name] ||= []).push(cb); };
ipcRenderer.on('demo', (_e, name, ...args) => (listeners[name] || []).forEach((cb) => cb(...args)));

const settings = JSON.parse(process.argv.find((a) => a.startsWith('--demo-settings=')).slice('--demo-settings='.length));

contextBridge.exposeInMainWorld('jarvis', {
  getSettings: async () => settings,
  saveSettings: async (s) => ({ settings: s, hotkeyOk: true }),
  ollamaModels: async () => ['qwen2.5:3b', 'qwen2.5:1.5b', 'qwen2.5vl:3b', 'llama3.2:3b'],
  transcribe: async () => '',
  wakeFeed: () => {},
  onWake: on('wake'),
  uiState: () => {},
  processText: () => {},
  synth: async () => ({ error: 'cancelled' }),
  cancelSynth: () => {},
  kokoroVoices: async () => [
    { id: 'bm_george', name: 'George', language: 'en-gb', gender: 'Male' },
    { id: 'bm_lewis', name: 'Lewis', language: 'en-gb', gender: 'Male' },
    { id: 'bf_emma', name: 'Emma', language: 'en-gb', gender: 'Female' },
    { id: 'am_michael', name: 'Michael', language: 'en-us', gender: 'Male' },
  ],
  spotifyConnect: async () => ({ ok: false }),
  spotifyDisconnect: async () => settings,
  discordSendKey: async () => true,
  discordStatus: async () => "You're not in a call, with your mic on.",
  abort: () => {},
  minimize: () => {},
  hide: () => {},
  quit: () => {},
  onToggleListen: on('toggle-listen'),
  onGaming: on('gaming'),
  onStatus: on('status'),
  onUserText: on('user-text'),
  onAssistantStart: on('assistant-start'),
  onAssistantToken: on('assistant-token'),
  onAssistantEnd: on('assistant-end'),
  onAssistantFull: on('assistant-full'),
  onAssistantError: on('assistant-error'),
});
