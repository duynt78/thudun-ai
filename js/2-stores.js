/* =====================================================================
   Kho dữ liệu: phiên, bộ nhớ, kỹ năng, tệp, lịch tự động
   ===================================================================== */
const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/* ---------------- Phiên trò chuyện ---------------- */
const Sessions = {
  index: LS.get('sessions', []),
  cache: new Map(),
  saveIndex() { LS.set('sessions', this.index); Bus.emit('sessions'); },
  meta(id) { return this.index.find((s) => s.id === id); },
  create(opts = {}) {
    const s = { id: uid('s_'), title: opts.title || 'Cuộc trò chuyện mới', created: Date.now(), updated: Date.now(), messages: [], todos: [], summary: '', compressedUpto: 0, source: opts.source || 'chat', goal: '' };
    this.cache.set(s.id, s);
    if (!opts.hidden) { this.index.unshift({ id: s.id, title: s.title, created: s.created, updated: s.updated, count: 0, source: s.source }); this.saveIndex(); }
    return s;
  },
  async load(id) {
    if (this.cache.has(id)) return this.cache.get(id);
    const s = await DB.get('sess:' + id);
    if (s) { s.messages ||= []; s.todos ||= []; this.cache.set(id, s); }
    return s || null;
  },
  save(s, immediate = false) {
    s.updated = Date.now();
    const m = this.meta(s.id);
    if (m) { m.title = s.title; m.updated = s.updated; m.count = s.messages.filter((x) => x.role === 'user' || (x.role === 'assistant' && x.content)).length; m.tokens = s.tokens || 0; }
    else if (s.source !== 'hidden' && s.messages.length) { this.index.unshift({ id: s.id, title: s.title, created: s.created, updated: s.updated, count: 1, source: s.source }); }
    this.index.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.updated - a.updated);
    this.saveIndex();
    clearTimeout(s._t);
    const write = () => { const { _t, ...clean } = s; return DB.set('sess:' + s.id, clean).catch((e) => Logs.error('db', 'Không lưu được phiên', e.message)); };
    if (immediate) return write();
    s._t = setTimeout(write, 300);
  },
  async remove(id) { this.index = this.index.filter((s) => s.id !== id); this.cache.delete(id); this.saveIndex(); await DB.del('sess:' + id); },
  async all() { const out = []; for (const m of this.index) { const s = await this.load(m.id); if (s) out.push(s); } return out; },
  textOf(m) { return typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.filter((p) => p.type === 'text').map((p) => p.text).join(' ') : ''; },
  async search(query, { limit = 6, exclude } = {}) {
    const terms = fold(query).split(/\s+/).filter((t) => t.length > 1);
    if (!terms.length) return [];
    const res = [];
    for (const s of await this.all()) {
      if (s.id === exclude) continue;
      let score = 0; const hits = [];
      const ft = fold(s.title);
      terms.forEach((t) => { if (ft.includes(t)) score += 3; });
      s.messages.forEach((m, i) => {
        if (m.role !== 'user' && m.role !== 'assistant') return;
        const raw = this.textOf(m); const f = fold(raw);
        let local = 0; terms.forEach((t) => { let p = -1; while ((p = f.indexOf(t, p + 1)) >= 0) local++; });
        if (local) {
          score += local;
          const p = f.indexOf(terms.find((t) => f.includes(t)));
          hits.push({ i, role: m.role, score: local, snippet: (p > 80 ? '…' : '') + raw.slice(Math.max(0, p - 80), p + 220).replace(/\s+/g, ' ') + '…' });
        }
      });
      if (score) res.push({ id: s.id, title: s.title, date: new Date(s.updated).toLocaleString('vi-VN'), score, matches: hits.sort((a, b) => b.score - a.score).slice(0, 3) });
    }
    return res.sort((a, b) => b.score - a.score).slice(0, limit);
  },
};

/* ---------------- Bộ nhớ (MEMORY + USER như Hermes) ---------------- */
const Memory = {
  d: LS.get('memory', { memory: [], user: [] }),
  save() { LS.set('memory', this.d); Bus.emit('memory'); },
  limit(t) { return Settings.v.memoryLimits[t] || (t === 'user' ? 1375 : 2200); },
  used(t) { return this.d[t].reduce((n, e) => n + e.text.length, 0) + Math.max(0, this.d[t].length - 1) * 3; },
  usage(t) { return `${fmtNum(this.used(t))}/${fmtNum(this.limit(t))} ký tự`; },
  find(t, old) {
    const f = fold(old);
    const m = this.d[t].filter((e) => fold(e.text).includes(f));
    if (!old) return { error: 'Thiếu old_text — một đoạn ngắn duy nhất của mục cần sửa/xoá.' };
    if (!m.length) return { error: `Không tìm thấy mục nào chứa "${old}".` };
    if (m.length > 1) return { error: `"${old}" khớp ${m.length} mục — dùng đoạn dài hơn để chỉ đúng 1 mục.` };
    return { entry: m[0] };
  },
  result(t, extra = {}) { return { success: true, target: t, entries: this.d[t].map((e) => e.text), usage: this.usage(t), ...extra }; },
  apply({ action, target = 'memory', content, old_text }) {
    const t = target === 'user' ? 'user' : 'memory';
    content = (content || '').trim();
    if (action === 'add') {
      if (!content) return { success: false, error: 'Cần content cho add.' };
      if (this.d[t].some((e) => fold(e.text) === fold(content))) return this.result(t, { note: 'Mục đã tồn tại, không thêm trùng.' });
      if (this.used(t) + content.length + 3 > this.limit(t)) return { success: false, error: `Vượt ngân sách ${this.usage(t)}. Hãy replace/remove mục cũ hoặc gộp lại trước khi thêm.`, entries: this.d[t].map((e) => e.text) };
      this.d[t].push({ id: uid('m_'), text: content, t: Date.now() }); this.save();
      return this.result(t);
    }
    if (action === 'replace' || action === 'patch') {
      if (!content) return { success: false, error: 'Cần content mới.' };
      const f = this.find(t, old_text); if (f.error) return { success: false, error: f.error, entries: this.d[t].map((e) => e.text) };
      const newText = action === 'patch' ? f.entry.text.replace(old_text, content) : content;
      if (this.used(t) - f.entry.text.length + newText.length > this.limit(t)) return { success: false, error: 'Nội dung mới vượt ngân sách bộ nhớ.' };
      f.entry.text = newText; f.entry.t = Date.now(); this.save();
      return this.result(t);
    }
    if (action === 'remove') {
      const f = this.find(t, old_text); if (f.error) return { success: false, error: f.error, entries: this.d[t].map((e) => e.text) };
      this.d[t] = this.d[t].filter((e) => e !== f.entry); this.save();
      return this.result(t);
    }
    return { success: false, error: 'action phải là add | replace | patch | remove' };
  },
  block(t) { return this.d[t].map((e) => e.text).join('\n§\n'); },
};

/* ---------------- Kỹ năng ---------------- */
const STARTER_SKILLS = [
  { name: 'nghien-cuu-co-nguon', category: 'research', description: 'Nghiên cứu một chủ đề trên web, đối chiếu nhiều nguồn và trả lời kèm trích dẫn.', content: `---
name: nghien-cuu-co-nguon
description: Nghiên cứu một chủ đề trên web, đối chiếu nhiều nguồn và trả lời kèm trích dẫn.
version: 1.0.0
---
# Nghiên cứu có nguồn

Dùng khi người dùng hỏi điều cần thông tin mới, số liệu, so sánh, hoặc "tìm hiểu giúp".

## Quy trình
1. Tách câu hỏi thành 2–4 truy vấn ngắn, khác nhau (một truy vấn tiếng Việt, một tiếng Anh nếu chủ đề quốc tế).
2. \`web_search\` từng truy vấn. Chọn 3–5 nguồn gốc đáng tin (trang chính thức, báo lớn, tài liệu gốc), tránh trang tổng hợp chất lượng thấp.
3. \`web_extract\` các nguồn đã chọn (gộp nhiều URL trong một lần gọi).
4. Đối chiếu: ghi chú chỗ các nguồn đồng ý / mâu thuẫn. Số liệu phải có nguồn và thời điểm.
5. Trả lời: kết luận trước, rồi chi tiết. Cuối bài có mục **Nguồn** liệt kê [tiêu đề](URL).

## Lưu ý
- Không bịa trích dẫn. Nguồn nào không đọc được thì nói rõ.
- Chủ đề thay đổi nhanh (giá, luật, nhân sự) → ghi ngày của nguồn.
` },
  { name: 'phan-tich-du-lieu', category: 'data-science', description: 'Phân tích tệp CSV/Excel/JSON trong /workspace bằng Python (pandas, matplotlib) và báo cáo kết quả.', content: `---
name: phan-tich-du-lieu
description: Phân tích tệp CSV/Excel/JSON trong /workspace bằng Python (pandas, matplotlib) và báo cáo kết quả.
version: 1.0.0
---
# Phân tích dữ liệu

## Quy trình
1. \`search_files\` (target=files) để thấy tệp dữ liệu; \`read_file\` 20 dòng đầu nếu là CSV để hiểu cột.
2. \`execute_code\` (python): \`import pandas as pd; df = pd.read_csv('ten_tep.csv')\` (thư mục làm việc là /workspace). In \`df.shape\`, \`df.dtypes\`, \`df.describe()\`, số ô trống.
3. Làm sạch tối thiểu cần thiết, nói rõ đã bỏ/sửa gì.
4. Biểu đồ: \`import matplotlib.pyplot as plt\` rồi vẽ; ảnh tự lưu vào /workspace/plots/ và hiện trong chat. Đặt tiêu đề và nhãn trục bằng tiếng Việt.
5. Kết quả xuất ra tệp (vd. \`df.to_csv('ket_qua.csv', index=False)\`) để người dùng tải ở mục Tệp.
6. Báo cáo: 3–5 phát hiện chính có số cụ thể, rồi các bước đã làm.

## Lưu ý
- Lần đầu chạy Python cần tải Pyodide (~10–20 giây).
- Biến giữ lại giữa các lần chạy trong cùng trang, nên không cần đọc lại tệp mỗi lần.
` },
  { name: 'tao-trang-web', category: 'creative', description: 'Tạo trang web/ứng dụng nhỏ một tệp HTML trong /workspace để xem trước và tải về.', content: `---
name: tao-trang-web
description: Tạo trang web/ứng dụng nhỏ một tệp HTML trong /workspace để xem trước và tải về.
version: 1.0.0
---
# Tạo trang web một tệp

1. Hỏi lại (clarify) chỉ khi thiếu thông tin quyết định (mục đích, nội dung chính). Còn lại tự chọn mặc định hợp lý.
2. Viết một tệp HTML tự chứa (CSS + JS nội tuyến, không phụ thuộc máy chủ) bằng \`write_file\`, ví dụ \`site/index.html\`.
3. Giao diện: responsive cho điện thoại, chữ ≥ 15px, màu tương phản tốt, tiếng Việt có dấu.
4. Kiểm tra logic JS bằng \`execute_code\` (javascript) nếu có phần tính toán.
5. Báo người dùng: mở mục **Tệp** → chọn tệp → **Xem trước** hoặc **Tải về**. Có thể deploy lên Vercel/GitHub Pages.
` },
  { name: 'ban-tin-dinh-ky', category: 'productivity', description: 'Thiết lập bản tin tự động (tin tức, giá, chủ đề theo dõi) chạy theo lịch và gửi về app/Telegram.', content: `---
name: ban-tin-dinh-ky
description: Thiết lập bản tin tự động (tin tức, giá, chủ đề theo dõi) chạy theo lịch và gửi về app/Telegram.
version: 1.0.0
---
# Bản tin định kỳ

1. Xác định: chủ đề, tần suất (vd. "hằng ngày 07:30"), nơi nhận (app hoặc telegram).
2. Viết prompt cho lần chạy tự lập (mỗi lần chạy là phiên mới, không nhớ cuộc trò chuyện này): nêu rõ cần tìm gì, bao nhiêu mục, định dạng, ngôn ngữ, và "chỉ lấy tin trong 24 giờ qua".
3. \`cronjob_manage\` action=create với name, schedule, prompt, deliver.
4. Báo người dùng lịch chạy kế tiếp. Nhắc: lịch chạy khi app đang mở trong trình duyệt; lần bị lỡ sẽ chạy bù khi mở lại.
` },
];

const Skills = {
  list: [], loaded: false, bundledError: '',
  parseFM(content) {
    const m = String(content || '').match(/^---\n([\s\S]*?)\n---/);
    const fm = {};
    if (m) m[1].split('\n').forEach((l) => { const x = l.match(/^([a-zA-Z_]+):\s*(.*)$/); if (x) fm[x[1]] = x[2].trim().replace(/^["']|["']$/g, ''); });
    return fm;
  },
  async init() {
    const user = (await DB.get('skills:user')) || [];
    const state = LS.get('skillstate', {});
    const bundled = typeof HERMES_SKILLS !== 'undefined' ? HERMES_SKILLS : [];
    const map = new Map();
    for (const s of bundled) map.set(s.name, { ...s, content: null, source: 'hermes', builtin: true });
    for (const s of STARTER_SKILLS) map.set(s.name, { ...s, source: 'thudun', builtin: true, enabled: true, files: [] });
    for (const s of user) map.set(s.name, { ...s, builtin: false });
    this.list = [...map.values()].map((s) => ({ ...s, enabled: state[s.name]?.enabled ?? s.enabled ?? true, uses: Stats.d.skills[s.name] || 0 }));
    this.loaded = true; Bus.emit('skills');
  },
  rawUrl(s, file = 'SKILL.md') { return `https://raw.githubusercontent.com/NousResearch/hermes-agent/${HERMES_COMMIT}/skills/${s.category}/${s.dir || s.name}/${file}`; },
  /** Nội dung kỹ năng Hermes được tải khi cần từ GitHub (ghim đúng commit của bản zip) và lưu đệm trong IndexedDB. */
  async load(s) {
    if (!s || s.content != null) return s;
    const key = 'skillc:' + HERMES_COMMIT.slice(0, 10) + ':' + s.name;
    let c = await DB.get(key);
    if (!c) {
      const r = await fetch(this.rawUrl(s));
      if (!r.ok) throw new Error(`Không tải được kỹ năng ${s.name} (HTTP ${r.status})`);
      c = await r.text(); DB.set(key, c);
    }
    s.content = c;
    return s;
  },
  async loadFile(s, path) {
    const f = (s.files || []).find((x) => x.path === path);
    if (!f) throw new Error('Không có tệp ' + path);
    if (f.content != null) return f.content;
    const key = 'skillc:' + HERMES_COMMIT.slice(0, 10) + ':' + s.name + '/' + path;
    let c = await DB.get(key);
    if (!c) { const r = await fetch(this.rawUrl(s, path)); if (!r.ok) throw new Error(`Không tải được ${path} (HTTP ${r.status})`); c = await r.text(); DB.set(key, c); }
    return (f.content = c);
  },
  get(name) { const n = fold(name).replace(/\s+/g, '-'); return this.list.find((s) => fold(s.name) === n); },
  enabled() { return this.list.filter((s) => s.enabled); },
  setEnabled(name, on) { const s = this.get(name); if (!s) return; s.enabled = on; const st = LS.get('skillstate', {}); st[s.name] = { enabled: on }; LS.set('skillstate', st); Bus.emit('skills'); },
  async persist() { await DB.set('skills:user', this.list.filter((s) => !s.builtin || s.modified).map(({ uses, ...s }) => s)); Bus.emit('skills'); },
  validate(content) {
    const fm = this.parseFM(content);
    if (!fm.name || !fm.description) return 'SKILL.md phải có frontmatter với name và description, ví dụ:\n---\nname: ten-ky-nang\ndescription: Mô tả ngắn khi nào dùng\n---\n# Nội dung…';
    if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(fm.name)) return 'name chỉ gồm chữ thường không dấu, số, dấu gạch ngang (2–64 ký tự).';
    if (fm.description.length > 300) return 'description tối đa 300 ký tự.';
    if (!content.replace(/^---[\s\S]*?---/, '').trim()) return 'SKILL.md phải có nội dung sau frontmatter.';
    return null;
  },
  async manage(a, by = 'agent') {
    const name = (a.name || '').trim();
    const ex = name ? this.get(name) : null;
    if (ex && ex.content == null && ['edit', 'patch', 'write_file'].includes(a.action)) await this.load(ex);
    switch (a.action) {
      case 'create': {
        let content = a.content || '';
        if (!/^---\n/.test(content) && a.description) content = `---\nname: ${name}\ndescription: ${a.description}\nversion: 1.0.0\n---\n${content}`;
        const e = this.validate(content); if (e) return { success: false, error: e };
        const fm = this.parseFM(content);
        if (this.get(fm.name)) return { success: false, error: `Kỹ năng "${fm.name}" đã có. Dùng action=edit hoặc patch.` };
        const s = { name: fm.name, category: a.category || fm.category || 'tu-tao', description: fm.description, content, files: [], source: by, enabled: true, created: Date.now(), updated: Date.now(), version: fm.version || '1.0.0' };
        this.list.push(s); await this.persist();
        Logs.info('skills', `${by === 'agent' ? 'Agent' : 'Bạn'} tạo kỹ năng ${s.name}`);
        return { success: true, name: s.name, message: 'Đã tạo kỹ năng.' };
      }
      case 'edit': {
        if (!ex) return { success: false, error: 'Không có kỹ năng ' + name };
        const e = this.validate(a.content || ''); if (e) return { success: false, error: e };
        const fm = this.parseFM(a.content);
        Object.assign(ex, { content: a.content, description: fm.description, updated: Date.now(), modified: true });
        if (a.category) ex.category = a.category;
        await this.persist(); return { success: true, name: ex.name, message: 'Đã cập nhật.' };
      }
      case 'patch': {
        if (!ex) return { success: false, error: 'Không có kỹ năng ' + name };
        if (a.file_path) {
          const f = (ex.files ||= []).find((x) => x.path === a.file_path);
          if (f && f.content == null) await this.loadFile(ex, a.file_path);
          if (!f || !f.content.includes(a.old_string)) return { success: false, error: 'Không tìm thấy old_string trong ' + a.file_path };
          f.content = f.content.replace(a.old_string, a.new_string ?? '');
        } else {
          if (!a.old_string || !ex.content.includes(a.old_string)) return { success: false, error: 'Không tìm thấy old_string trong SKILL.md (phải khớp chính xác).' };
          const next = ex.content.replace(a.old_string, a.new_string ?? '');
          const e = this.validate(next); if (e) return { success: false, error: e };
          ex.content = next; ex.description = this.parseFM(next).description;
        }
        ex.updated = Date.now(); ex.modified = true; await this.persist();
        return { success: true, name: ex.name, message: 'Đã vá kỹ năng.' };
      }
      case 'write_file': {
        if (!ex) return { success: false, error: 'Không có kỹ năng ' + name };
        if (!a.file_path || a.file_content == null) return { success: false, error: 'Cần file_path và file_content.' };
        ex.files ||= []; const f = ex.files.find((x) => x.path === a.file_path);
        if (f) f.content = a.file_content; else ex.files.push({ path: a.file_path, content: a.file_content });
        ex.modified = true; ex.updated = Date.now(); await this.persist();
        return { success: true, name: ex.name, file: a.file_path };
      }
      case 'delete': {
        if (!ex) return { success: false, error: 'Không có kỹ năng ' + name };
        if (ex.builtin) { this.setEnabled(ex.name, false); return { success: true, message: 'Kỹ năng có sẵn không xoá được — đã tắt.' }; }
        this.list = this.list.filter((s) => s !== ex); await this.persist();
        return { success: true, message: 'Đã xoá ' + ex.name };
      }
    }
    return { success: false, error: 'action phải là create | edit | patch | write_file | delete' };
  },
};

/* ---------------- Không gian tệp ảo /workspace ---------------- */
const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|js|mjs|ts|tsx|jsx|py|html?|css|xml|svg|yaml|yml|toml|ini|cfg|log|sql|sh|bat|ps1|c|h|cpp|java|go|rs|rb|php|r|tex|env|gitignore)$/i;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', html: 'text/html', htm: 'text/html', pdf: 'application/pdf', json: 'application/json', csv: 'text/csv', md: 'text/markdown', txt: 'text/plain', js: 'text/javascript', css: 'text/css', py: 'text/x-python', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', zip: 'application/zip', mp3: 'audio/mpeg', wav: 'audio/wav' };
const Files = {
  index: LS.get('files', {}),
  norm(p) {
    p = String(p || '').trim().replace(/\\/g, '/').replace(/^\.?\/+/, '').replace(/^workspace\/+/, '').replace(/\/+/g, '/');
    if (!p || p.split('/').some((x) => x === '..')) throw new Error('Đường dẫn không hợp lệ: ' + p);
    return p;
  },
  mime(p) { return MIME[(p.split('.').pop() || '').toLowerCase()] || (TEXT_EXT.test(p) ? 'text/plain' : 'application/octet-stream'); },
  isText(p) { return TEXT_EXT.test(p) || /^text\//.test(this.mime(p)); },
  saveIndex() { LS.set('files', this.index); Bus.emit('files'); },
  list(prefix = '') { return Object.entries(this.index).filter(([p]) => p.startsWith(prefix)).map(([path, m]) => ({ path, ...m })).sort((a, b) => a.path.localeCompare(b.path)); },
  exists(p) { return !!this.index[this.norm(p)]; },
  async read(p) { p = this.norm(p); if (!this.index[p]) throw new Error('Không có tệp: ' + p); return DB.get('file:' + p); },
  async readText(p) { const d = await this.read(p); return typeof d === 'string' ? d : new TextDecoder().decode(d); },
  async write(p, data, by = 'user') {
    p = this.norm(p);
    if (data instanceof ArrayBuffer) data = new Uint8Array(data);
    if (data instanceof Uint8Array && this.isText(p)) { try { data = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch {} }
    const size = typeof data === 'string' ? new Blob([data]).size : data.byteLength;
    await DB.set('file:' + p, data);
    this.index[p] = { size, mime: this.mime(p), mtime: Date.now(), binary: typeof data !== 'string', by };
    this.saveIndex();
    return { path: p, size };
  },
  async remove(p) { p = this.norm(p); delete this.index[p]; this.saveIndex(); await DB.del('file:' + p); },
  async blob(p) { const d = await this.read(p); return new Blob([d], { type: this.mime(p) }); },
  async dataUrl(p) { const b = await this.blob(p); return new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); },
  async snapshotForCode(maxBytes = 25e6) {
    const out = []; let total = 0;
    for (const f of this.list()) {
      if (total + f.size > maxBytes) break;
      const d = await DB.get('file:' + f.path); if (d == null) continue;
      out.push({ path: f.path, data: typeof d === 'string' ? new TextEncoder().encode(d) : d }); total += f.size;
    }
    return out;
  },
};

/* ---------------- Lịch tự động (cron) ---------------- */
const Cron = {
  jobs: LS.get('cron', []),
  save() { LS.set('cron', this.jobs); Bus.emit('cron'); },
  parse(input) {
    const s = String(input || '').trim();
    const f = fold(s);
    let m;
    if ((m = f.match(/^(?:every|moi)\s*(\d+)\s*(m|min|phut|p|h|hour|gio|d|day|ngay)\b/))) {
      const n = +m[1]; const u = m[2][0];
      const ms = u === 'm' || u === 'p' ? n * 60e3 : u === 'h' || u === 'g' ? n * 3600e3 : n * 86400e3;
      if (ms < 5 * 60e3) return { error: 'Khoảng cách tối thiểu 5 phút.' };
      return { type: 'interval', ms, text: `mỗi ${n} ${u === 'm' || u === 'p' ? 'phút' : u === 'h' || u === 'g' ? 'giờ' : 'ngày'}` };
    }
    if ((m = f.match(/^(?:moi gio|hang gio|hourly)$/))) return { type: 'interval', ms: 3600e3, text: 'mỗi giờ' };
    if ((m = f.match(/^(?:daily|hang ngay|moi ngay|hàng ngày)\s*(?:luc|at)?\s*(\d{1,2})[:h](\d{2})?$/))) return this.cron(`${+(m[2] || 0)} ${+m[1]} * * *`, `hằng ngày lúc ${m[1].padStart(2, '0')}:${(m[2] || '00').padStart(2, '0')}`);
    if ((m = f.match(/^(?:weekdays|thu 2-6|ngay thuong)\s*(?:luc|at)?\s*(\d{1,2})[:h](\d{2})?$/))) return this.cron(`${+(m[2] || 0)} ${+m[1]} * * 1-5`, `thứ 2–6 lúc ${m[1].padStart(2, '0')}:${(m[2] || '00').padStart(2, '0')}`);
    if (/^[\d*\/,\-]+\s+[\d*\/,\-]+\s+[\d*\/,\-]+\s+[\d*\/,\-]+\s+[\d*\/,\-]+$/.test(s)) return this.cron(s);
    const t = Date.parse(s.replace(' ', 'T'));
    if (!isNaN(t)) { if (t < Date.now() - 60e3) return { error: 'Thời điểm đã qua.' }; return { type: 'once', at: t, text: 'một lần lúc ' + new Date(t).toLocaleString('vi-VN') }; }
    return { error: 'Không hiểu lịch. Ví dụ: "mỗi 30 phút", "every 2h", "hằng ngày 07:30", "thứ 2-6 08:00", cron "0 9 * * 1", hoặc "2026-12-31 20:00".' };
  },
  cron(expr, text) {
    const parts = expr.trim().split(/\s+/);
    const ranges = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]];
    const sets = [];
    for (let i = 0; i < 5; i++) {
      const set = new Set(); const [lo, hi] = ranges[i];
      for (const seg of parts[i].split(',')) {
        const mm = seg.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/);
        if (!mm) return { error: 'Biểu thức cron không hợp lệ: ' + seg };
        let a = lo, b = hi;
        if (mm[1] !== '*') { const [x, y] = mm[1].split('-').map(Number); a = x; b = y ?? (mm[2] ? hi : x); }
        const st = +(mm[2] || 1);
        if (a < lo || b > hi + (i === 4 ? 1 : 0) || a > b) return { error: 'Giá trị cron ngoài phạm vi: ' + seg };
        for (let v = a; v <= b; v += st) set.add(i === 4 && v === 7 ? 0 : v);
      }
      sets.push([...set]);
    }
    return { type: 'cron', expr, sets, text: text || 'cron ' + expr };
  },
  next(job, from = Date.now()) {
    const s = job.sched;
    if (!s || s.error) return null;
    if (s.type === 'once') return s.at > (job.lastRun || 0) && !job.lastRun ? s.at : null;
    if (s.type === 'interval') return (job.lastRun || job.created) + s.ms <= from ? from + 1000 : (job.lastRun || job.created) + s.ms;
    const [mi, ho, dom, mon, dow] = s.sets.map((a) => new Set(a));
    const d = new Date(from); d.setSeconds(0, 0); d.setMinutes(d.getMinutes() + 1);
    const domAll = s.sets[2].length === 31, dowAll = s.sets[4].length >= 7;
    for (let i = 0; i < 400 * 24 * 60; i++) {
      const dayOk = (domAll || dowAll) ? dom.has(d.getDate()) && dow.has(d.getDay()) : dom.has(d.getDate()) || dow.has(d.getDay());
      if (!mon.has(d.getMonth() + 1) || !dayOk) { d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 1); continue; }
      if (!ho.has(d.getHours())) { d.setMinutes(0); d.setHours(d.getHours() + 1); continue; }
      if (mi.has(d.getMinutes())) return d.getTime();
      d.setMinutes(d.getMinutes() + 1);
    }
    return null;
  },
  create({ name, schedule, prompt, deliver = 'app', skills = [] }) {
    const sched = this.parse(schedule);
    if (sched.error) return { success: false, error: sched.error };
    if (!prompt) return { success: false, error: 'Cần prompt cho tác vụ.' };
    const job = { id: uid('j_'), name: name || prompt.slice(0, 40), schedule, sched, prompt, deliver, skills, enabled: true, created: Date.now(), lastRun: 0, lastStatus: '', runs: 0 };
    job.nextRun = this.next(job);
    this.jobs.push(job); this.save();
    return { success: true, job: this.view(job) };
  },
  update(id, patch) {
    const j = this.jobs.find((x) => x.id === id || x.name === id); if (!j) return { success: false, error: 'Không có tác vụ ' + id };
    if (patch.schedule) { const s = this.parse(patch.schedule); if (s.error) return { success: false, error: s.error }; j.sched = s; j.schedule = patch.schedule; }
    for (const k of ['name', 'prompt', 'deliver', 'skills', 'enabled']) if (patch[k] !== undefined) j[k] = patch[k];
    j.nextRun = this.next(j); this.save();
    return { success: true, job: this.view(j) };
  },
  remove(id) { const n = this.jobs.length; this.jobs = this.jobs.filter((x) => x.id !== id && x.name !== id); this.save(); return { success: this.jobs.length < n }; },
  view(j) { return { id: j.id, name: j.name, schedule: j.sched?.text || j.schedule, enabled: j.enabled, deliver: j.deliver, next_run: j.nextRun ? new Date(j.nextRun).toLocaleString('vi-VN') : null, last_run: j.lastRun ? new Date(j.lastRun).toLocaleString('vi-VN') : null, last_status: j.lastStatus, prompt: j.prompt.slice(0, 200) }; },
  async runs() { return (await DB.get('cron:runs')) || []; },
  async addRun(r) { const all = await this.runs(); all.unshift(r); await DB.set('cron:runs', all.slice(0, 200)); Bus.emit('cronruns'); },
};
