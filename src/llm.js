const Anthropic = require('@anthropic-ai/sdk').default;
const tools = require('./tools');
const memory = require('./memory');

let controller = null;

function abort() {
  controller?.abort();
  controller = null;
}

async function* readLines(body) {
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of body) {
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) yield line;
    }
  }
  if (buf.trim()) yield buf.trim();
}

async function ollama(cfg, system, messages, onToken, signal) {
  const res = await fetch(`${cfg.url.replace(/\/$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: cfg.model,
      stream: true,
      keep_alive: '30m',
      messages: [{ role: 'system', content: system }, ...messages],
    }),
    signal,
  });
  if (!res.ok) throw new Error(`Ollama error ${res.status}: ${await res.text()}`);
  let full = '';
  for await (const line of readLines(res.body)) {
    const j = JSON.parse(line);
    if (j.error) throw new Error(j.error);
    const t = j.message?.content || '';
    if (t) { full += t; onToken(t); }
    if (j.done) break;
  }
  return full;
}

async function openaiCompatible(cfg, system, messages, onToken, signal, useTools) {
  const res = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: cfg.model,
      stream: true,
      messages: [{ role: 'system', content: system }, ...messages],
      ...(useTools ? { tools: tools.forOpenAI() } : {}),
    }),
    signal,
  });
  if (!res.ok) throw new Error(`Provider error ${res.status}: ${await res.text()}`);
  let full = '';
  const calls = []; // tool calls stream in pieces, keyed by index
  for await (const line of readLines(res.body)) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (data === '[DONE]') break;
    const delta = JSON.parse(data).choices?.[0]?.delta || {};
    if (delta.content) { full += delta.content; onToken(delta.content); }
    for (const tc of delta.tool_calls || []) {
      const c = (calls[tc.index ?? 0] ||= { name: '', args: '' });
      if (tc.function?.name) c.name += tc.function.name;
      if (tc.function?.arguments) c.args += tc.function.arguments;
    }
  }
  const toolCalls = [];
  for (const c of calls.filter(Boolean)) {
    try { toolCalls.push({ name: c.name, args: c.args ? JSON.parse(c.args) : {} }); } catch { /* malformed, skip */ }
  }
  return { text: full, toolCalls };
}

async function anthropic(cfg, system, messages, onToken, signal, useTools) {
  const client = new Anthropic(cfg.apiKey ? { apiKey: cfg.apiKey } : {});
  const params = {
    model: cfg.model,
    max_tokens: 4000,
    system,
    messages,
    output_config: { effort: 'low' }, // quick, chatty voice replies
    ...(useTools ? { tools: tools.forAnthropic() } : {}),
  };
  if (/^claude-(opus-5|fable-5|sonnet-5-5)/.test(cfg.model)) {
    params.betas = ['server-side-fallback-2026-07-01'];
    params.fallbacks = 'default';
  }
  const stream = client.beta.messages.stream(params, { signal });
  let full = '';
  for await (const event of stream) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      full += event.delta.text;
      onToken(event.delta.text);
    }
  }
  const final = await stream.finalMessage();
  if (final.stop_reason === 'refusal' && !full) {
    const msg = "Sorry, I can't help with that one.";
    onToken(msg);
    return { text: msg, toolCalls: [] };
  }
  if (final.stop_reason === 'max_tokens') return { text: full, toolCalls: [] }; // never run a cut-off tool call
  const toolCalls = final.content.filter((b) => b.type === 'tool_use').map((b) => ({ name: b.name, args: b.input }));
  return { text: full, toolCalls };
}

function systemPrompt(settings) {
  return settings.systemPrompt
    .replaceAll('{name}', settings.assistantName)
    .replaceAll('{user}', settings.userName || 'the user') +
    ` Current date and time: ${new Date().toLocaleString('en-US')}.` + memory.forPrompt() +
    (settings.gaming ? ' The user is in the middle of a game: answer in ONE short sentence.' : '');
}

async function route(settings, messages) {
  if (settings.provider !== 'ollama' || !settings.smartActions) return null;
  const cfg = settings.providers.ollama;
  const model = settings.actionModel || cfg.model;
  const last = messages.slice(-3); // a little context ("turn it up a bit more")
  try {
    const res = await fetch(`${cfg.url.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        keep_alive: '30m',
        options: { temperature: 0 },
        tools: tools.forOpenAI(),
        messages: [
          { role: 'system', content: 'You control a Windows PC. If the user\'s last message asks you to DO something on the PC (open, close, play music, volume, search, timer, game mode, lock...), call the matching tool. If they are chatting, asking a question, asking for information, a joke, a story or advice, do NOT call any tool: you will answer those yourself. Only use web_search when they explicitly say search, google or look up.' },
          ...last,
        ],
      }),
      signal: AbortSignal.timeout(8000),
    });
    const j = await res.json();
    const said = String(messages[messages.length - 1]?.content || '').toLowerCase();
    return (j.message?.tool_calls || []).map((c) => ({
      name: c.function?.name,
      args: typeof c.function?.arguments === 'string' ? JSON.parse(c.function.arguments) : c.function?.arguments || {},
    })).filter((c) => c.name !== 'web_search' || /\b(search|google|look (it )?up|find)\b/.test(said));
  } catch {
    return [];
  }
}

async function chat(settings, messages, onToken) {
  abort();
  controller = new AbortController();
  const signal = controller.signal;
  const system = systemPrompt(settings);
  const p = settings.provider;
  const cfg = settings.providers[p];
  if (!cfg) throw new Error(`Unknown provider "${p}"`);
  const useTools = !!settings.smartActions;
  if (p === 'ollama') return { text: await ollama(cfg, system, messages, onToken, signal), toolCalls: [] };
  if (p === 'anthropic') return anthropic(cfg, system, messages, onToken, signal, useTools);
  if (!cfg.apiKey && p !== 'custom') throw new Error(`No API key set for ${p}. Add one in Settings.`);
  return openaiCompatible(cfg, system, messages, onToken, signal, useTools);
}

async function warmup(settings) {
  if (settings.provider !== 'ollama') return;
  const cfg = settings.providers.ollama;
  try {
    await fetch(`${cfg.url.replace(/\/$/, '')}/api/generate`, {
      method: 'POST',
      body: JSON.stringify({ model: cfg.model, keep_alive: '30m' }),
    });
  } catch { /* Ollama not running yet */ }
}

async function listOllamaModels(url) {
  try {
    const r = await fetch(`${url.replace(/\/$/, '')}/api/tags`);
    const j = await r.json();
    return (j.models || []).map((m) => m.name);
  } catch {
    return [];
  }
}

module.exports = { chat, route, abort, warmup, listOllamaModels };
