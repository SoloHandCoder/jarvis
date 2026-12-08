const c = document.getElementById('c');
const g = c.getContext('2d');
let state = 'idle';
let level = 0;
const LABEL = { listening: 'LISTENING', transcribing: 'HEARD YOU', thinking: 'THINKING', speaking: '' };

window.orb.onState((s, lvl) => {
  state = s;
  if (typeof lvl === 'number') level = Math.max(level, lvl);
  document.getElementById('label').textContent = LABEL[s] || '';
});

function draw(now) {
  const t = now / 1000, W = c.width, C = W / 2;
  g.clearRect(0, 0, W, W);
  const busy = state === 'thinking' || state === 'transcribing';
  const col = busy ? [255, 184, 77] : [56, 224, 255];
  const rgba = (a) => `rgba(${col[0]},${col[1]},${col[2]},${a})`;
  if (state === 'speaking') level = Math.max(level * 0.9, 0.3 + 0.3 * Math.abs(Math.sin(t * 9) * Math.sin(t * 3.7)));
  else if (state === 'listening') level = Math.max(level * 0.92, 0.2 + 0.1 * Math.sin(t * 4));
  else level *= 0.9;

  const glow = g.createRadialGradient(C, C, 10, C, C, C);
  glow.addColorStop(0, rgba(0.35 + level * 0.3));
  glow.addColorStop(0.6, rgba(0.08));
  glow.addColorStop(1, rgba(0));
  g.fillStyle = glow;
  g.beginPath(); g.arc(C, C, C, 0, Math.PI * 2); g.fill();

  g.lineCap = 'round';
  for (let i = 0; i < 2; i++) {
    const r = 82 - i * 16, start = t * (busy ? 3 : 0.8) * (i ? -1 : 1);
    g.strokeStyle = rgba(0.6 + level * 0.3);
    g.lineWidth = 4 - i;
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      g.arc(C, C, r, start + (k * Math.PI * 2) / 3, start + (k * Math.PI * 2) / 3 + 1.2);
      g.stroke();
    }
  }
  g.beginPath();
  for (let i = 0; i <= 90; i++) {
    const a = (i / 90) * Math.PI * 2;
    const r = 44 + level * 12 + Math.sin(a * 6 + t * 6) * 5 * level;
    i ? g.lineTo(C + Math.cos(a) * r, C + Math.sin(a) * r) : g.moveTo(C + Math.cos(a) * r, C + Math.sin(a) * r);
  }
  g.closePath();
  g.strokeStyle = rgba(0.95);
  g.lineWidth = 3;
  g.shadowColor = rgba(1); g.shadowBlur = 16;
  g.stroke();
  g.shadowBlur = 0;
  const core = g.createRadialGradient(C, C, 0, C, C, 40);
  core.addColorStop(0, 'rgba(235,252,255,.95)');
  core.addColorStop(0.5, rgba(0.6));
  core.addColorStop(1, rgba(0));
  g.fillStyle = core;
  g.beginPath(); g.arc(C, C, 30 + level * 10, 0, Math.PI * 2); g.fill();
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
