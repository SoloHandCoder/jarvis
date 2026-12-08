const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36';

const WEATHER = {
  0: 'clear skies', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'foggy', 48: 'foggy',
  51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain',
  66: 'freezing rain', 67: 'freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains',
  80: 'rain showers', 81: 'rain showers', 82: 'heavy rain showers', 85: 'snow showers', 86: 'heavy snow showers',
  95: 'thunderstorms', 96: 'thunderstorms with hail', 99: 'thunderstorms with hail',
};

async function getJson(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function weather(place, when, settings) {
  const city = (place || settings.homeCity || '').trim();
  if (!city) return 'Which city? You can set your home city in settings so I always know.';
  const geo = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&name=${encodeURIComponent(city)}`);
  const loc = geo.results?.[0];
  if (!loc) return `I couldn't find a place called ${city}.`;
  const f = settings.tempUnit === 'fahrenheit' ? '&temperature_unit=fahrenheit' : '';
  const w = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}` +
    `&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2${f}`);
  const deg = settings.tempUnit === 'fahrenheit' ? 'degrees Fahrenheit' : 'degrees';
  if (when === 'tomorrow') {
    const d = w.daily;
    return `Tomorrow in ${loc.name}: ${WEATHER[d.weather_code[1]] || 'mixed weather'}, ${Math.round(d.temperature_2m_min[1])} to ${Math.round(d.temperature_2m_max[1])} ${deg}, ` +
      `${d.precipitation_probability_max[1]} percent chance of rain.`;
  }
  const c = w.current, d = w.daily;
  return `In ${loc.name} it's ${Math.round(c.temperature_2m)} ${deg} and ${WEATHER[c.weather_code] || 'mixed weather'}` +
    `${Math.abs(c.apparent_temperature - c.temperature_2m) >= 3 ? `, feels like ${Math.round(c.apparent_temperature)}` : ''}. ` +
    `Today ranges from ${Math.round(d.temperature_2m_min[0])} to ${Math.round(d.temperature_2m_max[0])}, with a ${d.precipitation_probability_max[0]} percent chance of rain.`;
}

const decode = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

async function brave(query, key) {
  const r = await fetch('https://api.search.brave.com/res/v1/web/search?count=6&q=' + encodeURIComponent(query), {
    headers: { Accept: 'application/json', 'X-Subscription-Token': key }, signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error('Brave Search ' + r.status);
  const j = await r.json();
  return (j.web?.results || []).slice(0, 6).map((x) => `${decode(x.title)}: ${decode(x.description || '')}`);
}

async function news(query) {
  const r = await fetch('https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q=' + encodeURIComponent(query), {
    headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000),
  });
  const xml = await r.text();
  const items = [];
  const re = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<pubDate>([\s\S]*?)<\/pubDate>/g;
  let m;
  while ((m = re.exec(xml)) && items.length < 6) items.push(`${decode(m[1].replace(/<!\[CDATA\[|\]\]>/g, ''))} (${new Date(m[2]).toDateString()})`);
  return items;
}

async function wikipedia(query) {
  const s = await getJson('https://en.wikipedia.org/w/api.php?action=query&list=search&srlimit=2&format=json&origin=*&srsearch=' + encodeURIComponent(query));
  const out = [];
  for (const hit of s.query?.search || []) {
    try {
      const p = await getJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(hit.title.replace(/ /g, '_')));
      if (p.extract) out.push(`Wikipedia, ${p.title}: ${p.extract.slice(0, 500)}`);
    } catch { /* skip */ }
  }
  return out;
}

async function search(query, settings = {}) {
  if (settings.braveKey) {
    try { const r = await brave(query, settings.braveKey); if (r.length) return r; } catch { /* fall back */ }
  }
  const [n, w] = await Promise.all([news(query).catch(() => []), wikipedia(query).catch(() => [])]);
  return [...n.map((x) => 'News: ' + x), ...w];
}

module.exports = { weather, search };
