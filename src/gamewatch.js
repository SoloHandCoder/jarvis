const { execFile } = require('child_process');

const DEFAULT_GAMES = [
  'FortniteClient-Win64-Shipping', 'RocketLeague', 'VALORANT-Win64-Shipping', 'cs2', 'r5apex', 'RobloxPlayerBeta',
  'GTA5', 'GTA5_Enhanced', 'Overwatch', 'League of Legends', 'EscapeFromTarkov', 'eldenring', 'destiny2',
  'Minecraft.Windows', 'FC25', 'FC26', 'cod', 'MarvelRivals-Win64-Shipping', 'TslGame', 'RainbowSix', 'Deadlock',
];

let timer = null;
let current = null; // name of the running game, or null

function running() {
  return new Promise((resolve) => execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, maxBuffer: 1 << 24 }, (_e, out) => {
    resolve(new Set((out || '').split(/\r?\n/).map((l) => l.split('","')[0].replace(/^"/, '').replace(/\.exe$/i, '').toLowerCase()).filter(Boolean)));
  }));
}

function start(getSettings, onChange) {
  stop();
  const tick = async () => {
    const s = getSettings();
    const list = (s.gameExes?.length ? s.gameExes : DEFAULT_GAMES).map((g) => g.replace(/\.exe$/i, '').toLowerCase());
    const procs = await running();
    const found = list.find((g) => procs.has(g)) || null;
    if (found !== current) {
      const prev = current;
      current = found;
      onChange(found, prev);
    }
  };
  tick();
  timer = setInterval(tick, 10000);
}

function stop() { if (timer) clearInterval(timer); timer = null; }
const isGaming = () => !!current;

module.exports = { start, stop, isGaming, DEFAULT_GAMES };
