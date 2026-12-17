/* =====================================================================
   Công cụ của agent (tương ứng bộ tools của Hermes, bản chạy trên web)
   ===================================================================== */
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.27.2/full/';
const PY_WORKER_SRC = `
let py = null, ready = null;
const BEFORE = ${JSON.stringify(`import os as _os, sys as _sys
_os.environ['MPLBACKEND'] = 'Agg'
_os.makedirs('/workspace', exist_ok=True)
_os.chdir('/workspace')
def __snap():
    d = {}
    for r, _, fs in _os.walk('/workspace'):
        for f in fs:
            p = _os.path.join(r, f)
            try:
                st = _os.stat(p); d[p] = (st.st_size, st.st_mtime)
            except Exception:
                pass
    return d
__before = __snap()`)};
const AFTER = ${JSON.stringify(`if 'matplotlib.pyplot' in _sys.modules:
    import matplotlib.pyplot as _plt, time as _t
    for _i, _n in enumerate(_plt.get_fignums()):
        _os.makedirs('/workspace/plots', exist_ok=True)
        _plt.figure(_n).savefig('/workspace/plots/plot_%d_%d.png' % (int(_t.time()*1000), _i), dpi=110, bbox_inches='tight')
    _plt.close('all')
__after = __snap()
[p for p, v in __after.items() if __before.get(p) != v]`)};
async function init() {
  importScripts('${PYODIDE}pyodide.js');
  py = await loadPyodide({ indexURL: '${PYODIDE}' });
}
self.onmessage = async (e) => {
  const { id, code, files } = e.data;
  let out = '', err = '';
  try {
    if (!ready) ready = init();
    await ready;
    postMessage({ id, type: 'ready' });
    for (const f of files || []) {
      const p = '/workspace/' + f.path;
      py.FS.mkdirTree(p.slice(0, p.lastIndexOf('/')));
      py.FS.writeFile(p, f.data);
    }
    py.setStdout({ batched: (s) => { out += s + '\\n'; } });
    py.setStderr({ batched: (s) => { err += s + '\\n'; } });
    try { await py.loadPackagesFromImports(code, { messageCallback: () => {}, errorCallback: (m) => { err += m + '\\n'; } }); } catch (x) { err += String(x) + '\\n'; }
    py.runPython(BEFORE);
    let result;
    try {
      const r = await py.runPythonAsync(code);
      if (r !== undefined && r !== null) { result = String(r.toString ? r.toString() : r); if (r.destroy) r.destroy(); }
    } catch (x) { err += String(x.message || x); }
    let changed = [];
    try { const px = py.runPython(AFTER); changed = px.toJs(); px.destroy(); } catch (x) { err += '\\n[lưu tệp] ' + x.message; }
    const outFiles = changed.map((p) => ({ path: p.replace('/workspace/', ''), data: py.FS.readFile(p) }));
    postMessage({ id, type: 'done', out, err, result, files: outFiles });
  } catch (x) {
    postMessage({ id, type: 'done', out, err: err + String(x.message || x), files: [] });
  }
};`;
const JS_WORKER_SRC = `self.onmessage = async (e) => {
  const { code, files } = e.data; const logs = [];
  const fmt = (a) => a.map((x) => typeof x === 'string' ? x : (() => { try { return JSON.stringify(x, null, 2); } catch { return String(x); } })()).join(' ');
  const console = { log: (...a) => logs.push(fmt(a)), info: (...a) => logs.push(fmt(a)), warn: (...a) => logs.push('[warn] ' + fmt(a)), error: (...a) => logs.push('[error] ' + fmt(a)), table: (x) => logs.push(fmt([x])) };
  const written = {};
  const workspace = { read: (p) => { if (p in written) return written[p]; if (!(p in files)) throw new Error('Không có tệp: ' + p); return files[p]; }, write: (p, t) => { written[p] = String(t); return true; }, list: () => Object.keys(Object.assign({}, files, written)) };
  try {
    const AF = Object.getPrototypeOf(async function () {}).constructor;
    const r = await new AF('console', 'workspace', code)(console, workspace);
    postMessage({ out: logs.join('\\n'), result: r === undefined ? undefined : typeof r === 'string' ? r : (() => { try { return JSON.stringify(r, null, 2); } catch { return String(r); } })(), written });
  } catch (x) { postMessage({ out: logs.join('\\n'), err: String((x && x.stack) || x), written }); }
};`;

const PyRunner = {
  worker: null, pending: new Map(), loaded: false,
  get() {
    if (this.worker) return this.worker;
    const w = new Worker(URL.createObjectURL(new Blob([PY_WORKER_SRC], { type: 'text/javascript' })));
    w.onmessage = (e) => {
      const p = this.pending.get(e.data.id); if (!p) return;
      if (e.data.type === 'ready') { this.loaded = true; p.onReady(); return; }
      this.pending.delete(e.data.id); p.done(e.data);
    };
    w.onerror = (e) => { for (const p of this.pending.values()) p.done({ err: 'Python worker lỗi: ' + (e.message || 'không rõ'), out: '', files: [] }); this.pending.clear(); this.kill(); };
    return (this.worker = w);
  },
  kill() { this.worker?.terminate(); this.worker = null; this.loaded = false; },
  async run(code, timeoutS = 90, onStatus) {
    const files = await Files.snapshotForCode();
    const id = uid(); const w = this.get();
    if (!this.loaded) onStatus?.('Đang tải Python (Pyodide)… lần đầu ~10–30 giây');
    return new Promise((resolve) => {
      let t1 = null;
      const t0 = setTimeout(() => { this.pending.delete(id); this.kill(); resolve({ err: 'Không tải được Pyodide sau 3 phút (mạng chậm hoặc bị chặn cdn.jsdelivr.net).', out: '', files: [] }); }, 180000);
      this.pending.set(id, {
        onReady: () => { clearTimeout(t0); onStatus?.('Đang chạy…'); t1 = setTimeout(() => { this.pending.delete(id); this.kill(); resolve({ err: `Hết thời gian ${timeoutS}s — đã dừng Python (biến trong bộ nhớ bị xoá).`, out: '', files: [] }); }, timeoutS * 1000); },
        done: (d) => { clearTimeout(t0); clearTimeout(t1); resolve(d); },
      });
      w.postMessage({ id, code, files });
    });
  },
};
async function runJS(code, timeoutS = 30) {
  const files = {};
  for (const f of Files.list()) if (!f.binary && f.size < 2e6) files[f.path] = await Files.readText(f.path).catch(() => '');
  return new Promise((resolve) => {
    const w = new Worker(URL.createObjectURL(new Blob([JS_WORKER_SRC], { type: 'text/javascript' })));
    const t = setTimeout(() => { w.terminate(); resolve({ err: `Hết thời gian ${timeoutS}s`, out: '', written: {} }); }, timeoutS * 1000);
    w.onmessage = (e) => { clearTimeout(t); w.terminate(); resolve(e.data); };
    w.onerror = (e) => { clearTimeout(t); w.terminate(); resolve({ err: e.message, out: '', written: {} }); };
    w.postMessage({ code, files });
  });
}
async function executeCode({ language = 'python', code = '', timeout = 0 }, onStatus) {
  const lang = /^(js|javascript|node)$/i.test(language) ? 'javascript' : 'python';
  const t0 = performance.now();
  if (lang === 'javascript') {
    const r = await runJS(code, timeout || 30);
    const files = [];
    for (const [p, txt] of Object.entries(r.written || {})) { await Files.write(p, txt, 'agent'); files.push(p); }
    return { language: lang, stdout: truncate(r.out || '', 12000), stderr: truncate(r.err || '', 6000), result: r.result, files_written: files, ms: Math.round(performance.now() - t0) };
  }
  const r = await PyRunner.run(code, timeout || 90, onStatus);
  const files = [];
  for (const f of r.files || []) { if (f.data && f.data.byteLength < 30e6) { await Files.write(f.path, f.data, 'agent'); files.push(f.path); } }
  return { language: lang, stdout: truncate(r.out || '', 12000), stderr: truncate((r.err || '').replace(/^\s+|\s+$/g, ''), 6000), result: r.result, files_written: files, images: files.filter((p) => /\.(png|jpe?g|gif|svg|webp)$/i.test(p)), ms: Math.round(performance.now() - t0) };
}

async function apiPost(path, body) {
  const headers = { 'content-type': 'application/json' };
  if (Settings.v.password) headers['x-access-password'] = Settings.v.password;
  const r = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ ok: false, error: { message: 'HTTP ' + r.status } }));
  if (!r.ok && !j.error) j.error = { message: 'HTTP ' + r.status };
  return j;
}
function needServer() { if (!Server.up) throw new Error('Cần máy chủ /api (deploy trên Vercel). Trang hiện không gọi được /api/health.'); }

/* ---------------- Định nghĩa công cụ ---------------- */
const fn = (name, description, properties, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const TOOLS = {
  web_search: {
    icon: '🔎', label: 'Tìm web', parallel: true,
    schema: fn('web_search', 'Search the web. Returns titles, URLs and snippets. Use several short, varied queries for research; then read the best pages with web_extract.', { query: { type: 'string', description: 'Search query (short keywords work best)' }, limit: { type: 'integer', description: 'Max results (default 8, max 15)' } }, ['query']),
    brief: (a) => a.query,
    async run(a) { needServer(); const j = await apiPost('/api/search', { query: a.query, limit: a.limit || 8 }); if (j.ok === false) throw new Error(j.error?.message); return { engine: j.engine, results: j.results, ...(j.results?.length ? {} : { note: 'Không có kết quả. Thử từ khoá khác hoặc tiếng Anh.', tried: j.tried }) }; },
  },
  web_extract: {
    icon: '📄', label: 'Đọc trang', parallel: true,
    schema: fn('web_extract', 'Fetch and read web pages (or JSON/text APIs) as clean text. Accepts up to 5 URLs at once.', { urls: { type: 'array', items: { type: 'string' }, description: 'URLs to read' }, max_chars: { type: 'integer', description: 'Max characters per page (default 12000)' } }, ['urls']),
    brief: (a) => (a.urls || [a.url]).join(', '),
    async run(a) {
      needServer();
      const urls = (a.urls || (a.url ? [a.url] : [])).slice(0, 5);
      if (!urls.length) throw new Error('Cần urls');
      const res = await Promise.all(urls.map((u) => apiPost('/api/fetch', { url: u, max_chars: a.max_chars || 12000 }).catch((e) => ({ ok: false, url: u, error: e.message }))));
      return res.map((r) => (r.ok ? { url: r.url, title: r.title, via: r.via, truncated: r.truncated, content: r.content } : { url: r.url, error: r.error?.message || r.error }));
    },
  },
  execute_code: {
    icon: '🐍', label: 'Chạy mã',
    schema: fn('execute_code', 'Run code in a browser sandbox. python = Pyodide (numpy, pandas, matplotlib, scipy, sympy… auto-installed from imports; state persists between calls; cwd is /workspace so workspace files are readable/writable; matplotlib figures are auto-saved to /workspace/plots and shown). javascript = Web Worker (no DOM; use console.log or `return` a value; `workspace.read(path)` / `workspace.write(path, text)`). No network access from python. Use for calculations, data analysis, parsing, generating files.', { language: { type: 'string', enum: ['python', 'javascript'] }, code: { type: 'string' }, timeout: { type: 'integer', description: 'Seconds (default python 90, js 30)' } }, ['language', 'code']),
    brief: (a) => `${a.language || 'python'}: ${(a.code || '').split('\n')[0].slice(0, 80)}`,
    async run(a, ctx) { return executeCode(a, (s) => ctx.progress?.(s)); },
  },
  read_file: {
    icon: '📖', label: 'Đọc tệp', parallel: true,
    schema: fn('read_file', 'Read a text file from the virtual workspace (/workspace). Returns numbered lines (LINE|text). Use offset/limit for large files.', { path: { type: 'string' }, offset: { type: 'integer', description: 'First line (1-based)' }, limit: { type: 'integer', description: 'Max lines (default 400)' } }, ['path']),
    brief: (a) => a.path,
    async run(a) {
      const p = Files.norm(a.path);
      const meta = Files.index[p]; if (!meta) throw new Error('Không có tệp: ' + p + '. Dùng search_files để xem danh sách.');
      if (meta.binary) return { path: p, binary: true, size: meta.size, mime: meta.mime, note: 'Tệp nhị phân — dùng execute_code (python) để xử lý, hoặc vision_analyze nếu là ảnh.' };
      const lines = (await Files.readText(p)).split('\n');
      const off = Math.max(1, a.offset || 1), lim = clamp(a.limit || 400, 1, 2000);
      const slice = lines.slice(off - 1, off - 1 + lim).map((l, i) => `${String(off + i).padStart(5)}|${l.length > 2000 ? l.slice(0, 2000) + '…' : l}`);
      return { path: p, total_lines: lines.length, showing: `${off}-${off + slice.length - 1}`, content: slice.join('\n') };
    },
  },
  write_file: {
    icon: '✍️', label: 'Ghi tệp',
    schema: fn('write_file', 'Create or overwrite a text file in the virtual workspace. The user can preview/download it in the Files page. Prefer patch for small edits.', { path: { type: 'string', description: 'e.g. notes/plan.md, site/index.html' }, content: { type: 'string' } }, ['path', 'content']),
    brief: (a) => `${a.path} (${fmtSize(new Blob([a.content || '']).size)})`,
    async run(a) { const r = await Files.write(a.path, String(a.content ?? ''), 'agent'); return { success: true, ...r }; },
  },
  patch: {
    icon: '🩹', label: 'Sửa tệp',
    schema: fn('patch', 'Edit a workspace text file by exact string replacement. old_string must match exactly once unless replace_all=true.', { path: { type: 'string' }, old_string: { type: 'string' }, new_string: { type: 'string' }, replace_all: { type: 'boolean' } }, ['path', 'old_string', 'new_string']),
    brief: (a) => a.path,
    async run(a) {
      const p = Files.norm(a.path); const txt = await Files.readText(p);
      const n = a.old_string ? txt.split(a.old_string).length - 1 : 0;
      if (!n) throw new Error('Không tìm thấy old_string (phải khớp chính xác, kể cả khoảng trắng). Đọc lại tệp bằng read_file.');
      if (n > 1 && !a.replace_all) throw new Error(`old_string khớp ${n} chỗ. Thêm ngữ cảnh cho duy nhất, hoặc replace_all=true.`);
      const out = a.replace_all ? txt.split(a.old_string).join(a.new_string) : txt.replace(a.old_string, () => a.new_string);
      await Files.write(p, out, 'agent');
      return { success: true, path: p, replacements: a.replace_all ? n : 1 };
    },
  },
  search_files: {
    icon: '🗂️', label: 'Tìm tệp', parallel: true,
    schema: fn('search_files', 'List or search workspace files. target="files": glob on paths (e.g. "*.csv", "site/*"). target="content": regex/text search inside text files, returns path:line: text.', { pattern: { type: 'string', description: 'Glob (files) or regex/text (content). "*" lists everything.' }, target: { type: 'string', enum: ['files', 'content'] }, path: { type: 'string', description: 'Optional folder prefix' } }, ['pattern']),
    brief: (a) => `${a.target || 'files'}: ${a.pattern}`,
    async run(a) {
      const prefix = a.path ? Files.norm(a.path).replace(/\/?$/, '/') : '';
      const list = Files.list(prefix === '/' ? '' : prefix);
      if ((a.target || 'files') === 'files') {
        const re = new RegExp('^' + String(a.pattern || '*').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '§').replace(/\*/g, '[^/]*').replace(/§/g, '.*').replace(/\?/g, '.') + '$', 'i');
        const hits = list.filter((f) => re.test(f.path) || re.test(f.path.split('/').pop()));
        return { count: hits.length, files: hits.slice(0, 200).map((f) => ({ path: f.path, size: fmtSize(f.size), modified: new Date(f.mtime).toLocaleString('vi-VN') })) };
      }
      let re; try { re = new RegExp(a.pattern, 'i'); } catch { re = new RegExp(String(a.pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); }
      const out = [];
      for (const f of list) {
        if (f.binary) continue;
        const lines = (await Files.readText(f.path)).split('\n');
        lines.forEach((l, i) => { if (out.length < 80 && re.test(l)) out.push(`${f.path}:${i + 1}: ${l.slice(0, 240)}`); });
      }
      return { count: out.length, matches: out };
    },
  },
  memory: {
    icon: '🧠', label: 'Bộ nhớ',
    schema: fn('memory', 'Persistent memory loaded into every future session. target="user": durable facts about the user (name, role, preferences, communication style). target="memory": environment facts and standing conventions with no task home. Write declarative facts ("User prefers short answers"), not instructions. Task procedures belong in skills (skill_manage), not here. Hard character budget: when full, replace/consolidate stale entries. Actions: add (content), replace/patch (old_text = unique substring of the entry, content = new text), remove (old_text).', { action: { type: 'string', enum: ['add', 'replace', 'patch', 'remove'] }, target: { type: 'string', enum: ['memory', 'user'] }, content: { type: 'string' }, old_text: { type: 'string' } }, ['action', 'target']),
    brief: (a) => `${a.action} ${a.target}: ${(a.content || a.old_text || '').slice(0, 60)}`,
    async run(a) { const r = Memory.apply(a); if (r.success) Logs.info('memory', `${a.action} → ${a.target}`, a.content || a.old_text); return r; },
  },
  skills_list: {
    icon: '🧩', label: 'Danh sách kỹ năng', parallel: true,
    schema: fn('skills_list', 'List available skills (reusable procedures) with descriptions, optionally filtered by category.', { category: { type: 'string' } }),
    brief: (a) => a.category || 'tất cả',
    async run(a) { const l = Skills.enabled().filter((s) => !a.category || s.category === a.category); return { count: l.length, skills: l.map((s) => ({ name: s.name, category: s.category, description: s.description })) }; },
  },
  skill_view: {
    icon: '📘', label: 'Xem kỹ năng', parallel: true,
    schema: fn('skill_view', 'Load a skill\'s full SKILL.md instructions (or one of its supporting files via file_path). Load the matching skill BEFORE doing a task it covers, then follow it.', { name: { type: 'string' }, file_path: { type: 'string', description: 'Optional supporting file, e.g. references/x.md' } }, ['name']),
    brief: (a) => a.name + (a.file_path ? ' / ' + a.file_path : ''),
    async run(a) {
      const s = Skills.get(a.name); if (!s) throw new Error('Không có kỹ năng ' + a.name + '. Dùng skills_list.');
      Stats.skill(s.name);
      if (a.file_path) return { name: s.name, file: a.file_path, content: truncate(await Skills.loadFile(s, a.file_path), 20000) };
      await Skills.load(s);
      const cliNote = s.source === 'hermes' ? '\n\n[Ghi chú THUDUN-AI: kỹ năng này viết cho bản CLI. Lệnh terminal/curl → dùng web_extract (đọc URL/API) và execute_code (python) thay thế; không có terminal thật.]' : '';
      return { name: s.name, category: s.category, content: truncate(s.content, 24000) + cliNote, files: (s.files || []).map((f) => f.path) };
    },
  },
  skill_manage: {
    icon: '🛠️', label: 'Quản lý kỹ năng',
    schema: fn('skill_manage', 'Create or improve skills (your procedural memory). When you work out a non-trivial workflow, fix a tricky problem, or learn the user\'s preferences for a kind of task, record it as a skill so it is reused next time. create: full SKILL.md with YAML frontmatter (name: lowercase-hyphen, description: when to use) + markdown body (steps, pitfalls, examples). edit: replace whole content. patch: old_string→new_string. write_file: add supporting file. delete.', { action: { type: 'string', enum: ['create', 'edit', 'patch', 'write_file', 'delete'] }, name: { type: 'string' }, category: { type: 'string' }, content: { type: 'string', description: 'Full SKILL.md (create/edit)' }, old_string: { type: 'string' }, new_string: { type: 'string' }, file_path: { type: 'string' }, file_content: { type: 'string' } }, ['action', 'name']),
    brief: (a) => `${a.action} ${a.name}`,
    async run(a, ctx) {
      if (a.action === 'delete' && !(await ctx.approve('Xoá kỹ năng', `Agent muốn xoá kỹ năng "${a.name}".`, 'delete'))) return { success: false, error: 'Người dùng từ chối.' };
      return Skills.manage(a, 'agent');
    },
  },
  session_search: {
    icon: '🕘', label: 'Tìm phiên cũ', parallel: true,
    schema: fn('session_search', 'Search past conversations (all sessions) by keywords. Use when the user references something discussed before, before asking them to repeat it.', { query: { type: 'string' }, limit: { type: 'integer' } }, ['query']),
    brief: (a) => a.query,
    async run(a, ctx) { const r = await Sessions.search(a.query, { limit: a.limit || 6, exclude: ctx.session?.id }); return r.length ? { results: r } : { results: [], note: 'Không thấy trong các phiên trước.' }; },
  },
  todo_list: {
    icon: '✅', label: 'Danh sách việc',
    schema: fn('todo_list', 'Plan and track multi-step work. Write the full list (or merge=true to update items by id). Status: pending | in_progress | completed | cancelled. Keep exactly one item in_progress while working.', { todos: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, content: { type: 'string' }, status: { type: 'string', enum: ['pending', 'in_progress', 'completed', 'cancelled'] } }, required: ['content'] } }, merge: { type: 'boolean' } }, ['todos']),
    brief: (a) => `${(a.todos || []).length} mục`,
    async run(a, ctx) {
      const s = ctx.session; if (!s) return { error: 'Không có phiên' };
      let list = a.merge ? [...(s.todos || [])] : [];
      (a.todos || []).forEach((t, i) => {
        const id = t.id || String(list.length + i + 1);
        const ex = list.find((x) => x.id === id);
        if (ex) Object.assign(ex, { ...t, id }); else list.push({ id, content: t.content || '', status: t.status || 'pending' });
      });
      s.todos = list; ctx.onTodos?.(list);
      const c = (st) => list.filter((x) => x.status === st).length;
      return { total: list.length, completed: c('completed'), in_progress: c('in_progress'), pending: c('pending'), todos: list };
    },
  },
  cronjob_manage: {
    icon: '⏰', label: 'Lịch tự động',
    schema: fn('cronjob_manage', 'Manage scheduled tasks that run the agent automatically (fresh session each run). Schedules: "every 30m", "every 2h", "daily 07:30" / "hằng ngày 07:30", "weekdays 08:00", cron "0 9 * * 1", or one-time "2026-12-31 20:00". deliver: "app" (inbox in app) or "telegram". The prompt must be self-contained. Note: jobs run while the app is open in a browser; missed runs catch up when reopened.', { action: { type: 'string', enum: ['create', 'list', 'update', 'pause', 'resume', 'delete', 'run'] }, job_id: { type: 'string', description: 'id or name (update/pause/resume/delete/run)' }, name: { type: 'string' }, schedule: { type: 'string' }, prompt: { type: 'string' }, deliver: { type: 'string', enum: ['app', 'telegram'] }, skills: { type: 'array', items: { type: 'string' }, description: 'Skills to preload for each run' } }, ['action']),
    brief: (a) => `${a.action} ${a.name || a.job_id || ''} ${a.schedule || ''}`,
    async run(a, ctx) {
      switch (a.action) {
        case 'list': return { jobs: Cron.jobs.map((j) => Cron.view(j)) };
        case 'create':
          if (Settings.v.approval === 'ask' && !(await ctx.approve('Tạo lịch tự động', `"${a.name || ''}" — ${a.schedule}\n${a.prompt}`, 'cron'))) return { success: false, error: 'Người dùng từ chối.' };
          return Cron.create(a);
        case 'update': return Cron.update(a.job_id, a);
        case 'pause': return Cron.update(a.job_id, { enabled: false });
        case 'resume': return Cron.update(a.job_id, { enabled: true });
        case 'delete': return Cron.remove(a.job_id);
        case 'run': { const j = Cron.jobs.find((x) => x.id === a.job_id || x.name === a.job_id); if (!j) return { success: false, error: 'Không có tác vụ' }; CronRunner.runJob(j, 'manual'); return { success: true, message: 'Đã bắt đầu chạy, kết quả vào hộp Kết quả của mục Lịch tự động.' }; }
      }
      return { success: false, error: 'action không hợp lệ' };
    },
  },
  delegate_task: {
    icon: '👥', label: 'Agent con',
    schema: fn('delegate_task', 'Spawn isolated subagents with fresh context to work on tasks in parallel (research, analysis, drafting). Each returns a concise report. Give each a self-contained goal and all needed context (they cannot see this conversation). Use tasks[] for parallel workstreams (max 5).', { goal: { type: 'string' }, context: { type: 'string' }, tasks: { type: 'array', items: { type: 'object', properties: { goal: { type: 'string' }, context: { type: 'string' } }, required: ['goal'] } }, toolsets: { type: 'array', items: { type: 'string', enum: ['web', 'code', 'files', 'skills', 'session_search', 'vision'] } } }),
    brief: (a) => (a.tasks?.length ? `${a.tasks.length} việc song song` : (a.goal || '').slice(0, 80)),
    async run(a, ctx) {
      if ((ctx.depth || 0) >= 1) return { error: 'Agent con không được tạo thêm agent con.' };
      const tasks = (a.tasks?.length ? a.tasks : [{ goal: a.goal, context: a.context }]).filter((t) => t.goal).slice(0, 5);
      if (!tasks.length) return { error: 'Cần goal hoặc tasks' };
      const sets = (a.toolsets?.length ? a.toolsets : ['web', 'code', 'files', 'skills']).filter((t) => Settings.v.toolsets[t]);
      const results = new Array(tasks.length);
      let i = 0;
      const worker = async () => { while (i < tasks.length) { const k = i++; results[k] = await runSubagent(tasks[k], sets, ctx, k + 1); } };
      await Promise.all(Array.from({ length: Math.min(Settings.v.subagentParallel || 3, tasks.length) }, worker));
      return { results };
    },
  },
  image_generate: {
    icon: '🎨', label: 'Tạo ảnh', parallel: true,
    schema: fn('image_generate', 'Generate an image from a text prompt (free Pollinations/Flux). Write a detailed English prompt. Returns a URL; include the returned markdown image in your reply so the user sees it.', { prompt: { type: 'string' }, aspect_ratio: { type: 'string', enum: ['square', 'landscape', 'portrait'] }, seed: { type: 'integer' } }, ['prompt']),
    brief: (a) => a.prompt,
    async run(a) {
      const [w, h] = a.aspect_ratio === 'landscape' ? [1344, 768] : a.aspect_ratio === 'portrait' ? [768, 1344] : [1024, 1024];
      const seed = a.seed ?? Math.floor(Math.random() * 1e9);
      const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(a.prompt)}?width=${w}&height=${h}&seed=${seed}&nologo=true&model=flux`;
      return { url, markdown: `![${a.prompt.slice(0, 80).replace(/[\[\]]/g, '')}](${url})`, note: 'Ảnh tạo khi trình duyệt mở URL (5–20 giây).' };
    },
  },
  text_to_speech: {
    icon: '🔊', label: 'Đọc to',
    schema: fn('text_to_speech', 'Read text aloud to the user with the browser voice (Vietnamese by default).', { text: { type: 'string' }, lang: { type: 'string', description: 'BCP-47, e.g. vi-VN, en-US' } }, ['text']),
    brief: (a) => (a.text || '').slice(0, 80),
    async run(a) { if (!('speechSynthesis' in window)) throw new Error('Trình duyệt không hỗ trợ đọc to'); speak(a.text, a.lang); return { success: true, chars: (a.text || '').length }; },
  },
  vision_analyze: {
    icon: '👁️', label: 'Nhìn ảnh',
    schema: fn('vision_analyze', 'Analyze an image (workspace path or https URL) and answer a question about it. Requires a vision-capable model.', { image: { type: 'string', description: 'Workspace path (e.g. plots/x.png) or URL' }, question: { type: 'string' } }, ['image']),
    brief: (a) => a.image,
    async run(a, ctx) {
      let url = a.image;
      if (!/^https?:|^data:/.test(url)) url = await Files.dataUrl(url);
      const r = await llmCall({ messages: [{ role: 'system', content: 'Describe and analyze images precisely. Answer in the user\'s language (Vietnamese by default).' }, { role: 'user', content: [{ type: 'text', text: a.question || 'Mô tả chi tiết ảnh này.' }, { type: 'image_url', image_url: { url } }] }], signal: ctx.signal, noStream: true, maxTokens: 1500 });
      return { analysis: r.content };
    },
  },
  clarify: {
    icon: '❓', label: 'Hỏi lại', ui: true,
    schema: fn('clarify', 'Ask the user a clarifying question when the request is ambiguous and a wrong guess would be costly. Offer 2-4 short choices when possible (the user can also type their own answer).', { question: { type: 'string' }, choices: { type: 'array', items: { type: 'string' } } }, ['question']),
    brief: (a) => a.question,
    async run(a, ctx) { const ans = await ctx.ask(a.question, a.choices || []); return { answer: ans }; },
  },
  send_message: {
    icon: '✉️', label: 'Gửi Telegram',
    schema: fn('send_message', 'Send a message to the user\'s Telegram via their configured bot (only when the user asked for it or a scheduled task delivers results).', { text: { type: 'string' }, chat_id: { type: 'string', description: 'Optional; default is the home chat' } }, ['text']),
    brief: (a) => (a.text || '').slice(0, 80),
    async run(a, ctx) {
      needServer();
      if (!(await ctx.approve('Gửi tin Telegram', a.text, 'send'))) return { success: false, error: 'Người dùng từ chối gửi.' };
      const j = await apiPost('/api/notify', { text: a.text, chat_id: a.chat_id || Settings.v.telegramChatId || undefined });
      if (!j.ok) throw new Error(j.error?.message || 'Gửi thất bại');
      return { success: true, chat_id: j.chat_id };
    },
  },
};

function activeTools({ exclude = [], only = null } = {}) {
  const names = new Set();
  for (const [k, ts] of Object.entries(TOOLSETS)) {
    if (only ? !only.includes(k) : !Settings.v.toolsets[k]) continue;
    ts.tools.forEach((t) => names.add(t));
  }
  if (!Server.up) { names.delete('web_search'); names.delete('web_extract'); names.delete('send_message'); }
  exclude.forEach((t) => names.delete(t));
  return [...names].filter((n) => TOOLS[n]).map((n) => TOOLS[n].schema);
}

/* ---------------- Đọc to ---------------- */
function speak(text, lang) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const clean = String(text || '').replace(/```[\s\S]*?```/g, ' (đoạn mã) ').replace(/[*#_`>|]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').slice(0, 6000);
  const u = new SpeechSynthesisUtterance(clean);
  u.lang = lang || Settings.v.voiceLang || 'vi-VN';
  const v = speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith(u.lang.slice(0, 2).toLowerCase()));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}
