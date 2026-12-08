const { execFile, spawn } = require('child_process');

const run = (cmd, args) =>
  new Promise((resolve) => execFile(cmd, args, { windowsHide: true }, (_e, out) => resolve(out || '')));
const ps = (script) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);

let active = null; // { prevScheme, closed: [{ name, path }] }

function findScheme(list, re) {
  const line = list.split(/\r?\n/).find((l) => re.test(l));
  return line?.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] || null;
}

async function enable(settings) {
  if (active) return 'Game mode is already on.';
  const current = (await run('powercfg', ['/getactivescheme'])).match(/[0-9a-f-]{36}/i)?.[0] || null;
  const list = await run('powercfg', ['/list']);
  const target = findScheme(list, /ultimate performance/i) || findScheme(list, /high performance/i);
  let plan = '';
  if (target && target !== current) {
    await run('powercfg', ['/setactive', target]);
    plan = 'switched to max performance power';
  }

  const names = (settings.gameModeApps || []).map((n) => n.replace(/\.exe$/i, '').trim()).filter(Boolean);
  let closed = [];
  if (names.length) {
    const quoted = names.map((n) => `'${n.replace(/'/g, "''")}'`).join(',');
    const out = await ps(`Get-Process -Name ${quoted} -ErrorAction SilentlyContinue | Select-Object Name,Path | Sort-Object Name -Unique | ConvertTo-Json -Compress`);
    try { closed = [].concat(JSON.parse(out || '[]')).filter((p) => p?.Name); } catch { closed = []; }
    for (const p of closed) await run('taskkill', ['/F', '/T', '/IM', `${p.Name}.exe`]);
  }

  active = { prevScheme: target && target !== current ? current : null, closed: closed.map((p) => ({ name: p.Name, path: p.Path })) };
  const parts = [plan, closed.length ? `closed ${closed.length} background app${closed.length === 1 ? '' : 's'}` : ''].filter(Boolean);
  return `Game mode on${parts.length ? ': ' + parts.join(' and ') : ''}. Good luck.`;
}

async function disable() {
  if (!active) return 'Game mode is already off.';
  const { prevScheme, closed } = active;
  active = null;
  if (prevScheme) await run('powercfg', ['/setactive', prevScheme]);
  let relaunched = 0;
  for (const p of closed) {
    if (!p.path) continue;
    try {
      if (/\\WindowsApps\\/i.test(p.path)) spawn('explorer.exe', [p.path], { detached: true, stdio: 'ignore' }).unref();
      else spawn(p.path, /onedrive/i.test(p.name) ? ['/background'] : [], { detached: true, stdio: 'ignore' }).unref();
      relaunched++;
    } catch { /* app moved or gone */ }
  }
  return `Back to normal${prevScheme ? ', power plan restored' : ''}${relaunched ? ` and ${relaunched} app${relaunched === 1 ? '' : 's'} reopened` : ''}.`;
}

const isOn = () => !!active;

module.exports = { enable, disable, isOn };
