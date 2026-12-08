const http = require('http');
const crypto = require('crypto');
const { shell } = require('electron');
const { execFile } = require('child_process');
const local = require('./spotify-local');

const PORT = 8971;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing user-library-read user-library-modify playlist-read-private';

let store = { get: () => ({}), save: () => {} }; // injected: reads/writes settings.spotify
function init(s) { store = s; }

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const connected = () => !!store.get().refreshToken && !!store.get().clientId;

let server = null;
function connect(clientId) {
  return new Promise((resolve, reject) => {
    if (!clientId) return reject(new Error('Enter your Spotify Client ID first.'));
    server?.close();
    const verifier = b64url(crypto.randomBytes(48));
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const state = b64url(crypto.randomBytes(12));
    const timer = setTimeout(() => { server?.close(); reject(new Error('Spotify login timed out.')); }, 180000);
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, REDIRECT);
      if (url.pathname !== '/callback') { res.writeHead(404).end(); return; }
      const ok = url.searchParams.get('state') === state && url.searchParams.get('code');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<body style="font-family:Segoe UI;background:#05080f;color:#d8e6f3;display:grid;place-items:center;height:90vh">
        <h2>${ok ? 'Spotify connected. You can close this tab.' : 'Spotify login failed.'}</h2></body>`);
      clearTimeout(timer);
      server.close();
      if (!ok) return reject(new Error(url.searchParams.get('error') || 'Login failed'));
      try {
        const tok = await tokenRequest({ grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier });
        store.save({ clientId, refreshToken: tok.refresh_token, accessToken: tok.access_token, expiresAt: Date.now() + tok.expires_in * 1000 });
        resolve();
      } catch (e) { reject(e); }
    });
    server.on('error', reject);
    server.listen(PORT, '127.0.0.1', () => {
      const q = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPES, code_challenge_method: 'S256', code_challenge: challenge, state });
      shell.openExternal('https://accounts.spotify.com/authorize?' + q);
    });
  });
}

function disconnect() { store.save({ clientId: store.get().clientId, refreshToken: '', accessToken: '', expiresAt: 0 }); }

async function tokenRequest(params) {
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description || j.error || 'Spotify token error');
  return j;
}

async function accessToken() {
  const s = store.get();
  if (s.accessToken && Date.now() < s.expiresAt - 60000) return s.accessToken;
  const tok = await tokenRequest({ grant_type: 'refresh_token', refresh_token: s.refreshToken, client_id: s.clientId });
  store.save({ ...s, accessToken: tok.access_token, refreshToken: tok.refresh_token || s.refreshToken, expiresAt: Date.now() + tok.expires_in * 1000 });
  return tok.access_token;
}

async function api(method, path, body) {
  const r = await fetch('https://api.spotify.com/v1' + path, {
    method,
    headers: { Authorization: 'Bearer ' + (await accessToken()), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 204) return null;
  const text = await r.text();
  let j = null;
  try { j = text ? JSON.parse(text) : null; } catch { /* Spotify sometimes answers errors in plain text */ }
  if (!r.ok) {
    const msg = j?.error?.message || text.trim().slice(0, 200) || `Spotify error ${r.status}`;
    const e = new Error(msg); e.status = r.status; e.reason = j?.error?.reason;
    if (/premium/i.test(msg)) e.reason = 'PREMIUM_REQUIRED';
    throw e;
  }
  return j;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function deviceId() {
  for (let i = 0; i < 12; i++) {
    const { devices = [] } = (await api('GET', '/me/player/devices')) || {};
    const d = devices.find((x) => x.is_active) || devices.find((x) => x.type === 'Computer') || devices[0];
    if (d) return d.id;
    if (i === 0) shell.openExternal('spotify:'); // start the desktop app, then wait for it to register
    await wait(1000);
  }
  throw new Error('No Spotify device found. Open Spotify and try again.');
}

function windowTitle() {
  return new Promise((resolve) => execFile('powershell.exe', ['-NoProfile', '-Command',
    "(Get-Process Spotify -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle } | Select-Object -First 1).MainWindowTitle"],
  { windowsHide: true }, (_e, out) => resolve((out || '').trim())));
}

let apiBlocked = false; // Spotify refused the Web API (Free account): stop trying it
const useApi = () => connected() && !apiBlocked;
const blockedError = (e) => e.reason === 'PREMIUM_REQUIRED' || e.status === 403;

async function playViaApi(query, kind) {
  const dev = await deviceId();
  if (kind === 'liked') {
    const { items = [] } = await api('GET', '/me/tracks?limit=50');
    if (!items.length) return "You don't have any liked songs yet.";
    await api('PUT', '/me/player/shuffle?state=true&device_id=' + dev).catch(() => {});
    await api('PUT', '/me/player/play?device_id=' + dev, { uris: items.map((i) => i.track.uri) });
    return 'Playing your liked songs.';
  }
  const type = ['track', 'artist', 'playlist', 'album'].includes(kind) ? kind : 'track';
  const res = await api('GET', `/search?type=${type}&limit=1&q=${encodeURIComponent(query)}`);
  const item = res?.[type + 's']?.items?.find(Boolean);
  if (!item) return `I couldn't find ${query} on Spotify.`;
  if (type === 'track') await api('PUT', '/me/player/play?device_id=' + dev, { uris: [item.uri] });
  else await api('PUT', '/me/player/play?device_id=' + dev, { context_uri: item.uri });
  const by = item.artists?.[0]?.name || item.owner?.display_name;
  return `Playing ${item.name}${by && type !== 'artist' ? ' by ' + by : ''}.`;
}

async function play(query, kind = 'track') {
  if (useApi()) {
    try { return await playViaApi(query, kind); } catch (e) {
      if (!blockedError(e)) return 'Spotify said: ' + e.message;
      apiBlocked = true; // fall through to the desktop app, quietly
    }
  }
  if (local.available()) {
    try {
      if (kind === 'liked') {
        if (await local.playLiked()) return 'Playing your liked songs.';
      } else {
        const hit = await local.play(query, kind || 'track');
        if (hit) return `Playing ${hit.name}${hit.by ? ' by ' + hit.by : ''}.`;
        return `I couldn't find ${query} on Spotify.`;
      }
    } catch (e) { console.error('spotify local', e); }
  }
  if (kind === 'liked') { shell.openExternal('spotify:collection:tracks'); return 'I opened your liked songs in Spotify.'; }
  shell.openExternal('spotify:search:' + encodeURIComponent(query || ''));
  return `I opened Spotify's search for ${query}.`;
}

async function nowPlaying() {
  if (useApi()) {
    try {
      const j = await api('GET', '/me/player/currently-playing');
      if (j?.item) return `${j.is_playing ? 'This is' : 'Paused on'} ${j.item.name} by ${j.item.artists.map((a) => a.name).join(', ')}.`;
      return 'Nothing is playing on Spotify right now.';
    } catch (e) { if (blockedError(e)) apiBlocked = true; }
  }
  const t = await windowTitle();
  if (!t) return "Spotify isn't open.";
  if (/^spotify( premium| free)?$/i.test(t)) return 'Spotify is paused.';
  const [artist, ...song] = t.split(' - ');
  return song.length ? `This is ${song.join(' - ')} by ${artist}.` : `Now playing: ${t}.`;
}

async function likeCurrent() {
  if (useApi()) {
    try {
      const j = await api('GET', '/me/player/currently-playing');
      if (!j?.item) return 'Nothing is playing right now.';
      await api('PUT', '/me/tracks?ids=' + j.item.id);
      return `Added ${j.item.name} to your liked songs.`;
    } catch (e) { if (!blockedError(e)) return 'Spotify said: ' + e.message; apiBlocked = true; }
  }
  const r = await local.likeCurrent().catch(() => null);
  if (r === 'added') return 'Added to your liked songs.';
  if (r === 'already') return "That one's already in your liked songs.";
  return "I can't like songs right now. Ask me to play something first.";
}

async function shuffle(on) {
  if (useApi()) {
    try { await api('PUT', `/me/player/shuffle?state=${!!on}`); return `Shuffle ${on ? 'on' : 'off'}.`; }
    catch (e) { if (!blockedError(e)) return 'Spotify said: ' + e.message; apiBlocked = true; }
  }
  const r = await local.shuffle(on).catch(() => null);
  return r ? `Shuffle ${on ? 'on' : 'off'}.` : "I can't reach Spotify's shuffle right now. Ask me to play something first.";
}

const usable = () => connected() || local.available();

module.exports = { init, connect, disconnect, connected, usable, play, nowPlaying, likeCurrent, shuffle, REDIRECT };
