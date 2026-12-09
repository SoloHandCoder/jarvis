const obj = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const str = (description) => ({ type: 'string', description });

const TOOLS = [
  ['open_app', 'Open an app, game, website or folder on the PC (e.g. spotify, discord, minecraft, youtube, downloads).', obj({ name: str('What to open') }, ['name'])],
  ['open_file', 'Open one of the user\'s own files or folders (documents, downloads, pictures, projects).',
    obj({
      query: str('Words from the file or folder name, e.g. "resume", "minecraft mod", "screenshots"'),
      location: { type: 'string', enum: ['anywhere', 'desktop', 'documents', 'downloads', 'pictures', 'videos', 'music'] },
      type: { type: 'string', enum: ['any', 'file', 'folder'] },
      latest: { type: 'boolean', description: 'true for "the last/newest/most recent" item in the location' },
    })],
  ['close_app', 'Close a running app.', obj({ name: str('App to close') }, ['name'])],
  ['set_volume', 'Change the system volume. Use level for an exact percentage; change=down when it is too loud, change=up when too quiet, change=mute.',
    obj({ level: { type: 'number', description: '0-100' }, change: { type: 'string', enum: ['up', 'down', 'mute'] } })],
  ['media_control', 'Pause/resume, skip or go back in whatever music or video is playing.', obj({ action: { type: 'string', enum: ['play_pause', 'next', 'previous'] } }, ['action'])],
  ['web_search', 'Search Google in the browser.', obj({ query: str('Search terms') }, ['query'])],
  ['youtube', 'Search YouTube in the browser.', obj({ query: str('Search terms') }, ['query'])],
  ['set_timer', 'Start a timer or reminder. Give the duration in minutes and/or seconds exactly as the user said it.',
    obj({ minutes: { type: 'number' }, seconds: { type: 'number' }, label: str('What to remind about (optional)') })],
  ['system_status', 'Report CPU and memory usage, only when the user asks how the PC is doing.', obj({})],
  ['lock_pc', 'Lock the computer.', obj({})],
  ['take_screenshot', 'Start a screen capture.', obj({})],
  ['game_mode', 'Game mode: on=true before gaming or to boost performance (closes background apps), on=false when done gaming.', obj({ on: { type: 'boolean' } }, ['on'])],
  ['spotify_play', 'Start playing music on Spotify: an artist, song, playlist or album. Use kind=liked for vague requests like "play some music". Never use this to ask what is playing.',
    obj({ query: str('Song, artist, playlist or album name'), kind: { type: 'string', enum: ['track', 'artist', 'playlist', 'album', 'liked'] } }, ['query'])],
  ['spotify_now_playing', 'Tell the user which song is playing right now ("what song is this").', obj({})],
  ['discord', 'Control the user\'s Discord voice: mute or unmute their mic, deafen or undeafen, leave_call (disconnect/hang up), or status (am I muted, am I in a call).',
    obj({ action: { type: 'string', enum: ['mute', 'unmute', 'deafen', 'undeafen', 'leave_call', 'status'] } }, ['action'])],
  ['weather', 'Weather now or tomorrow. place is optional (defaults to the home city).', obj({ place: str('City, optional'), when: { type: 'string', enum: ['today', 'tomorrow'] } })],
  ['web_answer', 'Look up current or recent information online and answer it (news, sports results, prices, release dates, anything after your knowledge). Not for general knowledge, jokes or chat.', obj({ query: str('What to look up') }, ['query'])],
  ['look_at_screen', 'Look at the screen of the user to answer a question about what is on it ("what is on my screen", "explain this error").', obj({ question: str('The question about the screen') }, ['question'])],
  ['discord_message', 'Send a Discord message to a person or channel. The user is always asked to confirm first.', obj({ to: str('Name of the person or channel'), message: str('The exact message text') }, ['to', 'message'])],
  ['remember', 'Save a fact the user explicitly asks you to remember for later ("remember that...", "do not forget...").', obj({ fact: str('The fact, in the words of the user') }, ['fact'])],
  ['spotify_like_current', 'Save the song that is playing right now to liked songs ("I love this song").', obj({})],
];

const pick = (only) => (only ? TOOLS.filter((t) => only.includes(t[0])) : TOOLS);
const forOpenAI = (only) => pick(only).map(([name, description, parameters]) => ({ type: 'function', function: { name, description, parameters } }));
const forAnthropic = (only) => pick(only).map(([name, description, input_schema]) => ({ name, description, input_schema, eager_input_streaming: true }));

function validate(name, args, said = '') {
  const t = TOOLS.find((x) => x[0] === name);
  if (!t) return false;
  if (!args || typeof args !== 'object') return false;
  const s = String(said).toLowerCase();
  if (name === 'discord') {
    const back = /\b(back on|turn (it|them) on|unmute|again)\b/.test(s);
    if (/\bundeafen\b/.test(s)) args.action = 'undeafen';
    else if (/\bdeafen\b/.test(s)) args.action = 'deafen';
    else if (/\b(can ?n?o?'?t|cannot) hear (my friends|them|anyone|anything|people|the call)\b/.test(s)) args.action = back ? 'undeafen' : 'status';
    else if (/\b(mic|microphone|hear me)\b/.test(s) && /^(deafen|undeafen|mute|unmute)$/.test(args.action)) args.action = back && !/\bcan\b/.test(s) ? 'unmute' : 'mute';
  }
  // "play my liked songs" must never turn into a search for those words
  if (name === 'spotify_play' && /\b(liked|favou?rite|saved) (songs|music|tracks|playlist)\b|\bmy (favou?rites|likes|library|liked)\b|\bsongs i (like|love|liked|saved)\b/.test(s)) {
    args.kind = 'liked';
    args.query = args.query || 'liked';
  }
  if (name === 'media_control') {
    if (/\b(skip|next)\b/.test(s)) args.action = 'next';
    else if (/\b(back|previous|again|replay)\b/.test(s)) args.action = 'previous';
    else if (/\b(pause|resume|stop|continue|unpause)\b/.test(s)) args.action = 'play_pause';
    else if (!['play_pause', 'next', 'previous'].includes(args.action)) args.action = { skip: 'next', back: 'previous' }[args.action] || 'play_pause';
  }
  const schema = t[2];
  for (const r of schema.required) if (args[r] === undefined || args[r] === '') return false;
  for (const [k, v] of Object.entries(args)) {
    const p = schema.properties[k];
    if (!p) continue;
    if (p.type === 'number' && typeof v !== 'number') args[k] = parseFloat(v);
    if (p.type === 'boolean' && typeof v !== 'boolean') args[k] = String(v) === 'true';
    if (p.enum && !p.enum.includes(args[k])) delete args[k];
  }
  return true;
}

module.exports = { forOpenAI, forAnthropic, validate };
