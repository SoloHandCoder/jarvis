const path = require('path');
const { execFile } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'assets', 'discord.ps1').replace('app.asar', 'app.asar.unpacked');
const VK = { F13: 0x7c, F14: 0x7d, F15: 0x7e, F16: 0x7f, F17: 0x80, F18: 0x81, F19: 0x82, F20: 0x83 };
const DEFAULT_KEYS = { mute: 'F13', deafen: 'F14', disconnect: 'F15' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const ps = (args) => new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args],
  { windowsHide: true, timeout: 15000 }, (_e, out) => resolve(out || '')));

async function state() {
  const out = await ps(['-File', SCRIPT]);
  try { return JSON.parse(out.trim().split(/\r?\n/).pop()); } catch { return { ok: false, error: 'no-answer' }; }
}

function sendKey(name) {
  const vk = VK[name];
  if (!vk) return Promise.resolve();
  return ps(['-Command', `$k = Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte b, byte s, int f, int e);' -Name K -Namespace D -PassThru; $k::keybd_event(${vk},0,0,0); Start-Sleep -Milliseconds 40; $k::keybd_event(${vk},0,2,0)`]);
}

const keys = (settings) => ({ ...DEFAULT_KEYS, ...(settings.discordKeys || {}) });
const SETUP = 'Discord didn\'t react. Set up the Discord keybinds once in my settings, under Discord.';

async function setFlag(settings, flag, want) {
  const st = await state();
  if (!st.running) return "Discord isn't open.";
  const label = flag === 'muted' ? ['muted', 'unmuted'] : ['deafened', 'undeafened'];
  if (st.ok && st[flag] === want) return `You're already ${want ? label[0] : label[1]}.`;
  await sendKey(keys(settings)[flag === 'muted' ? 'mute' : 'deafen']);
  if (!st.ok) return want ? `${label[0][0].toUpperCase() + label[0].slice(1)}.` : 'Done.'; // couldn't read state; trust the keybind
  await wait(500);
  const after = await state();
  if (after.ok && after[flag] !== want) return SETUP;
  return want ? (flag === 'muted' ? 'Muted.' : 'Deafened.') : (flag === 'muted' ? "You're unmuted." : 'Undeafened.');
}

async function leave(settings) {
  const st = await state();
  if (!st.running) return "Discord isn't open.";
  if (st.ok && !st.inCall) return "You're not in a call.";
  await sendKey(keys(settings).disconnect);
  await wait(600);
  const after = await state();
  if (after.ok && after.inCall) return SETUP;
  return 'Left the call.';
}

const SEND_SCRIPT = path.join(__dirname, '..', 'assets', 'discord-send.ps1').replace('app.asar', 'app.asar.unpacked');

async function sendMessage(to, message) {
  const out = await ps(['-STA', '-File', SEND_SCRIPT, '-To', to, '-Message', message]);
  let r;
  try { r = JSON.parse(out.trim().split(String.fromCharCode(10)).pop().trim()); } catch { return 'Something went wrong sending that.'; }
  if (r.ok) return `Sent to ${r.chat.replace(/^@/, '')}.`;
  if (r.error === 'not-running') return "Discord isn't open.";
  if (r.error === 'wrong-chat') return `I couldn't find a chat called ${to}, so I didn't send anything.`;
  return "I couldn't switch to Discord, so I didn't send anything.";
}

async function status() {
  const st = await state();
  if (!st.running) return "Discord isn't open.";
  if (!st.ok) return "I can't read Discord right now.";
  const parts = [st.inCall ? "You're in a call" : "You're not in a call", st.deafened ? 'deafened' : st.muted ? 'muted' : 'with your mic on'];
  return `${parts[0]}, ${parts[1]}.`;
}

async function inCall() {
  const st = await state();
  return !!(st.ok && st.inCall);
}

module.exports = {
  state, status, inCall, sendKey, leave, sendMessage, DEFAULT_KEYS,
  mute: (s) => setFlag(s, 'muted', true),
  unmute: (s) => setFlag(s, 'muted', false),
  deafen: (s) => setFlag(s, 'deafened', true),
  undeafen: (s) => setFlag(s, 'deafened', false),
};
