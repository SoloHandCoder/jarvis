const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'docs');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.setPath('userData', path.join(app.getPath('temp'), 'jarvis-screenshots'));

app.whenReady().then(async () => {
  const { DEFAULTS } = require('../src/settings');
  const settings = JSON.parse(JSON.stringify(DEFAULTS));
  settings.providers.ollama.model = 'qwen2.5:3b';
  settings.wakeWord = false; // no microphone while rendering
  settings.followUp = false;
  settings.homeCity = 'London';
  fs.mkdirSync(outDir, { recursive: true });

  const win = new BrowserWindow({
    width: 440, height: 760, show: false, frame: false, backgroundColor: '#05080f',
    webPreferences: { offscreen: true, preload: path.join(__dirname, 'demo-preload.js'), contextIsolation: true,
      additionalArguments: ['--demo-settings=' + JSON.stringify(settings)] },
  });
  win.webContents.setFrameRate(30);
  await win.loadFile(path.join(root, 'renderer', 'index.html'));
  win.webContents.setAudioMuted(true);
  await win.webContents.executeJavaScript('speechSynthesis.speak = () => {}; settings && (settings.speakResponses = false); 1').catch(() => {});
  await wait(800);
  const emit = (name, ...args) => win.webContents.send('demo', name, ...args);
  const shot = async (file) => { await wait(400); fs.writeFileSync(path.join(outDir, file), (await win.webContents.capturePage()).toPNG()); console.log('saved', file); };

  await win.webContents.executeJavaScript("document.getElementById('log').innerHTML = ''");
  emit('gaming', 'Fortnite');
  emit('user-text', "what's the weather in London tomorrow");
  emit('assistant-full', 'Tomorrow in London: light rain, 6 to 9 degrees, 70 percent chance of rain.', { silent: false });
  emit('user-text', 'play Blinding Lights on Spotify');
  emit('assistant-full', 'Playing Blinding Lights by The Weeknd.');
  emit('user-text', 'remember that my Minecraft server IP is in the pinned message');
  emit('assistant-full', "Got it, I'll remember that.");
  await win.webContents.executeJavaScript("setStatus(''); setState('speaking'); level = 0.8; 1");
  await shot('screenshot-main.png');

  await win.webContents.executeJavaScript("setState('listening'); level = 0.6; 1");
  await shot('screenshot-listening.png');

  await win.webContents.executeJavaScript("setState('idle'); document.getElementById('btnSettings').click(); 1");
  await wait(600);
  await shot('screenshot-settings.png');
  await win.webContents.executeJavaScript("document.querySelector('[name=autoGameMode]').closest('label').scrollIntoView({ block: 'start' }); document.querySelector('.drawer-body').scrollTop -= 60; 1");
  await shot('screenshot-settings-gaming.png');

  const orb = new BrowserWindow({ width: 360, height: 200, show: false, frame: false, backgroundColor: '#1b2333',
    webPreferences: { offscreen: true, preload: path.join(root, 'orb-preload.js'), contextIsolation: true } });
  await orb.loadFile(path.join(root, 'renderer', 'orb.html'));
  await orb.webContents.executeJavaScript(`document.documentElement.style.cssText = 'height:100%;background:linear-gradient(135deg,#2b3b55,#141a26 60%,#3a2a1c)'; document.body.style.cssText = 'height:100%;background:transparent';
    document.getElementById('c').style.cssText += ';position:absolute;left:220px;top:30px'; document.getElementById('label').style.cssText += ';left:220px;width:120px;bottom:38px'; 1`);
  orb.webContents.send('orb-state', 'listening', 0.7);
  await wait(700);
  fs.writeFileSync(path.join(outDir, 'screenshot-mini-orb.png'), (await orb.webContents.capturePage()).toPNG());
  console.log('saved screenshot-mini-orb.png');

  fs.copyFileSync(path.join(root, 'assets', 'icon256.png'), path.join(outDir, 'icon.png'));
  app.exit(0);
});
