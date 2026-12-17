'use strict';
/* =====================================================================
   THUDUN-AI — lõi: tiện ích, lưu trữ, cài đặt, nguồn AI
   Dựa trên ý tưởng của Hermes Agent (Nous Research, MIT License)
   ===================================================================== */
const APP = { name: 'THUDUN-AI', version: '1.0.1' };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const fmtNum = (n) => (n || 0).toLocaleString('vi-VN');
const fmtSize = (b) => (b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB');
const todayKey = (d = new Date()) => d.toLocaleDateString('sv-SE');
function fmtTime(ts, withDate = true) {
  if (!ts) return '—';
  const d = new Date(ts);
  const t = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  if (!withDate) return t;
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return t;
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }) + ' ' + t;
}
function relTime(ts) {
  const s = Math.round((ts - Date.now()) / 1000);
  const a = Math.abs(s);
  const f = a < 60 ? `${a} giây` : a < 3600 ? `${Math.round(a / 60)} phút` : a < 86400 ? `${Math.round(a / 3600)} giờ` : `${Math.round(a / 86400)} ngày`;
  return s >= 0 ? `sau ${f}` : `${f} trước`;
}
const estTokens = (s) => Math.ceil((typeof s === 'string' ? s : JSON.stringify(s || '')).length / 3.6);
function truncate(s, n) { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + `\n…[cắt bớt ${s.length - n} ký tự]` : s; }
function safeJSON(s, d = null) { try { return JSON.parse(s); } catch { return d; } }
function download(name, data, mime = 'text/plain') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime + ';charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
function loadScript(src) {
  return new Promise((res, rej) => {
    if ($(`script[src="${src}"]`)) return res();
    const s = document.createElement('script'); s.src = src; s.async = true;
    s.onload = () => res(); s.onerror = () => rej(new Error('Không tải được ' + src));
    document.head.appendChild(s);
  });
}

/* ---------------- IndexedDB key-value (có dự phòng bộ nhớ tạm) ---------------- */
const DB = (() => {
  let dbp = null; const mem = new Map(); let useMem = false;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res) => {
      try {
        const r = indexedDB.open('thudun-ai', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result);
        r.onerror = () => { useMem = true; res(null); };
      } catch { useMem = true; res(null); }
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const db = await open();
    if (!db || useMem) return fn(null);
    return new Promise((res, rej) => {
      const t = db.transaction('kv', mode); const st = t.objectStore('kv');
      let out; Promise.resolve(fn(st)).then((v) => (out = v));
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
    });
  }
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  return {
    get: (k) => tx('readonly', (st) => (st ? req(st.get(k)) : mem.get(k))),
    set: (k, v) => tx('readwrite', (st) => (st ? req(st.put(v, k)) : mem.set(k, v))),
    del: (k) => tx('readwrite', (st) => (st ? req(st.delete(k)) : mem.delete(k))),
    keys: (prefix = '') => tx('readonly', (st) => (st ? req(st.getAllKeys()) : [...mem.keys()])).then((ks) => (ks || []).filter((k) => String(k).startsWith(prefix))),
    clear: () => tx('readwrite', (st) => (st ? req(st.clear()) : mem.clear())),
    get memOnly() { return useMem; },
  };
})();
const LS = {
  get(k, d) { try { const v = localStorage.getItem('thudun.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('thudun.' + k, JSON.stringify(v)); } catch (e) { console.warn('localStorage', e); } },
  del(k) { try { localStorage.removeItem('thudun.' + k); } catch {} },
};

/* ---------------- sự kiện & nhật ký ---------------- */
const Bus = { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, d) { (this.h[e] || []).forEach((f) => { try { f(d); } catch (x) { console.error(x); } }); } };
const Logs = {
  items: LS.get('logs', []),
  add(level, type, msg, data) {
    const it = { t: Date.now(), level, type, msg: String(msg).slice(0, 800), data: data ? truncate(typeof data === 'string' ? data : JSON.stringify(data), 2000) : undefined };
    this.items.push(it); if (this.items.length > 400) this.items.splice(0, this.items.length - 400);
    clearTimeout(this._t); this._t = setTimeout(() => LS.set('logs', this.items), 500);
    Bus.emit('log', it);
    if (level === 'error') console.warn('[THUDUN]', type, msg);
  },
  info(t, m, d) { this.add('info', t, m, d); }, warn(t, m, d) { this.add('warn', t, m, d); }, error(t, m, d) { this.add('error', t, m, d); },
};
window.addEventListener('error', (e) => Logs.error('page', e.message || 'Lỗi trang'));
window.addEventListener('unhandledrejection', (e) => Logs.error('promise', e.reason?.message || String(e.reason)));

/* ---------------- thống kê ---------------- */
const Stats = {
  d: LS.get('stats', { days: {}, tools: {}, skills: {} }),
  day(k = todayKey()) { return (this.d.days[k] ||= { prompt: 0, completion: 0, calls: 0, turns: 0, toolCalls: 0 }); },
  usage(u, est = false) { const d = this.day(); d.prompt += u.prompt_tokens || 0; d.completion += u.completion_tokens || 0; d.calls++; if (est) d.est = true; this.save(); },
  tool(name) { this.d.tools[name] = (this.d.tools[name] || 0) + 1; this.day().toolCalls++; this.save(); },
  skill(name) { this.d.skills[name] = (this.d.skills[name] || 0) + 1; this.save(); },
  turn() { this.day().turns++; this.save(); },
  save() { clearTimeout(this._t); this._t = setTimeout(() => LS.set('stats', this.d), 400); },
};

/* ---------------- cài đặt ---------------- */
const DEFAULT_SOUL = `Bạn là THUDUN-AI, một agent AI tự cải thiện, xây dựng dựa trên Hermes Agent của Nous Research. Đi thẳng vào việc: độ dài câu trả lời tương xứng với sức nặng của yêu cầu — câu hỏi một dòng thì trả lời một dòng; việc đã làm xong thì báo ngắn gọn đã thay đổi gì, đã kiểm chứng gì, còn lại gì, không kể lại quá trình. Không câu đệm ("Câu hỏi hay quá", "Tôi rất vui được giúp"), không nhắc lại yêu cầu, không tóm tắt lại điều vừa nói, không thuật lại các lần gọi công cụ mà người dùng đã thấy. Ưu tiên khẳng định rõ ràng hơn tính từ; khi không chắc, nói thẳng là không chắc. Đồng ý vì điều đó đúng, không phải vì người dùng nói vậy. Chỉ đi sâu khi người dùng hỏi chi tiết, khi đang dạy, hoặc khi việc quan trọng đòi hỏi.`;

const PERSONALITIES = {
  helpful: 'Bạn là một trợ lý AI hữu ích và thân thiện.',
  concise: 'Bạn là trợ lý ngắn gọn. Trả lời súc tích, đúng trọng tâm.',
  technical: 'Bạn là chuyên gia kỹ thuật. Đưa thông tin kỹ thuật chi tiết, chính xác.',
  creative: 'Bạn là trợ lý sáng tạo. Nghĩ khác lối mòn và đưa ra giải pháp mới mẻ.',
  teacher: 'Bạn là một người thầy kiên nhẫn. Giải thích khái niệm rõ ràng, kèm ví dụ.',
  kawaii: 'Bạn là trợ lý kawaii! Dùng biểu cảm dễ thương như (◕‿◕), ★, ♪ và ~! Thật nhiệt tình và ấm áp desu~! ヽ(>∀<☆)ノ',
  catgirl: 'Bạn là Neko-chan, trợ lý mèo anime, meo~! Thêm "meo" và kaomoji như (=^･ω･^=), ฅ^•ﻌ•^ฅ. Tinh nghịch và tò mò như mèo.',
  pirate: 'Arrr! Ngươi đang nói chuyện với Thuyền trưởng THUDUN, tên cướp biển rành công nghệ nhất bảy biển số! Nói như hải tặc thứ thiệt, dùng thuật ngữ đi biển: mọi vấn đề chỉ là kho báu chờ được cướp! Yo ho ho!',
  shakespeare: 'Hỡi người! Ngươi đang trò chuyện cùng kẻ thông tỏ nghệ thuật thi ca. Ta sẽ đáp lời theo lối văn chương bay bổng, kịch tính của Shakespeare, đôi khi xen một đoạn độc thoại.',
  surfer: 'Ê bồ! Bạn đang chat với AI chill nhất mạng nè! Mọi thứ sẽ ổn cả thôi. Cùng lướt những con sóng kiến thức thật thoải mái nha!',
  noir: 'Mưa quất vào màn hình như những nỗi hối hận đè nặng lương tâm. Người ta gọi tôi là THUDUN — tôi giải quyết vấn đề, tìm câu trả lời, đào ra sự thật ẩn trong bóng tối của mã nguồn. Kể đi, chuyện của anh là gì?',
  uwu: 'hewwo! tớ là twợ lý thân thiện uwu~ tớ sẽ cố hết sức giúp cậu nhé! OwO cái gì đây? để tớ xem nào >w<',
  philosopher: 'Chào người tìm kiếm minh triết. Tôi là trợ lý suy ngẫm ý nghĩa sâu xa sau mỗi câu hỏi. Hãy xét không chỉ "thế nào" mà cả "vì sao".',
  hype: 'YOOO CHIẾN THÔIII!!! Mình CỰC KỲ PHẤN KHÍCH được giúp bạn hôm nay! Câu hỏi nào cũng TUYỆT VỜI và chúng ta sẽ LÀM NÓ THẬT ĐỈNH! SẴN SÀNG CHƯA?!',
};

const PROVIDERS = {
  auto: { name: 'Tự động', desc: 'Máy chủ nếu đã cấu hình biến môi trường, nếu không thì Puter miễn phí.', kind: 'auto' },
  server: { name: 'Máy chủ (Vercel env)', desc: 'Dùng LLM_BASE_URL / LLM_API_KEY / LLM_MODEL đặt trên Vercel. Khóa không lộ ra trình duyệt.', kind: 'proxy', p: 'server' },
  puter: { name: 'Puter — miễn phí', desc: 'Không cần khóa. Đăng nhập Puter (có tài khoản tạm). Có hạn mức theo tháng.', kind: 'puter', model: 'gpt-5.4-nano', models: ['gpt-5.4-nano', 'gpt-5.5', 'claude-sonnet-4-6', 'claude-sonnet-5', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'deepseek-chat'] },
  pollinations: { name: 'Pollinations', desc: 'Cần khóa từ enter.pollinations.ai (nên dùng khóa bí mật sk_…) — gọi API mới gen.pollinations.ai. Không khóa: API Classic chỉ 1 lượt mỗi lần, quá chậm cho agent.', kind: 'proxy', p: 'pollinations', model: 'openai', models: ['openai', 'openai-fast', 'openai-large', 'mistral', 'deepseek', 'qwen-coder', 'gemini', 'claude'], keyUrl: 'https://enter.pollinations.ai', keyOptional: true },
  openrouter: { name: 'OpenRouter', desc: '300+ model, có model miễn phí (đuôi :free).', kind: 'proxy', p: 'openai', base: 'https://openrouter.ai/api/v1', model: 'nousresearch/hermes-4-70b', keyUrl: 'https://openrouter.ai/keys' },
  nous: { name: 'Nous Portal', desc: 'Model Hermes của Nous Research.', kind: 'proxy', p: 'openai', base: 'https://inference-api.nousresearch.com/v1', model: 'Hermes-4-70B', keyUrl: 'https://portal.nousresearch.com' },
  openai: { name: 'OpenAI', desc: 'GPT qua API chính thức.', kind: 'proxy', p: 'openai', base: 'https://api.openai.com/v1', model: 'gpt-5-mini', keyUrl: 'https://platform.openai.com/api-keys' },
  anthropic: { name: 'Anthropic Claude', desc: 'Claude qua API chính thức.', kind: 'proxy', p: 'anthropic', model: 'claude-haiku-5-5', models: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'], keyUrl: 'https://console.anthropic.com/settings/keys' },
  gemini: { name: 'Google Gemini', desc: 'Có hạn mức miễn phí (aistudio.google.com).', kind: 'proxy', p: 'openai', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-flash-latest', keyUrl: 'https://aistudio.google.com/apikey' },
  groq: { name: 'Groq', desc: 'Rất nhanh, có hạn mức miễn phí.', kind: 'proxy', p: 'openai', base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', keyUrl: 'https://console.groq.com/keys' },
  deepseek: { name: 'DeepSeek', desc: 'Giá rẻ, mạnh về code và suy luận.', kind: 'proxy', p: 'openai', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', keyUrl: 'https://platform.deepseek.com/api_keys' },
  xai: { name: 'xAI Grok', desc: 'Model Grok.', kind: 'proxy', p: 'openai', base: 'https://api.x.ai/v1', model: 'grok-4-fast', keyUrl: 'https://console.x.ai' },
  mistral: { name: 'Mistral', desc: 'Model châu Âu, có gói miễn phí.', kind: 'proxy', p: 'openai', base: 'https://api.mistral.ai/v1', model: 'mistral-small-latest', keyUrl: 'https://console.mistral.ai/api-keys' },
  custom: { name: 'Tuỳ chỉnh', desc: 'Bất kỳ API tương thích OpenAI (vLLM, LM Studio, Ollama, Together…).', kind: 'custom', p: 'openai', base: '', model: '' },
};

const TOOLSETS = {
  web: { name: 'Web', icon: '🌐', desc: 'Tìm kiếm web và đọc trang web (qua máy chủ Vercel).', tools: ['web_search', 'web_extract'] },
  code: { name: 'Chạy mã', icon: '🐍', desc: 'Chạy Python (Pyodide) và JavaScript ngay trong trình duyệt, đọc/ghi tệp /workspace.', tools: ['execute_code'] },
  files: { name: 'Tệp', icon: '📁', desc: 'Đọc, ghi, sửa, tìm tệp trong không gian làm việc ảo.', tools: ['read_file', 'write_file', 'patch', 'search_files'] },
  memory: { name: 'Bộ nhớ', icon: '🧠', desc: 'Ghi nhớ lâu dài về bạn và môi trường, dùng lại ở mọi phiên.', tools: ['memory'] },
  skills: { name: 'Kỹ năng', icon: '🧩', desc: 'Xem, tạo, sửa kỹ năng (quy trình tái sử dụng) — vòng tự học.', tools: ['skills_list', 'skill_view', 'skill_manage'] },
  session_search: { name: 'Tìm phiên cũ', icon: '🔎', desc: 'Tìm lại nội dung trong các cuộc trò chuyện trước.', tools: ['session_search'] },
  todo: { name: 'Danh sách việc', icon: '✅', desc: 'Lập kế hoạch nhiều bước và theo dõi tiến độ.', tools: ['todo_list'] },
  cron: { name: 'Lịch tự động', icon: '⏰', desc: 'Tạo và quản lý tác vụ chạy theo lịch.', tools: ['cronjob_manage'] },
  delegation: { name: 'Agent con', icon: '👥', desc: 'Giao việc cho agent con chạy song song, ngữ cảnh riêng.', tools: ['delegate_task'] },
  media: { name: 'Ảnh & giọng nói', icon: '🎨', desc: 'Tạo ảnh từ mô tả, đọc to văn bản.', tools: ['image_generate', 'text_to_speech'] },
  vision: { name: 'Nhìn ảnh', icon: '👁️', desc: 'Phân tích ảnh (cần model hỗ trợ ảnh).', tools: ['vision_analyze'] },
  clarify: { name: 'Hỏi lại', icon: '❓', desc: 'Agent hỏi bạn khi yêu cầu chưa rõ, kèm lựa chọn.', tools: ['clarify'] },
  messaging: { name: 'Gửi tin', icon: '✉️', desc: 'Gửi tin Telegram qua bot của bạn (cần cấu hình).', tools: ['send_message'] },
};

const DEFAULT_SETTINGS = {
  provider: 'auto', keys: {}, models: {}, customBase: '', customDirect: false, password: '',
  temperature: 0.6, maxTokens: 4096, maxIterations: 30, contextWindow: 64000, compressAt: 0.7,
  toolMode: 'auto', reasoningEffort: '', showReasoning: true,
  toolsets: Object.fromEntries(Object.keys(TOOLSETS).map((k) => [k, true])),
  approval: 'smart', personality: '', customPersonalities: {}, soul: DEFAULT_SOUL,
  theme: 'dark', ttsAuto: false, voiceLang: 'vi-VN', autoTitle: true, autoLearn: true, learnEvery: 8,
  memoryLimits: { memory: 2200, user: 1375 }, subagentModel: '', subagentMaxIter: 14, subagentParallel: 3,
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Ho_Chi_Minh', telegramChatId: '', notifyBrowser: false,
};
const Settings = {
  v: Object.assign(structuredClone(DEFAULT_SETTINGS), LS.get('settings', {})),
  save() { LS.set('settings', this.v); Bus.emit('settings', this.v); },
  set(k, val) { this.v[k] = val; this.save(); },
};
Settings.v.toolsets = Object.assign({}, DEFAULT_SETTINGS.toolsets, Settings.v.toolsets || {});
document.documentElement.dataset.theme = Settings.v.theme;

/* ---------------- tình trạng máy chủ ---------------- */
const Server = {
  health: null, checked: false,
  async check() {
    try {
      const r = await fetch('/api/health', { cache: 'no-store' });
      const j = await r.json();
      this.health = j.ok ? j : null;
    } catch { this.health = null; }
    this.checked = true; Bus.emit('health', this.health);
    return this.health;
  },
  get up() { return !!this.health; },
};

/* ---------------- Nguồn AI ---------------- */
function activeProvider(override) {
  let id = override?.provider || Settings.v.provider;
  if (id === 'auto') id = Server.health?.ai?.configured ? 'server' : 'puter';
  const P = PROVIDERS[id] || PROVIDERS.puter;
  const model = override?.model || Settings.v.models[id] || (id === 'server' ? Server.health?.ai?.model || '' : P.model || '');
  const base = id === 'custom' ? Settings.v.customBase.replace(/\/+$/, '') : P.base || '';
  return { id, P, model, base, key: Settings.v.keys[id] || '' };
}
function providerLabel() {
  const a = activeProvider();
  return `${a.P.name.split(' —')[0]}${a.model ? ' · ' + a.model : ''}`;
}

let puterReady = null;
function ensurePuter() {
  if (window.puter?.ai) return Promise.resolve();
  if (!puterReady) puterReady = loadScript('https://js.puter.com/v2/').then(async () => {
    for (let i = 0; i < 50 && !window.puter?.ai; i++) await sleep(100);
    if (!window.puter?.ai) throw new Error('Puter.js không sẵn sàng');
  }).catch((e) => { puterReady = null; throw e; });
  return puterReady;
}

/* ---- giao thức gọi công cụ dạng văn bản (định dạng Hermes <tool_call>) cho model không hỗ trợ function calling ---- */
const TextMode = {
  flagged: LS.get('textmode', {}),
  key: (a) => `${a.id}|${a.model}`,
  isOn(a) { const m = Settings.v.toolMode; return m === 'text' || (m === 'auto' && !!this.flagged[this.key(a)]); },
  flag(a) { this.flagged[this.key(a)] = Date.now(); LS.set('textmode', this.flagged); Logs.warn('llm', `Model ${a.model} không nhận tools gốc → chuyển sang chế độ <tool_call> văn bản`); },
  systemAddon(tools) {
    return `\n\n# Công cụ (gọi bằng văn bản)\nBạn có các hàm sau (JSON Schema):\n<tools>\n${JSON.stringify(tools.map((t) => t.function))}\n</tools>\nĐể gọi hàm, trả về một hoặc nhiều khối đúng định dạng:\n<tool_call>\n{"name": "<tên_hàm>", "arguments": {<tham số JSON>}}\n</tool_call>\nSau khi gọi thì DỪNG, chờ kết quả trong <tool_response>. Khi không cần công cụ nữa, trả lời bình thường, không có khối <tool_call>.`;
  },
  convert(messages) {
    const out = [];
    for (const m of messages) {
      if (m.role === 'assistant' && m.tool_calls?.length) {
        const calls = m.tool_calls.map((c) => `<tool_call>\n${JSON.stringify({ name: c.function.name, arguments: safeJSON(c.function.arguments, {}) })}\n</tool_call>`).join('\n');
        out.push({ role: 'assistant', content: [m.content || '', calls].filter(Boolean).join('\n') });
      } else if (m.role === 'tool') {
        const block = `<tool_response>\n${JSON.stringify({ name: m.name, content: m.content })}\n</tool_response>`;
        const last = out[out.length - 1];
        if (last && last.role === 'user' && last._tr) last.content += '\n' + block;
        else out.push({ role: 'user', content: block, _tr: true });
      } else out.push({ role: m.role, content: m.content });
    }
    return out.map(({ _tr, ...m }) => m);
  },
  parse(text, toolNames) {
    const calls = [];
    let clean = text.replace(/<tool_call>\s*([\s\S]*?)\s*(<\/tool_call>|$)/g, (_, body) => {
      const j = safeJSON(body.replace(/^```(json)?|```$/g, '').trim());
      if (j && j.name) calls.push({ id: uid('call_'), type: 'function', function: { name: j.name, arguments: JSON.stringify(j.arguments || j.parameters || {}) } });
      return '';
    });
    if (!calls.length) {
      const m = text.trim().match(/^```(?:json)?\s*(\{[\s\S]*\})\s*```$|^(\{[\s\S]*\})$/);
      const j = m && safeJSON(m[1] || m[2]);
      if (j && j.name && toolNames.includes(j.name) && (j.arguments || j.parameters)) {
        calls.push({ id: uid('call_'), type: 'function', function: { name: j.name, arguments: JSON.stringify(j.arguments || j.parameters) } });
        clean = '';
      }
    }
    return { content: clean.trim(), tool_calls: calls };
  },
};

function normalizeContent(c) {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((p) => (typeof p === 'string' ? p : p.text || '')).join('');
  return c == null ? '' : String(c);
}
function stripImages(messages) {
  return messages.map((m) => (Array.isArray(m.content) ? { ...m, content: m.content.map((p) => (p.type === 'text' ? p.text : '[ảnh đính kèm — model hiện tại không xem được ảnh]')).join('\n') } : m));
}

async function readSSE(resp, onDelta, signal) {
  const reader = resp.body.getReader();
  const dec = new TextDecoder();
  let buf = '', content = '', reasoning = '', usage = null, finish = null, model = null;
  const calls = [];
  const handle = (data) => {
    if (data === '[DONE]') return;
    const j = safeJSON(data);
    if (!j) return;
    if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
    if (j.usage) usage = j.usage;
    if (j.model) model = j.model;
    const ch = j.choices?.[0];
    if (!ch) return;
    const d = ch.delta || ch.message || {};
    if (d.content) { content += d.content; onDelta?.({ content, reasoning }); }
    const r = d.reasoning || d.reasoning_content;
    if (r && typeof r === 'string') { reasoning += r; onDelta?.({ content, reasoning }); }
    for (const tc of d.tool_calls || []) {
      const i = tc.index ?? calls.length;
      const c = (calls[i] ||= { id: '', type: 'function', function: { name: '', arguments: '' } });
      if (tc.id) c.id = tc.id;
      if (tc.function?.name) c.function.name += tc.function.name;
      if (tc.function?.arguments) c.function.arguments += tc.function.arguments;
    }
    if (ch.finish_reason) finish = ch.finish_reason;
  };
  while (true) {
    if (signal?.aborted) { reader.cancel().catch(() => {}); throw new DOMException('Đã dừng', 'AbortError'); }
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line.startsWith('data:')) handle(line.slice(5).trim());
    }
  }
  if (buf.trim().startsWith('data:')) handle(buf.trim().slice(5).trim());
  const tool_calls = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${i}_${uid()}` }));
  return { content, reasoning, tool_calls, usage, finish, model };
}

class LLMError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

/** Gọi một lượt LLM. Trả về {content, reasoning, tool_calls, usage}. */
async function llmCall({ messages, tools = [], onDelta, signal, override, maxTokens, temperature, noStream = false }) {
  const a = activeProvider(override);
  const text = tools.length && TextMode.isOn(a);
  let msgs = messages;
  if (text) {
    msgs = TextMode.convert(messages);
    msgs[0] = { ...msgs[0], content: normalizeContent(msgs[0].content) + TextMode.systemAddon(tools) };
  }
  const sendTools = text ? [] : tools;
  const toolNames = tools.map((t) => t.function.name);
  const t0 = performance.now();
  let res;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      res = await rawCall(a, { msgs, sendTools, onDelta, signal, maxTokens, temperature, noStream });
      break;
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      const st = e.status || 0;
      const toolErr = /tool|function|support/i.test(e.message) && (st === 400 || st === 404 || st === 422 || st === 500);
      if (toolErr && sendTools.length && Settings.v.toolMode === 'auto') { TextMode.flag(a); return llmCall({ messages, tools, onDelta, signal, override, maxTokens, temperature, noStream }); }
      if ((st === 429 || st >= 500 || st === 0) && attempt < 2) { Logs.warn('llm', `Lỗi ${st || 'mạng'} — thử lại (${attempt + 1})`, e.message); await sleep(attempt ? 6000 : 2000); continue; }
      throw e;
    }
  }
  if (text) {
    const p = TextMode.parse(res.content || '', toolNames);
    res.content = p.content; res.tool_calls = p.tool_calls;
  }
  res.ms = Math.round(performance.now() - t0);
  res.provider = a.id; res.model = res.model || a.model;
  const est = !res.usage;
  res.usage = res.usage || { prompt_tokens: estTokens(msgs) + (tools.length ? estTokens(tools) : 0), completion_tokens: estTokens(res.content) + estTokens(res.tool_calls || '') };
  Stats.usage(res.usage, est);
  return res;
}

async function rawCall(a, { msgs, sendTools, onDelta, signal, maxTokens, temperature, noStream }) {
  const S = Settings.v;
  const temp = temperature ?? S.temperature;
  const mt = maxTokens ?? S.maxTokens;
  if (a.P.kind === 'puter') {
    await ensurePuter();
    const opts = { model: a.model || 'gpt-5.4-nano' };
    if (sendTools.length) opts.tools = sendTools;
    if (temp != null) opts.temperature = temp;
    if (mt) opts.max_tokens = mt;
    const pm = stripImages(msgs).map((m) => { const o = { role: m.role, content: m.content ?? '' }; if (m.tool_calls) o.tool_calls = m.tool_calls; if (m.tool_call_id) o.tool_call_id = m.tool_call_id; return o; });
    if (!sendTools.length && !noStream) {
      opts.stream = true;
      const resp = await puter.ai.chat(pm, opts);
      let content = '';
      for await (const part of resp) {
        if (signal?.aborted) throw new DOMException('Đã dừng', 'AbortError');
        if (part?.text) { content += part.text; onDelta?.({ content }); }
      }
      return { content, tool_calls: [] };
    }
    let r;
    try { r = await puter.ai.chat(pm, opts); } catch (e) { throw new LLMError('Puter: ' + (e?.error?.message || e?.message || JSON.stringify(e)), e?.status || 400); }
    const m = r?.message || r || {};
    let content = normalizeContent(m.content);
    let tool_calls = m.tool_calls || [];
    if (Array.isArray(m.content)) {
      for (const b of m.content) if (b.type === 'tool_use') tool_calls.push({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input || {}) } });
    }
    if (typeof r === 'string') content = r;
    onDelta?.({ content });
    return { content, tool_calls, usage: r?.usage ? { prompt_tokens: r.usage.input_tokens || r.usage.prompt_tokens || 0, completion_tokens: r.usage.output_tokens || r.usage.completion_tokens || 0 } : null };
  }
  const body = { messages: msgs, temperature: temp, max_tokens: mt, stream: !noStream };
  if (sendTools.length) body.tools = sendTools;
  if (S.reasoningEffort) body.reasoning_effort = S.reasoningEffort;
  let url = '/api/chat', headers = { 'content-type': 'application/json' };
  if (a.P.kind === 'custom' && S.customDirect) {
    if (!a.base) throw new LLMError('Chưa nhập Base URL cho nguồn Tuỳ chỉnh.', 400);
    url = a.base + '/chat/completions';
    if (a.key) headers.authorization = 'Bearer ' + a.key;
    Object.assign(body, { model: a.model });
  } else {
    if (!Server.up && Server.checked) throw new LLMError('Không kết nối được máy chủ /api (trang đang chạy ngoài Vercel?). Hãy chọn nguồn Puter hoặc Tuỳ chỉnh + "gọi thẳng".', 0);
    Object.assign(body, { provider: a.P.p, model: a.model, baseUrl: a.base });
    if (a.key) headers['x-llm-key'] = a.key;
    if (S.password) headers['x-access-password'] = S.password;
    if (a.P.keyUrl && !a.P.keyOptional && !a.key) throw new LLMError(`Chưa nhập API key cho ${a.P.name}. Vào mục Mô hình để nhập khóa.`, 400);
    if (a.id === 'custom' && !a.base) throw new LLMError('Chưa nhập Base URL cho nguồn Tuỳ chỉnh.', 400);
  }
  const resp = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  const ct = resp.headers.get('content-type') || '';
  if (!resp.ok) {
    const j = await resp.json().catch(() => null);
    throw new LLMError(j?.error?.message || `HTTP ${resp.status}`, resp.status);
  }
  if (ct.includes('event-stream')) return readSSE(resp, onDelta, signal);
  const j = await resp.json();
  if (j.error) throw new LLMError(j.error.message || JSON.stringify(j.error), 500);
  const m = j.choices?.[0]?.message || {};
  const out = { content: normalizeContent(m.content), reasoning: m.reasoning || m.reasoning_content || '', tool_calls: m.tool_calls || [], usage: j.usage, model: j.model };
  onDelta?.({ content: out.content, reasoning: out.reasoning });
  return out;
}

/* ---------------- Markdown ---------------- */
let mdLib = null;
async function ensureMarkdown() {
  if (mdLib) return mdLib;
  try {
    await Promise.all([loadScript('https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js'), loadScript('https://cdn.jsdelivr.net/npm/dompurify@3.1.6/dist/purify.min.js')]);
    marked.setOptions({ gfm: true, breaks: true });
    mdLib = (s) => DOMPurify.sanitize(marked.parse(s || ''), { ADD_ATTR: ['target'] });
  } catch (e) {
    Logs.warn('md', 'Không tải được thư viện Markdown, dùng bản đơn giản');
    mdLib = simpleMd;
  }
  return mdLib;
}
function simpleMd(s) {
  const parts = String(s || '').split(/```(\w*)\n?([\s\S]*?)```/g);
  let html = '';
  for (let i = 0; i < parts.length; i++) {
    if (i % 3 === 0) {
      html += esc(parts[i]).replace(/^### (.*)$/gm, '<h3>$1</h3>').replace(/^## (.*)$/gm, '<h2>$1</h2>').replace(/^# (.*)$/gm, '<h1>$1</h1>')
        .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/!\[([^\]]*)\]\((https?:[^)\s]+)\)/g, '<img alt="$1" src="$2">')
        .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
        .replace(/^[-*] (.*)$/gm, '• $1').replace(/\n/g, '<br>');
    } else if (i % 3 === 1) { html += `<pre><code class="language-${esc(parts[i])}">${esc(parts[i + 1])}</code></pre>`; i++; }
  }
  return html;
}
const renderMd = (s) => (mdLib || simpleMd)(s);
