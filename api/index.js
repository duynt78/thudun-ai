// THUDUN-AI — máy chủ (Vercel Function, Node.js runtime, Web Request/Response)
// Một tệp xử lý mọi đường /api/*: chat (proxy LLM), search, fetch, telegram, tg-setup, notify, models, health.
// Dựa trên ý tưởng của Hermes Agent (Nous Research, MIT). Không cần cài gói npm nào.

const VERSION = '1.0.1';
const env = (k, d = '') => (process.env[k] ?? d).toString().trim();
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}
const err = (message, status = 400, extra = {}) => json({ ok: false, error: { message, status, ...extra } }, status);

// ---------- cấu hình LLM phía máy chủ ----------
function serverLLM() {
  const base = env('LLM_BASE_URL').replace(/\/+$/, '');
  const key = env('LLM_API_KEY');
  const model = env('LLM_MODEL');
  let kind = env('LLM_PROVIDER').toLowerCase();
  if (!kind) kind = /anthropic\.com/.test(base) ? 'anthropic' : 'openai';
  return { configured: !!(base && key && model), base, key, model, kind };
}
function passwordOk(request, body) {
  const need = env('ACCESS_PASSWORD');
  if (!need) return true;
  const got = request.headers.get('x-access-password') || (body && body.password) || new URL(request.url).searchParams.get('password') || '';
  return got === need;
}

// ---------- chặn địa chỉ nội bộ (SSRF) ----------
function safeUrl(raw, { allowHttp = true } = {}) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { return null; }
  if (!['https:', ...(allowHttp ? ['http:'] : [])].includes(u.protocol)) return null;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return null;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(h)) return null;
  if (h === '::1' || h === '::' || /^f[cd][0-9a-f]{2}:/.test(h) || /^fe80:/.test(h) || h.startsWith('::ffff:')) return null;
  if (h === 'metadata.google.internal') return null;
  return u;
}

// ---------- chuyển đổi Anthropic <-> OpenAI ----------
function toAnthropic(body) {
  const system = [];
  const out = [];
  const push = (role, blocks) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else out.push({ role, content: blocks });
  };
  const userBlocks = (content) => {
    if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
    return (content || []).map((p) => {
      if (p.type === 'text') return { type: 'text', text: p.text };
      if (p.type === 'image_url') {
        const url = p.image_url?.url || '';
        const m = url.match(/^data:(image\/[a-z+]+);base64,(.*)$/);
        return m ? { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } }
                 : { type: 'image', source: { type: 'url', url } };
      }
      return { type: 'text', text: JSON.stringify(p) };
    });
  };
  for (const m of body.messages || []) {
    if (m.role === 'system') { system.push(typeof m.content === 'string' ? m.content : JSON.stringify(m.content)); continue; }
    if (m.role === 'user') { push('user', userBlocks(m.content)); continue; }
    if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) });
      for (const tc of m.tool_calls || []) {
        let input = {};
        try { input = JSON.parse(tc.function?.arguments || '{}'); } catch { input = { _raw: tc.function?.arguments }; }
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.function?.name, input });
      }
      if (blocks.length) push('assistant', blocks);
      continue;
    }
    if (m.role === 'tool') {
      push('user', [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }]);
    }
  }
  if (out.length && out[0].role !== 'user') out.unshift({ role: 'user', content: [{ type: 'text', text: '(bắt đầu)' }] });
  const req = {
    model: body.model,
    max_tokens: Math.min(Number(body.max_tokens) || 4096, 32000),
    messages: out,
  };
  if (system.length) req.system = system.join('\n\n');
  if (typeof body.temperature === 'number') req.temperature = Math.min(1, Math.max(0, body.temperature));
  if (Array.isArray(body.tools) && body.tools.length) {
    req.tools = body.tools.map((t) => ({ name: t.function.name, description: t.function.description || '', input_schema: t.function.parameters || { type: 'object', properties: {} } }));
  }
  return req;
}
function fromAnthropic(r) {
  let text = '';
  const tool_calls = [];
  for (const b of r.content || []) {
    if (b.type === 'text') text += b.text;
    else if (b.type === 'tool_use') tool_calls.push({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input || {}) } });
  }
  return {
    id: r.id, model: r.model, object: 'chat.completion',
    choices: [{ index: 0, finish_reason: r.stop_reason === 'tool_use' ? 'tool_calls' : 'stop', message: { role: 'assistant', content: text, ...(tool_calls.length ? { tool_calls } : {}) } }],
    usage: { prompt_tokens: r.usage?.input_tokens || 0, completion_tokens: r.usage?.output_tokens || 0 },
  };
}

// ---------- gọi LLM ----------
async function callLLM({ kind, base, key, model, body, stream, signal }) {
  if (kind === 'anthropic') {
    const req = toAnthropic({ ...body, model });
    const r = await fetch(`${base || 'https://api.anthropic.com'}/v1/messages`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(req),
    });
    const t = await r.text();
    if (!r.ok) return { ok: false, status: r.status, text: t };
    try { return { ok: true, json: fromAnthropic(JSON.parse(t)) }; } catch { return { ok: false, status: 502, text: t }; }
  }
  // Pollinations: có khóa → API mới gen.pollinations.ai (chạy song song, không giới hạn mạng); không khóa → API Classic (1 lượt/lần).
  const url = kind === 'pollinations' ? (key ? 'https://gen.pollinations.ai/v1/chat/completions' : 'https://text.pollinations.ai/openai') : `${base}/chat/completions`;
  const payload = { model, messages: body.messages };
  if (Array.isArray(body.tools) && body.tools.length) { payload.tools = body.tools; if (body.tool_choice) payload.tool_choice = body.tool_choice; }
  if (typeof body.temperature === 'number') payload.temperature = body.temperature;
  if (body.max_tokens) payload.max_tokens = Number(body.max_tokens);
  if (body.reasoning_effort) payload.reasoning_effort = body.reasoning_effort;
  if (stream) payload.stream = true;
  const headers = { 'content-type': 'application/json' };
  if (key) headers.authorization = `Bearer ${key}`;
  if (/openrouter\.ai/.test(url)) { headers['HTTP-Referer'] = 'https://thudun-ai.vercel.app'; headers['X-Title'] = 'THUDUN-AI'; }
  const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal });
  if (!r.ok) return { ok: false, status: r.status, text: await r.text() };
  if (stream && (r.headers.get('content-type') || '').includes('event-stream')) return { ok: true, stream: r.body };
  const t = await r.text();
  try { return { ok: true, json: JSON.parse(t) }; } catch { return { ok: false, status: 502, text: t.slice(0, 2000) }; }
}

function resolveProvider(request, body) {
  const p = (body.provider || 'server').toLowerCase();
  if (p === 'server') {
    const s = serverLLM();
    if (!s.configured) return { error: 'Máy chủ chưa có LLM_BASE_URL / LLM_API_KEY / LLM_MODEL. Vào Vercel → Settings → Environment Variables, hoặc chọn nguồn AI khác trong mục Mô hình.', status: 503 };
    if (!passwordOk(request, body)) return { error: 'Sai hoặc thiếu mật khẩu truy cập (ACCESS_PASSWORD). Nhập trong mục Mô hình.', status: 401 };
    return { kind: s.kind, base: s.base, key: s.key, model: body.model || s.model };
  }
  if (p === 'pollinations') return { kind: 'pollinations', base: '', key: (request.headers.get('x-llm-key') || '').trim(), model: body.model || 'openai' };
  const key = request.headers.get('x-llm-key') || '';
  if (p === 'anthropic') {
    if (!key) return { error: 'Thiếu API key Anthropic.', status: 400 };
    return { kind: 'anthropic', base: 'https://api.anthropic.com', key, model: body.model || 'claude-haiku-5-5' };
  }
  const u = safeUrl(body.baseUrl, { allowHttp: false });
  if (!u) return { error: 'Base URL không hợp lệ (cần https và không phải địa chỉ nội bộ). Máy cục bộ như Ollama: bật "Gọi thẳng từ trình duyệt".', status: 400 };
  if (!body.model) return { error: 'Chưa chọn model.', status: 400 };
  return { kind: 'openai', base: u.toString().replace(/\/+$/, ''), key, model: body.model };
}

async function routeChat(request) {
  let body;
  try { body = await request.json(); } catch { return err('JSON không hợp lệ'); }
  if (!Array.isArray(body.messages) || !body.messages.length) return err('Thiếu messages');
  const prov = resolveProvider(request, body);
  if (prov.error) return err(prov.error, prov.status);
  try {
    const res = await callLLM({ ...prov, body, stream: body.stream !== false, signal: request.signal });
    if (!res.ok) {
      let msg = res.text || '';
      try { const j = JSON.parse(msg); msg = j.error?.message || j.message || j.error || msg; } catch {}
      if (typeof msg !== 'string') msg = JSON.stringify(msg);
      return err(`Nhà cung cấp trả lỗi ${res.status}: ${msg.slice(0, 800)}`, res.status >= 400 && res.status < 600 ? res.status : 502, { upstream: res.status });
    }
    if (res.stream) {
      return new Response(res.stream, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' } });
    }
    return json(res.json);
  } catch (e) {
    return err(`Không gọi được nhà cung cấp: ${e.message || e}`, 502);
  }
}

async function routeModels(request) {
  let body = {};
  try { body = await request.json(); } catch {}
  const prov = resolveProvider(request, { ...body, model: body.model || 'x' });
  if (prov.error) return err(prov.error, prov.status);
  try {
    if (prov.kind === 'anthropic') {
      const r = await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: { 'x-api-key': prov.key, 'anthropic-version': '2023-06-01' }, signal: AbortSignal.timeout(15000) });
      const j = await r.json();
      return json({ ok: r.ok, models: (j.data || []).map((m) => m.id) });
    }
    const url = prov.kind === 'pollinations' ? (prov.key ? 'https://gen.pollinations.ai/v1/models' : 'https://text.pollinations.ai/models') : `${prov.base}/models`;
    const r = await fetch(url, { headers: prov.key ? { authorization: `Bearer ${prov.key}` } : {}, signal: AbortSignal.timeout(15000) });
    const j = await r.json();
    const arr = Array.isArray(j) ? j : j.data || j.models || [];
    return json({ ok: r.ok, models: arr.map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean).slice(0, 800) });
  } catch (e) {
    return err(`Không tải được danh sách model: ${e.message}`, 502);
  }
}

// ---------- tìm kiếm web ----------
const decodeEntities = (s) => String(s)
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const stripTags = (s) => decodeEntities(String(s).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

async function searchDDG(q, limit) {
  const r = await fetch('https://html.duckduckgo.com/html/', {
    method: 'POST', signal: AbortSignal.timeout(12000),
    headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded', 'accept-language': 'vi,en;q=0.8' },
    body: new URLSearchParams({ q, kl: 'wt-wt' }).toString(),
  });
  const html = await r.text();
  const out = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/a>|<\/div>\s*<\/div>)/g;
  let m;
  while ((m = re.exec(html)) && out.length < limit) {
    let href = decodeEntities(m[1]);
    const ud = href.match(/[?&]uddg=([^&]+)/);
    if (ud) href = decodeURIComponent(ud[1]);
    if (href.startsWith('//')) href = 'https:' + href;
    if (/duckduckgo\.com\/y\.js/.test(href)) continue;
    out.push({ title: stripTags(m[2]), url: href, snippet: stripTags(m[3] || '') });
  }
  return out;
}
async function searchBing(q, limit) {
  const r = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(q)}&count=${limit}`, { headers: { 'user-agent': UA, 'accept-language': 'vi,en;q=0.8' }, signal: AbortSignal.timeout(12000) });
  const html = await r.text();
  const out = [];
  const blocks = html.split('<li class="b_algo"').slice(1);
  for (const b of blocks) {
    if (out.length >= limit) break;
    const a = b.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    let url = decodeEntities(a[1]);
    const u = url.match(/[?&]u=a1([^&]+)/);
    if (u) { try { url = Buffer.from(u[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); } catch {} }
    const p = b.match(/<p[^>]*>([\s\S]*?)<\/p>/) || b.match(/class="b_caption"[^>]*>([\s\S]*?)<\/div>/);
    out.push({ title: stripTags(a[2]), url, snippet: stripTags(p ? p[1] : '') });
  }
  return out;
}
async function searchMojeek(q, limit) {
  const r = await fetch(`https://www.mojeek.com/search?q=${encodeURIComponent(q)}`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(12000) });
  const html = await r.text();
  const out = [];
  const re = /<a class="title" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<p class="s">([\s\S]*?)<\/p>/g;
  let m;
  while ((m = re.exec(html)) && out.length < limit) out.push({ title: stripTags(m[2]), url: decodeEntities(m[1]), snippet: stripTags(m[3]) });
  return out;
}
async function searchWiki(q, limit) {
  const out = [];
  for (const lang of ['vi', 'en']) {
    try {
      const r = await fetch(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${Math.min(limit, 5)}&srsearch=${encodeURIComponent(q)}`, { headers: { 'user-agent': 'THUDUN-AI/1.0' }, signal: AbortSignal.timeout(10000) });
      const j = await r.json();
      for (const s of j.query?.search || []) out.push({ title: `${s.title} (Wikipedia ${lang})`, url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(s.title.replace(/ /g, '_'))}`, snippet: stripTags(s.snippet) });
    } catch {}
  }
  return out.slice(0, limit);
}
async function webSearch(q, limit = 8) {
  limit = Math.max(1, Math.min(Number(limit) || 8, 15));
  const tried = [];
  const tav = env('TAVILY_API_KEY');
  if (tav) {
    try {
      const r = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tav}` }, body: JSON.stringify({ api_key: tav, query: q, max_results: limit }), signal: AbortSignal.timeout(15000) });
      const j = await r.json();
      const res = (j.results || []).map((x) => ({ title: x.title, url: x.url, snippet: (x.content || '').slice(0, 400) }));
      if (res.length) return { engine: 'tavily', results: res };
      tried.push('tavily: 0');
    } catch (e) { tried.push('tavily: ' + e.message); }
  }
  const brave = env('BRAVE_API_KEY');
  if (brave) {
    try {
      const r = await fetch(`https://api.search.brave.com/res/v1/web/search?count=${limit}&q=${encodeURIComponent(q)}`, { headers: { 'X-Subscription-Token': brave, accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      const j = await r.json();
      const res = (j.web?.results || []).map((x) => ({ title: stripTags(x.title), url: x.url, snippet: stripTags(x.description || '') }));
      if (res.length) return { engine: 'brave', results: res };
      tried.push('brave: 0');
    } catch (e) { tried.push('brave: ' + e.message); }
  }
  for (const [name, fn] of [['duckduckgo', searchDDG], ['bing', searchBing], ['mojeek', searchMojeek], ['wikipedia', searchWiki]]) {
    try {
      const res = await fn(q, limit);
      if (res.length) return { engine: name, results: res, tried };
      tried.push(`${name}: 0`);
    } catch (e) { tried.push(`${name}: ${e.message}`); }
  }
  return { engine: 'none', results: [], tried };
}

// ---------- đọc trang web ----------
function htmlToText(html, baseUrl) {
  const title = stripTags((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  let body = html;
  const main = html.match(/<(article|main)[^>]*>([\s\S]*?)<\/\1>/i);
  if (main && main[2].length > 800) body = main[2];
  body = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|head|iframe|template|form|nav|footer)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, t) => `\n\n${'#'.repeat(+n)} ${stripTags(t)}\n`)
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<a[^>]+href="([^"#][^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, h, t) => {
      const txt = stripTags(t);
      if (!txt) return ' ';
      let abs = h;
      try { abs = new URL(decodeEntities(h), baseUrl).toString(); } catch {}
      return /^https?:/.test(abs) && txt.length < 120 ? ` [${txt}](${abs}) ` : ` ${txt} `;
    })
    .replace(/<(br|\/p|\/div|\/tr|\/section|\/h\d|\/ul|\/ol|\/table|\/blockquote)[^>]*>/gi, '\n')
    .replace(/<t[dh][^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ');
  const text = decodeEntities(body).replace(/[ \t\f\v]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title, text };
}
async function readUrl(raw, maxChars = 15000) {
  const u = safeUrl(raw);
  if (!u) return { ok: false, url: raw, error: 'URL không hợp lệ hoặc là địa chỉ nội bộ' };
  maxChars = Math.max(1000, Math.min(Number(maxChars) || 15000, 60000));
  let direct = null;
  try {
    const r = await fetch(u, { redirect: 'follow', headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.5', 'accept-language': 'vi,en;q=0.8' }, signal: AbortSignal.timeout(15000) });
    const ct = r.headers.get('content-type') || '';
    if (r.ok && !/pdf|octet-stream|image|video|audio|zip/.test(ct)) {
      const buf = await r.arrayBuffer();
      const raw2 = new TextDecoder('utf-8').decode(buf.slice(0, 3_000_000));
      if (/html|xml/.test(ct) || /^\s*</.test(raw2)) {
        const { title, text } = htmlToText(raw2, r.url);
        direct = { ok: true, url: r.url, title, content: text, via: 'direct', status: r.status };
      } else direct = { ok: true, url: r.url, title: '', content: raw2, via: 'direct', status: r.status };
    } else direct = { ok: false, status: r.status, ct };
  } catch (e) { direct = { ok: false, error: e.message }; }
  if (direct.ok && direct.content && direct.content.length > 400) {
    return { ...direct, truncated: direct.content.length > maxChars, content: direct.content.slice(0, maxChars) };
  }
  try {
    const r = await fetch(`https://r.jina.ai/${u.toString()}`, { headers: { accept: 'text/plain', 'user-agent': UA }, signal: AbortSignal.timeout(25000) });
    const t = await r.text();
    if (r.ok && t.length > 100) {
      const title = (t.match(/^Title:\s*(.+)$/m) || [])[1] || '';
      return { ok: true, url: u.toString(), title, content: t.slice(0, maxChars), truncated: t.length > maxChars, via: 'r.jina.ai' };
    }
  } catch {}
  if (direct.ok) return { ...direct, content: (direct.content || '').slice(0, maxChars) };
  return { ok: false, url: u.toString(), error: `Không đọc được trang (${direct.status || direct.error || 'lỗi'}). Thử nguồn khác.` };
}

// ---------- Telegram ----------
const tgCache = globalThis.__thudunTg || (globalThis.__thudunTg = { hist: new Map(), seen: new Map() });
async function tg(method, payload) {
  const token = env('TELEGRAM_BOT_TOKEN');
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload || {}), signal: AbortSignal.timeout(20000) });
  return r.json().catch(() => ({ ok: false }));
}
async function tgSend(chat_id, text, extra = {}) {
  const parts = [];
  let s = String(text || '(trống)');
  while (s.length) { parts.push(s.slice(0, 4000)); s = s.slice(4000); }
  let last;
  for (const p of parts) last = await tg('sendMessage', { chat_id, text: p, disable_web_page_preview: true, ...extra });
  return last;
}
async function webhookSecret() {
  const s = env('TELEGRAM_WEBHOOK_SECRET');
  if (s) return s.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 256);
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('thudun:' + env('TELEGRAM_BOT_TOKEN')));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}
const allowList = () => env('TELEGRAM_ALLOWED_USERS').split(/[\s,;]+/).filter(Boolean);
const SERVER_TOOLS = [
  { type: 'function', function: { name: 'web_search', description: 'Tìm kiếm web. Trả về tiêu đề, URL, đoạn trích.', parameters: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'integer' } }, required: ['query'] } } },
  { type: 'function', function: { name: 'web_extract', description: 'Đọc nội dung một trang web (văn bản).', parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } } },
];
function soulPrompt() {
  const custom = env('SOUL_PROMPT');
  const now = new Date().toLocaleString('vi-VN', { timeZone: env('TZ_NAME', 'Asia/Ho_Chi_Minh') });
  return (custom || 'Bạn là THUDUN-AI, trợ lý AI tự cải thiện (dựa trên Hermes Agent của Nous Research). Trả lời thẳng vào việc, độ dài tương xứng câu hỏi, không rào đón. Khi không chắc, nói rõ. Dùng tiếng Việt trừ khi người dùng viết ngôn ngữ khác.')
    + `\n\nBạn đang trả lời qua Telegram (văn bản thuần, không markdown phức tạp). Thời gian hiện tại: ${now}. Có công cụ web_search và web_extract — dùng khi cần thông tin mới hoặc kiểm chứng, và ghi nguồn (URL) ở cuối.`;
}
async function runServerTool(name, args) {
  if (name === 'web_search') return webSearch(args.query || '', args.limit || 6);
  if (name === 'web_extract') return readUrl(args.url, 8000);
  return { error: 'Công cụ không tồn tại: ' + name };
}
async function routeTelegram(request) {
  if (!env('TELEGRAM_BOT_TOKEN')) return json({ ok: false, error: 'TELEGRAM_BOT_TOKEN chưa đặt' });
  if (request.method !== 'POST') return json({ ok: true, hint: 'Đây là webhook Telegram của THUDUN-AI. Mở /api/tg-setup để đăng ký.' });
  if (request.headers.get('x-telegram-bot-api-secret-token') !== (await webhookSecret())) return json({ ok: false }, 401);
  let upd;
  try { upd = await request.json(); } catch { return json({ ok: true }); }
  const now = Date.now();
  for (const [k, t] of tgCache.seen) if (now - t > 3_600_000) tgCache.seen.delete(k);
  if (tgCache.seen.has(upd.update_id)) return json({ ok: true, dup: true });
  tgCache.seen.set(upd.update_id, now);
  const msg = upd.message || upd.edited_message;
  const text = (msg?.text || msg?.caption || '').trim();
  if (!msg || !text) return json({ ok: true });
  const chat = msg.chat.id;
  const from = String(msg.from?.id || '');
  if (/^\/(id|start)\b/.test(text) && !allowList().includes(from)) {
    await tgSend(chat, `Xin chào! ID Telegram của bạn là ${from}.\nChủ bot thêm ID này vào biến TELEGRAM_ALLOWED_USERS trên Vercel rồi Redeploy để bạn dùng được.`);
    return json({ ok: true });
  }
  if (!allowList().includes(from)) {
    await tgSend(chat, `Bạn chưa có quyền dùng bot này. ID của bạn: ${from}. Nhờ chủ bot thêm vào TELEGRAM_ALLOWED_USERS.`);
    return json({ ok: true });
  }
  if (/^\/(start|help)\b/.test(text)) {
    await tgSend(chat, 'THUDUN-AI đã sẵn sàng ☤\nGửi câu hỏi bất kỳ. Lệnh: /new (bắt đầu cuộc trò chuyện mới), /id (xem ID).\nBot có thể tìm web và đọc trang web.');
    return json({ ok: true });
  }
  if (/^\/id\b/.test(text)) { await tgSend(chat, `ID của bạn: ${from}\nChat ID: ${chat}`); return json({ ok: true }); }
  if (/^\/(new|reset|clear)\b/.test(text)) { tgCache.hist.delete(chat); await tgSend(chat, 'Đã bắt đầu cuộc trò chuyện mới.'); return json({ ok: true }); }
  const s = serverLLM();
  if (!s.configured) { await tgSend(chat, 'Máy chủ chưa cấu hình LLM_BASE_URL, LLM_API_KEY, LLM_MODEL nên bot chưa trả lời được.'); return json({ ok: true }); }
  tg('sendChatAction', { chat_id: chat, action: 'typing' });
  const hist = (tgCache.hist.get(chat) || []).filter((h) => now - h.t < 6 * 3_600_000);
  const messages = [{ role: 'system', content: soulPrompt() }, ...hist.map(({ role, content }) => ({ role, content }))];
  const replied = msg.reply_to_message?.text;
  messages.push({ role: 'user', content: replied ? `(Đang trả lời tin nhắn: "${replied.slice(0, 1500)}")\n\n${text}` : text });
  let answer = '';
  try {
    for (let i = 0; i < 6; i++) {
      const res = await callLLM({ ...s, body: { messages, tools: SERVER_TOOLS, max_tokens: 2000 }, stream: false });
      if (!res.ok) { answer = `Lỗi nhà cung cấp AI (${res.status}).`; break; }
      const m = res.json.choices?.[0]?.message || {};
      const calls = m.tool_calls || [];
      if (!calls.length) { answer = typeof m.content === 'string' ? m.content : JSON.stringify(m.content); break; }
      messages.push({ role: 'assistant', content: m.content || '', tool_calls: calls });
      if (i === 0) tg('sendChatAction', { chat_id: chat, action: 'typing' });
      for (const c of calls) {
        let args = {};
        try { args = JSON.parse(c.function.arguments || '{}'); } catch {}
        const out = await runServerTool(c.function.name, args);
        messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(out).slice(0, 12000) });
      }
      if (i === 5) answer = 'Đã dùng hết số bước cho câu này. Hỏi cụ thể hơn giúp mình nhé.';
    }
  } catch (e) { answer = 'Có lỗi khi xử lý: ' + e.message; }
  answer = (answer || '').replace(/\*\*(.+?)\*\*/g, '$1').trim() || '(không có nội dung)';
  await tgSend(chat, answer, { reply_to_message_id: msg.message_id });
  hist.push({ role: 'user', content: text, t: now }, { role: 'assistant', content: answer.slice(0, 4000), t: now });
  tgCache.hist.set(chat, hist.slice(-12));
  return json({ ok: true });
}
async function routeTgSetup(request) {
  if (!env('TELEGRAM_BOT_TOKEN')) return err('Chưa đặt TELEGRAM_BOT_TOKEN trên Vercel.', 400);
  if (!passwordOk(request)) return err('Sai mật khẩu truy cập (ACCESS_PASSWORD).', 401);
  const host = request.headers.get('x-forwarded-host') || new URL(request.url).host;
  const url = `https://${host}/api/telegram`;
  const set = await tg('setWebhook', { url, secret_token: await webhookSecret(), allowed_updates: ['message', 'edited_message'], drop_pending_updates: true });
  const me = await tg('getMe');
  const info = await tg('getWebhookInfo');
  return json({ ok: !!set.ok, webhook: url, setWebhook: set, bot: me.result ? { username: me.result.username, name: me.result.first_name } : me, info: info.result || info, allowedUsers: allowList().length });
}
async function routeNotify(request) {
  let body = {};
  try { body = await request.json(); } catch {}
  if (!env('TELEGRAM_BOT_TOKEN')) return err('Chưa đặt TELEGRAM_BOT_TOKEN trên Vercel.', 400);
  if (!env('ACCESS_PASSWORD')) return err('Cần đặt ACCESS_PASSWORD trên Vercel để bật gửi tin Telegram từ app (tránh người lạ dùng bot của bạn).', 403);
  if (!passwordOk(request, body)) return err('Sai mật khẩu truy cập.', 401);
  const chat = body.chat_id || env('TELEGRAM_HOME_CHAT_ID') || allowList()[0];
  if (!chat) return err('Chưa có chat_id. Đặt TELEGRAM_HOME_CHAT_ID hoặc TELEGRAM_ALLOWED_USERS.', 400);
  const r = await tgSend(chat, String(body.text || '').slice(0, 12000));
  return json({ ok: !!r?.ok, chat_id: chat, result: r?.ok ? undefined : r });
}

// ---------- health ----------
function routeHealth() {
  const s = serverLLM();
  return json({
    ok: true, service: 'thudun-ai', version: VERSION, time: new Date().toISOString(),
    ai: { configured: s.configured, provider: s.configured ? s.kind : null, model: s.configured ? s.model : null, base: s.configured ? s.base.replace(/^https?:\/\//, '').split('/')[0] : null },
    password: !!env('ACCESS_PASSWORD'),
    search: env('TAVILY_API_KEY') ? 'tavily' : env('BRAVE_API_KEY') ? 'brave' : 'free',
    telegram: { configured: !!env('TELEGRAM_BOT_TOKEN'), allowedUsers: allowList().length, homeChat: !!env('TELEGRAM_HOME_CHAT_ID') },
    region: env('VERCEL_REGION') || null,
  }, 200, { 'access-control-allow-origin': '*' });
}

async function route(request) {
  const url = new URL(request.url);
  let r = url.searchParams.get('route') || url.pathname.replace(/^\/api\/?/, '');
  r = r.replace(/^index\/?/, '').replace(/\/+$/, '') || 'health';
  try {
    switch (r) {
      case 'health': return routeHealth();
      case 'chat': return request.method === 'POST' ? routeChat(request) : err('Dùng POST', 405);
      case 'models': return routeModels(request);
      case 'search': {
        let q = url.searchParams.get('q'), limit = url.searchParams.get('limit');
        if (request.method === 'POST') { const b = await request.json().catch(() => ({})); q = b.query || b.q; limit = b.limit; }
        if (!q) return err('Thiếu từ khoá');
        return json({ ok: true, query: q, ...(await webSearch(String(q).slice(0, 400), limit)) });
      }
      case 'fetch': {
        let u = url.searchParams.get('url'), max = url.searchParams.get('max');
        if (request.method === 'POST') { const b = await request.json().catch(() => ({})); u = b.url; max = b.max_chars; }
        if (!u) return err('Thiếu url');
        return json(await readUrl(u, max));
      }
      case 'telegram': return routeTelegram(request);
      case 'tg-setup': return routeTgSetup(request);
      case 'notify': return request.method === 'POST' ? routeNotify(request) : err('Dùng POST', 405);
      default: return err('Không có đường /api/' + r, 404);
    }
  } catch (e) {
    return err('Lỗi máy chủ: ' + (e.message || e), 500);
  }
}

export function GET(request) { return route(request); }
export function POST(request) { return route(request); }
