const { contextBridge, ipcRenderer } = require('electron');

const on = (ch) => (cb) => ipcRenderer.on(ch, (_e, ...a) => cb(...a));

contextBridge.exposeInMainWorld('jarvis', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  ollamaModels: (url) => ipcRenderer.invoke('ollama:models', url),
  transcribe: (float32) => ipcRenderer.invoke('transcribe', float32.buffer),
  wakeFeed: (float32, seq, whileSpeaking) => ipcRenderer.send('wake:feed', float32.buffer, seq, !!whileSpeaking),
  onWake: on('wake'),
  uiState: (s) => ipcRenderer.send('ui-state', s),
  processText: (t, opts) => ipcRenderer.send('process-text', t, opts || {}),
  synth: (text, over) => ipcRenderer.invoke('tts:synth', text, over || null),
  cancelSynth: () => ipcRenderer.send('tts:cancel'),
  kokoroVoices: () => ipcRenderer.invoke('tts:voices'),
  spotifyConnect: (clientId) => ipcRenderer.invoke('spotify:connect', clientId),
  spotifyDisconnect: () => ipcRenderer.invoke('spotify:disconnect'),
  discordSendKey: (key, delayMs) => ipcRenderer.invoke('discord:sendKey', key, delayMs),
  discordStatus: () => ipcRenderer.invoke('discord:status'),
  abort: () => ipcRenderer.send('abort'),
  minimize: () => ipcRenderer.send('win:minimize'),
  hide: () => ipcRenderer.send('win:hide'),
  quit: () => ipcRenderer.send('app:quit'),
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
