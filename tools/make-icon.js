const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const DRAW = `
function draw(size, tray) {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  const C = 512;
  if (!tray) {
    const r = 230;
    g.beginPath();
    g.moveTo(r, 0); g.arcTo(1024, 0, 1024, 1024, r); g.arcTo(1024, 1024, 0, 1024, r); g.arcTo(0, 1024, 0, 0, r); g.arcTo(0, 0, 1024, 0, r);
    g.closePath();
    const bg = g.createLinearGradient(0, 0, 1024, 1024);
    bg.addColorStop(0, '#0d1b2e'); bg.addColorStop(1, '#03070d');
    g.fillStyle = bg; g.fill();
    g.save(); g.clip();
    const halo = g.createRadialGradient(C, C, 60, C, C, 560);
    halo.addColorStop(0, 'rgba(56,224,255,0.45)'); halo.addColorStop(0.55, 'rgba(56,224,255,0.08)'); halo.addColorStop(1, 'rgba(56,224,255,0)');
    g.fillStyle = halo; g.fillRect(0, 0, 1024, 1024);
    g.restore();
    g.strokeStyle = 'rgba(120,220,255,0.18)'; g.lineWidth = 6; g.stroke();
  }
  const s = tray ? 1.25 : 1;
  g.save(); g.translate(C, C); g.scale(s, s); g.translate(-C, -C);
  if (size >= 48 && !tray) {
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2, long = i % 4 === 0;
      g.strokeStyle = long ? 'rgba(130,235,255,0.75)' : 'rgba(130,235,255,0.3)';
      g.lineWidth = long ? 12 : 8;
      g.beginPath(); g.moveTo(C + Math.cos(a) * 372, C + Math.sin(a) * 372); g.lineTo(C + Math.cos(a) * (long ? 410 : 396), C + Math.sin(a) * (long ? 410 : 396)); g.stroke();
    }
  }
  g.lineCap = 'round';
  g.shadowColor = 'rgba(56,224,255,1)'; g.shadowBlur = size >= 48 ? 40 : 0;
  g.strokeStyle = '#38e0ff'; g.lineWidth = size >= 48 ? 34 : 60;
  for (let k = 0; k < 3; k++) {
    const st = -Math.PI / 2 + 0.35 + (k * Math.PI * 2) / 3;
    g.beginPath(); g.arc(C, C, size >= 48 ? 300 : 330, st, st + 1.45); g.stroke();
  }
  g.lineWidth = size >= 48 ? 14 : 30; g.strokeStyle = 'rgba(160,240,255,0.9)';
  g.beginPath(); g.arc(C, C, size >= 48 ? 210 : 220, 0, Math.PI * 2); g.stroke();
  g.shadowBlur = 0;
  const core = g.createRadialGradient(C, C, 0, C, C, 170);
  core.addColorStop(0, '#ffffff'); core.addColorStop(0.35, '#bdf6ff'); core.addColorStop(0.7, 'rgba(56,224,255,0.65)'); core.addColorStop(1, 'rgba(56,224,255,0)');
  g.fillStyle = core; g.beginPath(); g.arc(C, C, 170, 0, Math.PI * 2); g.fill();
  g.restore();
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const o = out.getContext('2d');
  o.imageSmoothingQuality = 'high';
  let src = c, w = 1024;
  while (w / 2 >= size) {
    const t = document.createElement('canvas'); t.width = t.height = w / 2;
    const tg = t.getContext('2d'); tg.imageSmoothingQuality = 'high'; tg.drawImage(src, 0, 0, w / 2, w / 2);
    src = t; w /= 2;
  }
  o.drawImage(src, 0, 0, size, size);
  return out.toDataURL('image/png');
}
`;

function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach(({ size, data }, i) => {
    const e = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, e); dir.writeUInt8(size >= 256 ? 0 : size, e + 1);
    dir.writeUInt8(0, e + 2); dir.writeUInt8(0, e + 3);
    dir.writeUInt16LE(1, e + 4); dir.writeUInt16LE(32, e + 6);
    dir.writeUInt32LE(data.length, e + 8); dir.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...pngs.map((p) => p.data)]);
}

app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await w.loadURL('data:text/html,<body></body>');
  await w.webContents.executeJavaScript(DRAW + ';1');
  const out = path.join(__dirname, '..', 'assets');
  const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
  const pngs = [];
  for (const size of sizes) {
    const url = await w.webContents.executeJavaScript(`draw(${size}, false)`);
    const data = Buffer.from(url.split(',')[1], 'base64');
    pngs.push({ size, data });
    if ([32, 256, 512].includes(size)) fs.writeFileSync(path.join(out, `icon${size}.png`), data);
  }
  fs.writeFileSync(path.join(out, 'icon.ico'), ico(pngs.filter((p) => p.size <= 256)));
  for (const size of [16, 32]) {
    const url = await w.webContents.executeJavaScript(`draw(${size}, true)`);
    fs.writeFileSync(path.join(out, `tray${size}.png`), Buffer.from(url.split(',')[1], 'base64'));
  }
  console.log('icons written');
  app.exit(0);
});
