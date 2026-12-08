const { desktopCapturer, screen } = require('electron');

async function capture() {
  const { width, height } = screen.getPrimaryDisplay().size;
  const scale = Math.min(1, 1280 / width);
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(width * scale), height: Math.round(height * scale) } });
  const primary = sources.find((s) => s.display_id === String(screen.getPrimaryDisplay().id)) || sources[0];
  if (!primary || primary.thumbnail.isEmpty()) throw new Error('Screen capture failed');
  return primary.thumbnail.toPNG().toString('base64');
}

async function ask(question, settings) {
  const image = await capture();
  const url = settings.providers.ollama.url.replace(/\/$/, '');
  const res = await fetch(`${url}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: settings.visionModel,
      stream: false,
      keep_alive: '2m', // free the graphics memory again soon, for games
      messages: [
        { role: 'system', content: 'You look at a screenshot of the user\'s Windows PC and answer their question. Your answer is spoken aloud: 1-3 short sentences, no markdown, no lists. If text or an error is visible, read the important part and explain it simply.' },
        { role: 'user', content: question || 'What is on my screen?', images: [image] },
      ],
    }),
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok) {
    const t = await res.text();
    if (/not found/i.test(t)) return `I need the vision model ${settings.visionModel}. Install it with: ollama pull ${settings.visionModel}.`;
    throw new Error(t.slice(0, 200));
  }
  const j = await res.json();
  return (j.message?.content || '').trim() || "I couldn't make out what's on the screen.";
}

module.exports = { ask };
