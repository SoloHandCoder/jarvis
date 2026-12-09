const { shell, Notification } = require('electron');
const { execFile, exec } = require('child_process');
const os = require('os');
const fs = require('fs');
const path = require('path');
const gamemode = require('./gamemode');
const spotify = require('./spotify');
const discord = require('./discord');
const files = require('./files');
const memory = require('./memory');
const web = require('./web');
const screenAi = require('./screen');

const ps = (script) =>
  new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, maxBuffer: 1 << 24 }, (err, stdout) =>
      resolve(err ? '' : stdout));
  });

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

function score(query, candidate) {
  const q = norm(query), c = norm(candidate);
  if (!q || !c) return 0;
  if (q === c) return 100;
  if (c.replace(/ /g, '') === q.replace(/ /g, '')) return 95;
  if (c.startsWith(q)) return 85;
  if (c.includes(q)) return 70;
  const qt = q.split(' '), ct = c.split(' ');
  const hits = qt.filter((t) => ct.some((w) => w.startsWith(t) || t.startsWith(w) && w.length > 2)).length;
  return hits ? Math.round((hits / qt.length) * 60 - (ct.length - hits) * 2) : 0;
}

function best(query, items, key) {
  let top = null, topScore = 0;
  for (const it of items) {
    const s = score(query, key(it));
    if (s > topScore) { top = it; topScore = s; }
  }
  return topScore >= 45 ? top : null;
}

const NUMS = { zero: 0, one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90, hundred: 100, half: 0.5 };
function toNumber(s) {
  if (!s) return NaN;
  const n = parseFloat(s);
  if (!isNaN(n)) return n;
  return s.split(/[\s-]+/).reduce((acc, w) => acc + (NUMS[w] ?? 0), 0) || NaN;
}

let apps = [];
async function indexApps() {
  const out = await ps('Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress');
  try {
    const list = JSON.parse(out || '[]');
    apps = (Array.isArray(list) ? list : [list]).filter((a) => a?.Name && !/uninstall|readme|help|documentation/i.test(a.Name));
  } catch { apps = []; }
  return apps.length;
}

const SITES = {
  youtube: 'https://youtube.com', google: 'https://google.com', gmail: 'https://mail.google.com', github: 'https://github.com',
  reddit: 'https://reddit.com', twitter: 'https://x.com', x: 'https://x.com', twitch: 'https://twitch.tv', netflix: 'https://netflix.com',
  'chat gpt': 'https://chatgpt.com', chatgpt: 'https://chatgpt.com', claude: 'https://claude.ai', roblox: 'https://www.roblox.com',
  'roblox create': 'https://create.roblox.com', curseforge: 'https://www.curseforge.com/minecraft', modrinth: 'https://modrinth.com',
  amazon: 'https://amazon.com', wikipedia: 'https://wikipedia.org', instagram: 'https://instagram.com', tiktok: 'https://tiktok.com',
  'google drive': 'https://drive.google.com', maps: 'https://maps.google.com', 'google maps': 'https://maps.google.com',
};

const home = os.homedir();
const PLACES = {
  downloads: path.join(home, 'Downloads'), documents: path.join(home, 'Documents'), desktop: path.join(home, 'Desktop'),
  pictures: path.join(home, 'Pictures'), music: path.join(home, 'Music'), videos: path.join(home, 'Videos'),
  'file explorer': 'explorer.exe', explorer: 'explorer.exe', 'this pc': 'shell:MyComputerFolder', 'recycle bin': 'shell:RecycleBinFolder',
  settings: 'ms-settings:', 'windows settings': 'ms-settings:', 'task manager': 'taskmgr.exe', 'control panel': 'control.exe',
  'bluetooth settings': 'ms-settings:bluetooth', 'wifi settings': 'ms-settings:network-wifi', 'display settings': 'ms-settings:display',
  'sound settings': 'ms-settings:sound', 'windows update': 'ms-settings:windowsupdate', 'command prompt': 'cmd.exe',
  terminal: 'wt.exe', powershell: 'powershell.exe', notepad: 'notepad.exe', calculator: 'calc.exe', paint: 'mspaint.exe',
  'snipping tool': 'ms-screenclip:',
};

function launch(target) {
  if (/^[a-z][a-z0-9+.-]*:(?!\\)/i.test(target) || /^https?:/i.test(target)) return shell.openExternal(target);
  if (fs.existsSync(target)) return shell.openPath(target);
  exec(`start "" "${target}"`, { windowsHide: true });
}

// How people describe apps -> which installed app that usually means (first installed match wins)
const APP_HINTS = [
  [/\broblox studio\b|\bmake roblox games\b/, /roblox studio/i],
  [/\broblox\b|\bbuilding game with friends\b/, /^roblox( player)?$/i],
  [/\bblocks?\b|\bcubes?\b|\bmine ?craft\b|\bcrafting game\b/, /^minecraft launcher$|^minecraft/i],
  [/\bbrowser\b|\binternet\b|\bsurf the web\b/, /^(google chrome|chrome|microsoft edge|firefox|opera gx|opera|brave|vivaldi)$/i],
  [/\bmusic\b|\bsongs?\b/, /^spotify$|apple music/i],
  [/\bchat app\b|\bservers?\b|\bvoice ?chat\b|\btalk to my friends\b|\bcall my friends\b/, /^discord/i],
  [/\bcode\b|\bcoding\b|\bprogramming\b|\bcode editor\b|\bide\b/, /visual studio code|^cursor$|intellij|pycharm|webstorm|^visual studio/i],
  [/\b3d\b|\bmodell?ing\b|\bsculpt/, /^blender/i],
  [/\bepic\b|\bfortnite launcher\b/, /epic games launcher/i],
  [/\bsteam\b|\bgame library\b/, /^steam$/i],
  [/\bgame engine\b|\bunity\b/, /unity hub|^unity/i],
  [/\bnotes?\b/, /obsidian|onenote|^notepad$/i],
  [/\be ?mail\b|\binbox\b/, /outlook|^mail$|thunderbird/i],
  [/\brecord(ing)?\b|\bscreen recorder\b|\bstreaming software\b/, /obs studio|^obs/i],
  [/\bvideo edit/, /davinci|capcut|premiere|clipchamp|shotcut/i],
  [/\bphoto edit|\bimage edit|\bdraw(ing)?\b/, /photoshop|gimp|paint\.net|krita|^paint$/i],
  [/\bterminal\b|\bcommand line\b/, /^terminal$|windows terminal|^powershell$/i],
  [/\bcalculator\b/, /^calculator$/i],
];

function appFromDescription(desc) {
  const d = norm(desc);
  for (const [re, appRe] of APP_HINTS) {
    if (!re.test(d)) continue;
    const a = apps.find((x) => appRe.test(x.Name));
    if (a) return a;
  }
  return null;
}

// Only opens on a confident match (exact shortcut, place, site or app name); otherwise returns null
async function openExact(name, settings, appOnly = false) {
  const q = norm(name);
  const alias = (settings.aliases || []).find((a) => score(q, a.phrase) >= 85);
  if (alias) { launch(alias.target); return `Opening ${alias.phrase}.`; }
  if (PLACES[q] && !appOnly) { launch(PLACES[q]); return `Opening ${name}.`; }
  if (SITES[q] && !appOnly) { shell.openExternal(SITES[q]); return `Opening ${name}.`; }
  // "the minecraft mod folder" is a folder, not the game: let the AI search the user's files
  if (/\b(folder|folders|file|files|document|documents|pictures?|photos?|screenshots?|videos?|download|downloads|project)\b/.test(q)) return null;
  if (!apps.length) await indexApps();
  const app = apps.find((a) => score(q, a.Name) >= 85) || appFromDescription(q);
  if (app) { exec(`explorer.exe "shell:AppsFolder\\${app.AppID}"`, { windowsHide: true }); return `Opening ${app.Name}.`; }
  return null;
}

async function openFile(args) {
  let hits = await files.find(args);
  // the AI sometimes guesses the wrong folder: look everywhere before giving up
  if (!hits.length && args.location && args.location !== 'anywhere' && args.query) hits = await files.find({ ...args, location: 'anywhere' });
  const hit = hits[0];
  const what = args.latest ? `the newest item in ${args.location || 'your folders'}` : args.query;
  if (!hit) return `I couldn't find ${what}.`;
  const label = path.basename(hit.path);
  if (!hit.isDir && files.isRunnable(hit.path)) {
    pendingConfirm = { action: () => { shell.openPath(hit.path); return `Running ${label}.`; }, label: null, until: Date.now() + 20000 };
    return `${label} is a program. Should I run it?`;
  }
  const err = await shell.openPath(hit.path);
  return err ? `Windows couldn't open ${label}: ${err}` : `Opening ${label}.`;
}

async function openThing(name, settings) {
  const q = norm(name);
  const alias = best(q, settings.aliases || [], (a) => a.phrase);
  if (alias) { launch(alias.target); return `Opening ${alias.phrase}.`; }
  if (PLACES[q]) { launch(PLACES[q]); return `Opening ${name}.`; }
  if (SITES[q]) { shell.openExternal(SITES[q]); return `Opening ${name}.`; }
  if (!apps.length) await indexApps();
  const app = apps.find((a) => score(q, a.Name) >= 85) || appFromDescription(q) || best(q, apps, (a) => a.Name);
  if (app) { exec(`explorer.exe "shell:AppsFolder\\${app.AppID}"`, { windowsHide: true }); return `Opening ${app.Name}.`; }
  const site = best(q, Object.keys(SITES), (k) => k);
  if (site) { shell.openExternal(SITES[site]); return `Opening ${site}.`; }
  if (/^[\w-]+\.(com|org|net|io|gg|dev|tv|co)$/.test(name.trim().toLowerCase())) {
    shell.openExternal('https://' + name.trim().toLowerCase()); return `Opening ${name}.`;
  }
  return `I couldn't find anything called ${name}.`;
}

async function closeThing(name) {
  const out = await ps('Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object ProcessName,MainWindowTitle,Description | ConvertTo-Json -Compress');
  let procs = [];
  try { procs = JSON.parse(out || '[]'); procs = Array.isArray(procs) ? procs : [procs]; } catch { /* none */ }
  procs = procs.filter((p) => !/^(electron|jarvis|explorer|textinputhost|applicationframehost|shellexperiencehost)$/i.test(p.ProcessName));
  const p = best(name, procs, (x) => x.ProcessName) || best(name, procs, (x) => x.Description || '') || best(name, procs, (x) => x.MainWindowTitle || '');
  if (!p) return `I don't see ${name} running.`;
  exec(`taskkill /IM "${p.ProcessName}.exe"`, { windowsHide: true }); // graceful close, apps can still ask to save
  return `Closing ${p.Description || p.ProcessName}.`;
}

const KEY = { volUp: 0xaf, volDown: 0xae, mute: 0xad, next: 0xb0, prev: 0xb1, playPause: 0xb3 };
function pressKey(vk, times = 1) {
  return ps(`$sig='[DllImport("user32.dll")] public static extern void keybd_event(byte b,byte s,int f,int e);';` +
    `$k=Add-Type -MemberDefinition $sig -Name K -Namespace W -PassThru; for($i=0;$i -lt ${times};$i++){$k::keybd_event(${vk},0,0,0);$k::keybd_event(${vk},0,2,0)}`);
}

let pendingConfirm = null; // { action, label, until }
const timers = [];

function notify(title, body) {
  try { new Notification({ title, body }).show(); } catch { /* ignore */ }
}

const DC_MUTE = /^(mute|silence) (me|myself|my (mic|microphone)|(on |in )?discord|my discord( mic)?|my mic on discord)$|^(turn off|disable) my (mic|microphone)$/;
const DC_UNMUTE = /^unmute (me|myself|my (mic|microphone)|(on |in )?discord|my discord( mic)?|my mic on discord)$|^(turn on|enable) my (mic|microphone)$/;
const DC_DEAFEN = /^deafen( me| myself|( on| in)? discord)?$/;
const DC_UNDEAFEN = /^undeafen( me| myself|( on| in)? discord)?$/;
const DC_LEAVE = /^(leave|exit|quit|end|drop|hang up)( the| this| my)?( discord)? (call|vc|voice|voice chat|voice channel|channel)( on discord)?$|^disconnect( me)?( from( the)? (call|vc|voice|voice chat|voice channel|discord))?$|^hang up$/;
const DC_STATUS = /^(am i (muted|deafened|in a call)( on discord)?|discord status|what s my discord status|are you sure i m (muted|unmuted))$/;

// "play my liked songs", "shuffle my favorites", "songs I like", "my library"
const LIKED = /\b(liked|favou?rite|saved) (songs|music|tracks|playlist)\b|\bmy (favou?rites|likes|library|liked)\b|\bsongs i (like|love|liked|saved)\b/;
const PLAY_VERB = /^(play|put on|start|shuffle|resume|queue up|listen to|blast)\b|^(i (wanna|want to|would like to)|let me|let s|lets) (hear|listen to)\b/;
const MEDIA_NEXT = /^(skip|next)( (the|this|that))?( (song|track|one|it|tune))?$|^(play |go to )?(the )?next( (song|track|one))?$|^skip (it|this one|ahead)$|^(i don t like this|i hate this)( song)?$/;
const MEDIA_PREV = /^(previous|last|go back|back)( (a|one|to the))?( (previous|last))?( (song|track|one))( again)?$|^(play |go to )?(the )?(previous|last) (song|track|one)( again)?$|^go back$|^(previous|back)$/;

function parseDiscordMessage(raw) {
  const s = raw.trim().replace(/^(hey |ok |okay )?jarvis[,.!]?\s*/i, '').replace(/^(can you|could you|please)\s+/i, '');
  const pats = [
    /^(?:send|write)\s+(?:a\s+)?(?:discord\s+)?(?:message|msg|dm|text)\s+to\s+(.+?)\s+(?:on|in)\s+discord[,:]?\s*(?:saying|that says|that)?[,:]?\s+(.+)$/i,
    /^(?:send|write)\s+(?:a\s+)?(?:discord\s+)?(?:message|msg|dm)\s+to\s+(.+?)\s*(?:saying|that says)[,:]?\s+(.+)$/i,
    /^(?:message|dm)\s+(.+?)\s+(?:on|in)\s+discord[,:]?\s*(?:saying|that)?[,:]?\s+(.+)$/i,
    /^(?:tell)\s+(.+?)\s+(?:on|in)\s+discord[,:]?\s*(?:that)?[,:]?\s+(.+)$/i,
    /^(?:on discord|discord)[,:]?\s+(?:tell|message|dm)\s+(.+?)[,:]?\s*(?:saying|that)?[,:]?\s+(.+)$/i,
  ];
  for (const p of pats) {
    const m = s.match(p);
    if (m) return { to: m[1].replace(/[.,!?]+$/, '').trim(), message: m[2].trim() };
  }
  return null;
}

function confirmDiscordMessage(to, message) {
  pendingConfirm = { action: () => discord.sendMessage(to, message), label: null, until: Date.now() + 20000 };
  return { say: `Send "${message}" to ${to} on Discord? I'll switch to Discord for a second.`, listenAgain: true };
}

async function setVolume(level) {
  const v = Math.max(0, Math.min(100, Math.round(level)));
  await pressKey(KEY.volDown, 50);
  await pressKey(KEY.volUp, Math.round(v / 2));
  return `Volume set to ${v} percent.`;
}

function startTimer(seconds, label, settings, ctx) {
  const id = setTimeout(() => {
    const msg = label ? `Reminder: ${label}.` : 'Your timer is done.';
    notify(settings.assistantName, msg);
    ctx.announce(msg);
  }, seconds * 1000);
  timers.push(id);
  const [n, unit] = seconds >= 3600 && seconds % 3600 === 0 ? [seconds / 3600, 'hour'] : seconds >= 60 ? [+(seconds / 60).toFixed(1), 'minute'] : [seconds, 'second'];
  const span = `${n} ${unit}${n === 1 ? '' : 's'}`;
  return label ? `Okay, I'll remind you in ${span}.` : `Timer set for ${span}.`;
}

async function systemStatus() {
  const load = await ps('(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average');
  const used = Math.round((1 - os.freemem() / os.totalmem()) * 100);
  const up = Math.round(os.uptime() / 3600);
  return `CPU is at ${Math.round(parseFloat(load) || 0)} percent, memory at ${used} percent, and you've been up for ${up} hour${up === 1 ? '' : 's'}.`;
}

const actions = {
  open_app: ({ name }, s) => openThing(String(name || ''), s),
  close_app: ({ name }) => closeThing(String(name || '')),
  set_volume: async ({ level, change }) => {
    if (change === 'mute') { await pressKey(KEY.mute); return 'Muted.'; }
    if (change === 'up') { await pressKey(KEY.volUp, 5); return 'Turned it up.'; }
    if (change === 'down') { await pressKey(KEY.volDown, 5); return 'Turned it down.'; }
    return typeof level === 'number' ? setVolume(level) : 'What volume should I set?';
  },
  media_control: async ({ action }) => {
    const k = { next: KEY.next, previous: KEY.prev }[action] || KEY.playPause;
    await pressKey(k);
    return { next: 'Skipping.', previous: 'Going back.' }[action] || 'Done.';
  },
  web_search: ({ query }) => { shell.openExternal('https://www.google.com/search?q=' + encodeURIComponent(query)); return `Searching for ${query}.`; },
  youtube: ({ query }) => { shell.openExternal('https://www.youtube.com/results?search_query=' + encodeURIComponent(query)); return `Searching YouTube for ${query}.`; },
  set_timer: ({ minutes, seconds, label }, s, ctx) => {
    const total = Math.round((minutes || 0) * 60 + (seconds || 0));
    return total > 0 ? startTimer(total, label, s, ctx) : 'How long should the timer be?';
  },
  system_status: () => systemStatus(),
  lock_pc: () => { exec('rundll32.exe user32.dll,LockWorkStation'); return 'Locking.'; },
  take_screenshot: () => { shell.openExternal('ms-screenclip:'); return 'Select the area to capture.'; },
  game_mode: ({ on }, s) => (on === false ? gamemode.disable() : gamemode.enable(s)),
  spotify_play: ({ query, kind }) => {
    const m = String(query || '').match(/^(track|song|artist|playlist|album)\s*[=:]\s*(.+)$/i);
    if (m) { kind = kind && kind !== 'track' ? kind : m[1].toLowerCase().replace('song', 'track'); query = m[2]; }
    return spotify.play(query, kind || 'track');
  },
  spotify_now_playing: () => spotify.nowPlaying(),
  spotify_like_current: () => spotify.likeCurrent(),
  weather: ({ place, when }, s) => web.weather(place || '', when === 'tomorrow' ? 'tomorrow' : 'today', s).catch(() => "I couldn't reach the weather service."),
  web_answer: ({ query }) => ({ webQuery: String(query || '') }),
  look_at_screen: ({ question }, s) => screenAi.ask(String(question || ''), s).catch((e) => "I couldn't look at the screen: " + e.message),
  discord_message: ({ to, message }) => confirmDiscordMessage(String(to || ''), String(message || '')).say,
  open_file: (args) => openFile({ query: String(args.query || ''), location: args.location, type: args.type, latest: !!args.latest }),
  remember: ({ fact }) => (memory.add(String(fact || '')) ? "Got it, I'll remember that." : 'What should I remember?'),
  discord: ({ action }, s) => ({ mute: discord.mute, unmute: discord.unmute, deafen: discord.deafen, undeafen: discord.undeafen,
    leave_call: discord.leave, status: () => discord.status() }[action] || discord.status)(s),
};

async function handle(raw, settings, ctx) {
  const name = norm(settings.assistantName || 'jarvis');
  let t = norm(raw)
    .replace(new RegExp(`^(hey |ok |okay |yo )?${name}\\b ?`), '')
    .replace(/^(can you |could you |would you |will you |please |i want you to |i need you to |go ahead and )+/, '')
    .replace(/ (please|for me|now|thanks|thank you)$/g, '')
    .trim();
  if (!t) return { say: `Yes, ${settings.userName || 'sir'}?` };

  if (pendingConfirm && Date.now() < pendingConfirm.until) {
    const p = pendingConfirm; pendingConfirm = null;
    if (/^(yes|yeah|yep|yup|confirm|do it|go ahead|sure|send it|ok|okay)\b/.test(t)) {
      const r = await p.action();
      return { say: p.label ? `${p.label}.` : r || 'Done.' };
    }
    if (/^(no|nope|cancel|stop|never mind|nevermind)\b/.test(t)) return { say: 'Cancelled.' };
  }
  pendingConfirm = null;

  let m;
  if (/^(turn on |enable |activate |start |switch to |go into )?(game|gaming) mode( on)?$|^(let s|time to) game$/.test(t)) return { say: await gamemode.enable(settings) };
  if (/^(turn off |disable |deactivate |stop |exit |end )(game|gaming) mode$|^(game|gaming) mode off$|^(normal|work) mode$|^(back to|switch to) normal( mode)?$/.test(t)) {
    return { say: await gamemode.disable() };
  }
  if (/\b(weather|forecast)\b|\bwill it (rain|snow)\b|\b(is it|it s) (going to|gonna) (rain|snow)\b|\bdo i need (an umbrella|a jacket)\b|^how (hot|cold|warm) is it/.test(t)) {
    const place = (t.match(/\b(?:in|for|at) ([a-z][a-z ]*?)(?: today| tomorrow| right now| now| this week)?$/) || [])[1];
    return { say: await web.weather(place && !/^(the|my|here)$/.test(place) ? place : '', /\btomorrow\b/.test(t) ? 'tomorrow' : 'today', settings).catch(() => "I couldn't reach the weather service.") };
  }
  if ((m = t.match(/^(?:what s|what is|tell me) the (?:latest|newest) (?:news )?(?:on|about|with) (.+)$|^(?:latest|recent) news (?:on|about) (.+)$|^who won (.+)$/))) {
    return { webQuery: m[3] ? 'who won ' + m[3] : (m[1] || m[2]) + ' latest news' };
  }
  if (/^(what s|what is) (on|happening on) (my|the) screen$|^(look at|read|check|describe) (my|the) screen\b|^what am i looking at$|^(explain|what does) (this|that) (error|message|mean|say)\b|^what does this (error|message) mean$|^what (app|program|window|game|website|site|video|show|movie) (is this|is open|am i (using|in|on|playing|watching))\b|^what am i (watching|playing|doing)( right now)?$|^what s this (video|picture|image|game|app)$/.test(t)) {
    return { say: await screenAi.ask(raw, settings).catch((e) => "I couldn't look at the screen: " + e.message) };
  }
  if (/^remember (that |this )?./.test(t)) {
    const fact = raw.replace(/^[\s\S]*?\bremember\b( that| this)?[\s,:]*/i, '');
    return { say: memory.add(fact) ? "Got it, I'll remember that." : 'What should I remember?' };
  }
  if (/^(what do you remember|what do you know about me|what have i told you|list (your )?memories)( about me)?$/.test(t)) {
    const items = memory.list();
    return { say: items.length ? 'Here is what I remember. ' + items.map((m) => m.text).join('. ') + '.' : "I don't have anything saved yet. Say remember, then the thing." };
  }
  if (/^(forget everything you (know|remember)|clear your memory|wipe your memory|delete all memories)$/.test(t)) {
    pendingConfirm = { action: () => memory.clear(), label: 'Memory cleared', until: Date.now() + 15000 };
    return { say: 'Forget everything I remember about you?', listenAgain: true };
  }
  if ((m = t.match(/^forget (that |about |the )?(.+)$/)) && !/^(it|everything|the chat|the conversation)$/.test(m[2])) {
    const gone = memory.remove(m[2]);
    return { say: gone ? `Forgot: ${gone}.` : "I don't have anything like that saved." };
  }
  const dm = parseDiscordMessage(raw);
  if (dm) return confirmDiscordMessage(dm.to, dm.message);
  if (DC_MUTE.test(t)) return { say: await discord.mute(settings) };
  if (DC_UNMUTE.test(t)) return { say: await discord.unmute(settings) };
  if (DC_DEAFEN.test(t)) return { say: await discord.deafen(settings) };
  if (DC_UNDEAFEN.test(t)) return { say: await discord.undeafen(settings) };
  if (DC_LEAVE.test(t)) return { say: await discord.leave(settings) };
  if (DC_STATUS.test(t)) return { say: await discord.status() };
  if (/^(mute|unmute)$/.test(t) && (await discord.inCall())) return { say: await (t === 'mute' ? discord.mute(settings) : discord.unmute(settings)) };
  if ((LIKED.test(t) && (PLAY_VERB.test(t) || /^(my )?(liked|favou?rite|saved) (songs|music|tracks)( on spotify)?$/.test(t))) ||
      /^(i (wanna|want to|would like to)|let s|lets) (listen to|hear) (some )?(music|songs|tunes)$|^(play|put on) (some )?(music|tunes)$/.test(t)) {
    const said = await spotify.play('', 'liked');
    if (/\bshuffle|shuffled|random\b/.test(t)) await spotify.shuffle(true);
    return { say: said };
  }
  if (/\b(it s|its|that s|thats|this is) (way |much |a bit |too )?(too )?loud\b/.test(t)) { await pressKey(KEY.volDown, 8); return { say: '' }; }
  if (/\b(it s|its|that s|thats) (way |much |a bit |too )?(too )?quiet\b|\bi can t hear\b/.test(t)) { await pressKey(KEY.volUp, 8); return { say: '' }; }
  if (/ on spotify$|^spotify play /.test(t)) return { musicQuery: raw };
  if (/^(what s|what is|whats) (this|playing|this song|the song|that song)( called)?$|^what song is (this|playing)$|^who (sings|is singing) this$/.test(t)) {
    return { say: await spotify.nowPlaying() };
  }
  if (/^(i (love|like) this( song)?|like this( song)?|save this( song)?|add (this|the) song to my (liked|favou?rite)s?( songs)?)$/.test(t)) {
    return { say: await spotify.likeCurrent() };
  }
  if ((m = t.match(/^(?:turn )?shuffle (on|off)$|^(?:turn )?(on|off) shuffle$/))) return { say: await spotify.shuffle((m[1] || m[2]) === 'on') };
  if ((m = t.match(/^(?:open|launch|start|run|load up|fire up|boot up|show me) (?:up )?(?:the |my )?(.+?)(?: app| application| program| website| site)?$/)) &&
      !/^(a )?(timer|reminder|countdown)\b/.test(m[1])) {
    // exact names open instantly; anything else ("the game with the blocks", "my mod folder") goes to the AI
    const exact = await openExact(m[1], settings, / (app|application|program)$/.test(t));
    return exact ? { say: exact } : { openQuery: raw, name: m[1] };
  }
  if ((m = t.match(/^(?:close|quit|exit|kill|shut down) (?:the |my )?(.+?)(?: app| application| program| window)?$/)) && !/^(the )?(computer|pc|laptop)$/.test(m[1])) {
    return { say: await closeThing(m[1]) };
  }
  if ((m = t.match(/^(?:play|search|find|look up) (.+) on youtube$/)) || (m = t.match(/^(?:youtube|search youtube for) (.+)$/))) {
    shell.openExternal('https://www.youtube.com/results?search_query=' + encodeURIComponent(m[1]));
    return { say: `Searching YouTube for ${m[1]}.` };
  }
  if ((m = t.match(/^(?:search|google|look up|search the web|search google)(?: for)? (.+)$/))) {
    shell.openExternal('https://www.google.com/search?q=' + encodeURIComponent(m[1]));
    return { say: `Here's what I found for ${m[1]}.` };
  }
  if ((m = t.match(/(?:set )?(?:the )?volume (?:to )?(\w+(?: \w+)?)(?: percent)?$/)) && !isNaN(toNumber(m[1]))) {
    const v = Math.max(0, Math.min(100, toNumber(m[1])));
    await pressKey(KEY.volDown, 50); await pressKey(KEY.volUp, Math.round(v / 2));
    return { say: `Volume set to ${v} percent.` };
  }
  if (/\b(volume up|turn (it|the volume|the music) up|louder)\b/.test(t)) { await pressKey(KEY.volUp, 5); return { say: '' }; }
  if (/\b(volume down|turn (it|the volume|the music) down|quieter|lower the volume)\b/.test(t)) { await pressKey(KEY.volDown, 5); return { say: '' }; }
  if (/^(mute|unmute)( the)?( volume| sound| audio)?$/.test(t)) { await pressKey(KEY.mute); return { say: '' }; }
  if (MEDIA_NEXT.test(t)) { await pressKey(KEY.next); return { say: '' }; }
  if (MEDIA_PREV.test(t)) { await pressKey(KEY.prev); return { say: '' }; }
  if (/^(pause|resume|play)( the)?( music| song| video| media)?$|^stop( the)? (music|song|video|media)$/.test(t)) { await pressKey(KEY.playPause); return { say: '' }; }
  // music requests go to the AI so it can turn descriptions, lyrics and moods into a real search
  if (/^(play|put on|queue up|blast) .|^(i (wanna|want to|would like to)|let me|let s|lets) (hear|listen to) .|^listen to ./.test(t)) {
    return { musicQuery: raw };
  }
  if (/\bwhat(?:s| is)? (?:the )?time\b|^time$|what time is it/.test(t)) {
    return { say: `It's ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}.` };
  }
  if (/\bwhat(?:s| is)? (?:the |today s )?(date|day)\b|what day is it/.test(t)) {
    return { say: `Today is ${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}.` };
  }
  if ((m = t.match(/(?:set (?:a )?timer|timer|remind me) (?:for |in )?(\w+(?: \w+)?(?: and a half)?) (second|minute|hour)s?(?: (?:to|that|about) (.+))?$/)) ||
      (m = t.match(/(?:set (?:a )?)?(\w+(?: \w+)?) (second|minute|hour)s? timer()$/))) {
    let n = toNumber(m[1].replace(' and a half', '')) + (m[1].includes('and a half') ? 0.5 : 0);
    if (isNaN(n) || n <= 0) return null;
    return { say: startTimer(n * { second: 1, minute: 60, hour: 3600 }[m[2]], m[3], settings, ctx) };
  }
  if (/^(cancel|stop|clear) (all )?(the )?(timers?|reminders?)$/.test(t)) {
    timers.splice(0).forEach(clearTimeout);
    return { say: 'All timers cancelled.' };
  }
  if (/^lock( the| my)?( computer| pc| screen| laptop)?$/.test(t)) {
    exec('rundll32.exe user32.dll,LockWorkStation'); return { say: 'Locking.' };
  }
  if (/^(take a )?screenshot$|^(take|grab|capture) a screen ?shot$|^snip$/.test(t)) {
    shell.openExternal('ms-screenclip:'); return { say: '' };
  }
  if (/^(shut ?down|turn off|power off)( the| my)?( computer| pc| laptop)?$/.test(t)) {
    pendingConfirm = { action: () => exec('shutdown /s /t 5'), label: 'Shutting down in 5 seconds', until: Date.now() + 15000 };
    return { say: 'Are you sure you want me to shut down the computer?', listenAgain: true };
  }
  if (/^(restart|reboot)( the| my)?( computer| pc| laptop)?$/.test(t)) {
    pendingConfirm = { action: () => exec('shutdown /r /t 5'), label: 'Restarting in 5 seconds', until: Date.now() + 15000 };
    return { say: 'Are you sure you want me to restart the computer?', listenAgain: true };
  }
  if (/^(go to )?sleep|^put (the )?(computer|pc) to sleep$/.test(t)) {
    pendingConfirm = { action: () => exec('rundll32.exe powrprof.dll,SetSuspendState 0,1,0'), label: 'Going to sleep', until: Date.now() + 15000 };
    return { say: 'Put the computer to sleep?', listenAgain: true };
  }
  if (/\b(system status|how(?:s| is) (?:my |the )?(?:pc|computer|system)( doing)?|(cpu|ram|memory) usage)\b|\bhow much (ram|memory|cpu)\b/.test(t)) {
    return { say: await systemStatus() };
  }
  if (/\bbattery\b/.test(t)) {
    const b = await ps('(Get-CimInstance Win32_Battery).EstimatedChargeRemaining');
    return { say: b.trim() ? `Battery is at ${b.trim()} percent.` : "This PC doesn't seem to have a battery." };
  }
  if (/^(clear|reset|forget)( the)?( chat| conversation| history| everything)?$/.test(t)) {
    ctx.clearHistory(); return { say: 'Conversation cleared.' };
  }
  if (/^(hide|go away|minimi[sz]e( yourself)?)$/.test(t)) { ctx.hide(); return { say: '' }; }
  if (/^(stop|shut up|be quiet|never mind|nevermind|cancel)$/.test(t)) return { say: '' };

  return null; // let the AI handle it
}

// installed app names, so the AI can map "the game with the blocks" to a real app
const appNames = () => apps.map((a) => a.Name).filter((n) => n.length < 40 && !/setup|update|install|repair|license|manual|documentation|website|support/i.test(n));

module.exports = { handle, indexApps, actions, LIKED, openThing, appNames };
