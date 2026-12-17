/* =====================================================================
   Trang Trò chuyện
   ===================================================================== */
const COMMANDS = [
  ['new', 'Bắt đầu phiên mới'], ['retry', 'Gửi lại tin nhắn cuối'], ['undo', 'Lùi N lượt (mặc định 1)'], ['title', 'Đặt tiêu đề phiên'],
  ['compress', 'Nén ngữ cảnh (giữ N lượt gần nhất)'], ['model', 'Đổi model cho nguồn AI hiện tại'], ['personality', 'Đổi tính cách (none để tắt)'],
  ['goal', 'Đặt mục tiêu thường trực (clear để xoá)'], ['plan', 'Lập kế hoạch, ghi ra plans/…md, chưa thực thi'], ['btw', 'Hỏi nhanh bên lề, không lưu vào ngữ cảnh'],
  ['bg', 'Chạy một yêu cầu trong phiên nền'], ['learn', 'Biến điều bạn mô tả thành kỹ năng mới'], ['refine', 'Tự xem lại phiên này, lưu bài học vào bộ nhớ/kỹ năng'],
  ['search', 'Tìm trong các phiên cũ'], ['skills', 'Mở thư viện kỹ năng'], ['memory', 'Mở bộ nhớ'], ['cron', 'Mở lịch tự động'],
  ['usage', 'Token & ngữ cảnh của phiên'], ['status', 'Trạng thái phiên, model, công cụ'], ['save', 'Xuất phiên ra Markdown'],
  ['voice', 'Bật/tắt tự đọc to câu trả lời'], ['theme', 'Đổi giao diện sáng/tối'], ['stop', 'Dừng agent'], ['help', 'Danh sách lệnh'],
];
const SUGGESTIONS = [
  ['🔎 Nghiên cứu có nguồn', 'Tìm và tóm tắt 5 tin công nghệ AI nổi bật tuần này, kèm nguồn'],
  ['🐍 Phân tích dữ liệu', 'Tạo dữ liệu mẫu doanh thu 12 tháng của một quán cà phê bằng Python, phân tích xu hướng và vẽ biểu đồ'],
  ['⏰ Bản tin tự động', 'Tạo lịch tự động hằng ngày 07:30 gửi tôi bản tin 5 tin công nghệ quan trọng nhất'],
  ['🎨 Tạo ảnh', 'Tạo ảnh minh hoạ: phố cổ Hội An về đêm, đèn lồng, phong cách tranh màu nước'],
  ['🌐 Làm trang web', 'Làm một trang web một tệp: máy tính BMI tiếng Việt, đẹp trên điện thoại'],
  ['🧠 Để tôi nhớ bạn', 'Tôi sẽ giới thiệu bản thân, hãy ghi nhớ những điều quan trọng về tôi'],
];

const Chat = {
  session: null, busy: false, abort: null, queue: [], pending: { images: [], files: [] },
  group: null, parts: null, cards: new Map(), liveAsst: null, waiters: [], rafs: new Map(), slashIdx: 0,

  async open(id) {
    const s = id ? await Sessions.load(id) : null;
    this.session = s || null;
    if (s) LS.set('lastSession', s.id);
    if (Router.cur === 'chat') { this.renderHead(); this.renderList(); this.renderMessages(); this.renderTodos(s?.todos || []); }
  },
  newSession() { if (this.busy) return toast('Agent đang chạy — dừng trước khi mở phiên mới'); this.session = null; LS.del('lastSession'); this.renderHead(); this.renderList(); this.renderMessages(); this.renderTodos([]); $('#input')?.focus(); },
  ensureSession() { if (!this.session) { this.session = Sessions.create(); LS.set('lastSession', this.session.id); this.renderList(); } return this.session; },

  /* ---------- khung trang ---------- */
  mount(el) {
    el.innerHTML = `
      <aside id="sessCol"><div class="head"><button class="btn primary grow" data-act="new">＋ Phiên mới</button><button class="btn ghost icon narrow-only" data-act="sesstoggle" title="Đóng">✕</button></div>
        <div style="padding:8px 10px 0"><input type="search" id="sessFilter" placeholder="Lọc phiên…"></div><div id="sessList"></div></aside>
      <section id="chatCol">
        <div id="chatHead"></div>
        <div id="msgs"></div>
        <div id="todoBox"></div>
        <div id="composer"><div class="inner">
          <div id="slash" class="hidden"></div>
          <div id="pending"></div>
          <div class="box">
            <textarea id="input" rows="1" placeholder="Nhắn THUDUN-AI… (gõ / để xem lệnh)"></textarea>
            <div class="tb">
              <button class="btn ghost icon" data-act="attach" title="Đính kèm ảnh hoặc tệp">📎</button>
              <button class="btn ghost icon ${('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) ? '' : 'hidden'}" data-act="mic" id="micBtn" title="Nói">🎤</button>
              <span class="modelchip" data-act="model" title="Đổi nguồn AI / model">${esc(providerLabel())}</span>
              <span id="queueInfo" class="dim small"></span>
              <span class="sp"></span>
              <button class="btn primary" id="sendBtn" data-act="send">Gửi ➤</button>
            </div>
          </div>
        </div></div>
      </section>`;
    bindActs(el, {
      new: () => this.newSession(),
      attach: () => this.attach(),
      mic: () => this.mic(),
      model: () => Router.go('models'),
      send: () => (this.busy && !$('#input').value.trim() ? this.stop() : this.send($('#input').value)),
      open: (b) => { this.open(b.dataset.id); $('#sessCol').classList.remove('open'); },
      sesstoggle: () => $('#sessCol').classList.toggle('open'),
      navtoggle: () => document.body.classList.toggle('nav-open'),
      rename: async () => { if (!this.session) return; const t = await promptBox('Đổi tiêu đề phiên', this.session.title); if (t?.trim()) { this.session.title = t.trim(); this.session.titled = true; Sessions.save(this.session); this.renderHead(); this.renderList(); } },
      menu: (b) => this.menu(b),
      sugg: (b) => this.send(b.dataset.q),
      rmpend: (b) => { const [k, i] = b.dataset.k.split(':'); this.pending[k].splice(+i, 1); this.renderPending(); },
      retryerr: () => this.command('/retry'),
      gomodels: () => Router.go('models'),
    });
    const inp = $('#input', el);
    inp.addEventListener('input', () => { this.autosize(); this.slash(); });
    inp.addEventListener('keydown', (e) => {
      const sl = $('#slash');
      if (!sl.classList.contains('hidden')) {
        const items = $$('.it', sl);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.slashIdx = (this.slashIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items.forEach((x, i) => x.classList.toggle('on', i === this.slashIdx)); return; }
        if ((e.key === 'Tab' || e.key === 'Enter') && items[this.slashIdx]) { e.preventDefault(); this.pickSlash(items[this.slashIdx].dataset.cmd); return; }
        if (e.key === 'Escape') { sl.classList.add('hidden'); return; }
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); this.send(inp.value); }
    });
    inp.addEventListener('paste', async (e) => {
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) { e.preventDefault(); await this.addFiles(files); }
    });
    $('#msgs', el).addEventListener('dragover', (e) => e.preventDefault());
    $('#msgs', el).addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) this.addFiles([...e.dataTransfer.files]); });
    $('#sessFilter', el).addEventListener('input', () => this.renderList());
    $('#slash', el).addEventListener('mousedown', (e) => { const it = e.target.closest('.it'); if (it) { e.preventDefault(); this.pickSlash(it.dataset.cmd); } });
    this.renderHead(); this.renderList(); this.renderMessages(); this.renderTodos(this.session?.todos || []); this.renderPending(); this.setBusyUI();
  },
  autosize() { const i = $('#input'); if (!i) return; i.style.height = 'auto'; i.style.height = Math.min(i.scrollHeight, 220) + 'px'; },
  renderHead() {
    const h = $('#chatHead'); if (!h) return;
    const s = this.session;
    h.innerHTML = `<button class="btn ghost icon mobile-only" data-act="navtoggle" title="Menu">☰</button><button class="btn ghost icon" data-act="sesstoggle" title="Danh sách phiên" id="sessBtn">🕘</button>
      <div class="ttl" data-act="rename" title="Bấm để đổi tên">${esc(s?.title || 'Cuộc trò chuyện mới')}</div>
      ${s?.goal ? `<span class="badge gold" title="${esc(s.goal)}">🎯 mục tiêu</span>` : ''}
      ${s?.summary ? '<span class="badge teal" title="Phiên đã được nén ngữ cảnh">🗜️</span>' : ''}
      <button class="btn ghost icon" data-act="new" title="Phiên mới">＋</button>
      <button class="btn ghost icon" data-act="menu" title="Thêm">⋯</button>`;
    const chip = $('.modelchip'); if (chip) chip.textContent = providerLabel();
  },
  renderList() {
    const box = $('#sessList'); if (!box) return;
    const q = fold($('#sessFilter')?.value || '');
    const items = Sessions.index.filter((s) => !q || fold(s.title).includes(q));
    if (!items.length) { box.innerHTML = `<div class="empty small">${q ? 'Không khớp' : 'Chưa có phiên nào'}</div>`; return; }
    const now = new Date(); const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const grp = (t) => (t >= d0 ? 'Hôm nay' : t >= d0 - 864e5 ? 'Hôm qua' : t >= d0 - 7 * 864e5 ? '7 ngày qua' : t >= d0 - 30 * 864e5 ? '30 ngày qua' : 'Cũ hơn');
    let last = '', html = '';
    for (const s of items.slice(0, 300)) {
      const g = s.pinned ? 'Đã ghim' : grp(s.updated);
      if (g !== last) { html += `<div class="sess-group">${g}</div>`; last = g; }
      html += `<div class="sess ${this.session?.id === s.id ? 'active' : ''}" data-act="open" data-id="${s.id}"><div class="t">${s.source === 'bg' ? '🌙 ' : ''}${esc(s.title)}</div><div class="m">${s.count || 0} tin · ${fmtTime(s.updated)}</div></div>`;
    }
    box.innerHTML = html;
  },
  async menu(btn) {
    const s = this.session;
    const m = modal({
      title: 'Tuỳ chọn phiên',
      body: `<div class="stack">
        <button class="btn" data-m="goal">🎯 ${s?.goal ? 'Sửa mục tiêu thường trực' : 'Đặt mục tiêu thường trực'}</button>
        <button class="btn" data-m="compress" ${s ? '' : 'disabled'}>🗜️ Nén ngữ cảnh ngay</button>
        <button class="btn" data-m="refine" ${s ? '' : 'disabled'}>🧠 Tự học từ phiên này</button>
        <button class="btn" data-m="md" ${s ? '' : 'disabled'}>⬇️ Xuất Markdown</button>
        <button class="btn" data-m="json" ${s ? '' : 'disabled'}>⬇️ Xuất JSON</button>
        <button class="btn" data-m="pin" ${s ? '' : 'disabled'}>📌 ${Sessions.meta(s?.id)?.pinned ? 'Bỏ ghim' : 'Ghim phiên'}</button>
        <button class="btn danger" data-m="del" ${s ? '' : 'disabled'}>🗑 Xoá phiên</button></div>`,
    });
    m.el.onclick = async (e) => {
      const b = e.target.closest('[data-m]'); if (!b) return; m.close();
      const k = b.dataset.m;
      if (k === 'goal') this.command('/goal ' + ((await promptBox('Mục tiêu thường trực (để trống = xoá)', s?.goal || '', { multiline: true })) ?? (s?.goal || '')) || 'clear');
      if (k === 'compress') this.command('/compress');
      if (k === 'refine') this.command('/refine');
      if (k === 'md') exportSessionMd(s);
      if (k === 'json') download(`${slug(s.title)}.json`, JSON.stringify(s, null, 2), 'application/json');
      if (k === 'pin') { const mm = Sessions.meta(s.id); if (mm) { mm.pinned = !mm.pinned; Sessions.saveIndex(); this.renderList(); } }
      if (k === 'del' && (await confirmBox(`Xoá phiên "${s.title}"?`, { ok: 'Xoá', danger: true }))) { await Sessions.remove(s.id); this.session = null; this.renderHead(); this.renderList(); this.renderMessages(); }
    };
  },

  /* ---------- hiển thị tin nhắn ---------- */
  welcome() {
    const a = activeProvider();
    let warn = '';
    if (a.id === 'server' && !Server.health?.ai?.configured) warn = 'Máy chủ chưa có khóa AI.';
    else if (a.P.keyUrl && !a.key) warn = `Chưa nhập API key cho ${a.P.name}.`;
    else if (!Server.up && Server.checked && a.P.kind === 'proxy') warn = 'Không có máy chủ /api — chọn nguồn Puter.';
    return `<div class="welcome"><div class="logo">☤</div><h2>THUDUN-AI</h2>
      <p>Agent AI tự cải thiện: nhớ bạn qua các phiên, tự tạo kỹ năng từ kinh nghiệm, tìm web, chạy Python, lập lịch tự động.</p>
      ${warn ? `<p><span class="badge bad">⚠ ${esc(warn)}</span> <button class="btn sm" data-act="gomodels">Mở cài đặt Mô hình</button></p>` : `<p class="small dim">Đang dùng: ${esc(providerLabel())}</p>`}
      <div class="sugg">${SUGGESTIONS.map(([t, q]) => `<button data-act="sugg" data-q="${esc(q)}">${t}<small>${esc(q.slice(0, 70))}…</small></button>`).join('')}</div></div>`;
  },
  renderMessages() {
    const box = $('#msgs'); if (!box) return;
    this.cards.clear(); this.group = null;
    const s = this.session;
    if (!s || !s.messages.length) { box.innerHTML = this.welcome(); return; }
    box.innerHTML = '<div class="msg-wrap" id="mwrap"></div>';
    const wrap = $('#mwrap');
    const toolRes = new Map(s.messages.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, m]));
    let group = null, lastAsst = null;
    const closeGroup = () => { if (group && lastAsst) this.metaFor(group, lastAsst); group = null; lastAsst = null; };
    for (const m of s.messages) {
      if (m.role === 'user') { closeGroup(); wrap.appendChild(this.userEl(m)); }
      else if (m.role === 'assistant') {
        if (!group) { group = this.groupEl(); wrap.appendChild(group); }
        this.appendAssistant(group, m, toolRes);
        lastAsst = m;
      } else if (m.role === 'notice' || m.role === 'side') {
        if (m.role === 'side') { closeGroup(); wrap.appendChild(this.sideEl(m)); }
        else { const d = document.createElement('div'); d.className = 'notice'; d.innerHTML = `<span>${esc(m.content)}</span>${m.kind === 'error' ? ' <button class="btn sm" data-act="retryerr">↻ Thử lại</button>' : ''}`; (group ? group.querySelector('.body') : wrap).appendChild(d); }
      }
    }
    closeGroup();
    this.scroll(true);
  },
  userEl(m) {
    const d = document.createElement('div'); d.className = 'msg user'; d.dataset.id = m.id;
    const atts = [...(m.images || []).map((im) => `<img src="${im.data}" alt="${esc(im.name || 'ảnh')}">`), ...(m.files || []).map((f) => `<span class="fileatt">📄 ${esc(f)}</span>`)].join('');
    d.innerHTML = `<div class="av">${esc((Memory.d.user[0]?.text || 'B').trim()[0] || 'B').toUpperCase()}</div><div class="body">${atts ? `<div class="atts">${atts}</div>` : ''}<div class="bubble">${esc(m.display || m.content)}</div>
      <div class="meta" style="justify-content:flex-end">${fmtTime(m.ts)}<span class="acts"><button title="Sao chép" data-c="copy">⧉</button><button title="Sửa & gửi lại" data-c="edit">✎</button></span></div></div>`;
    d.querySelector('.acts').onclick = (e) => {
      const c = e.target.closest('button')?.dataset.c;
      if (c === 'copy') navigator.clipboard.writeText(m.content).then(() => toast('Đã chép'));
      if (c === 'edit') this.editFrom(m);
    };
    return d;
  },
  sideEl(m) {
    const d = document.createElement('div'); d.className = 'msg assistant';
    d.innerHTML = `<div class="av" style="background:var(--teal-soft);color:var(--teal)">?</div><div class="body" style="border:1px dashed var(--border2);border-radius:12px;padding:8px 12px"><div class="small dim">Hỏi nhanh bên lề (không lưu vào ngữ cảnh): ${esc(m.q || '')}</div><div class="md">${renderMd(m.content)}</div></div>`;
    enhanceMd(d); return d;
  },
  groupEl() {
    const g = document.createElement('div'); g.className = 'msg assistant';
    g.innerHTML = '<div class="av">☤</div><div class="body"></div>';
    return g;
  },
  appendAssistant(group, m, toolRes) {
    const body = group.querySelector('.body');
    const part = document.createElement('div'); part.dataset.mid = m.id;
    if (m.reasoning && Settings.v.showReasoning) part.insertAdjacentHTML('beforeend', `<details class="reason"><summary>💭 Suy luận</summary><div class="reasoning">${esc(m.reasoning)}</div></details>`);
    const md = document.createElement('div'); md.className = 'md';
    if (m.content) { md.innerHTML = renderMd(m.content); enhanceMd(md); }
    part.appendChild(md);
    if (m.tool_calls?.length) {
      const tl = document.createElement('div'); tl.className = 'tools';
      for (const c of m.tool_calls) { const card = this.toolCard(c); tl.appendChild(card); const r = toolRes?.get(c.id); if (r) this.fillCard(card, c, r); else if (toolRes) this.markCard(card, 'stopped'); }
      part.appendChild(tl);
    }
    body.appendChild(part);
    return part;
  },
  metaFor(group, m) {
    const body = group.querySelector('.body');
    body.querySelector(':scope > .meta')?.remove();
    const u = m.meta?.usage;
    const meta = document.createElement('div'); meta.className = 'meta';
    meta.innerHTML = `${fmtTime(m.ts)}${m.meta?.model ? ` · ${esc(m.meta.model)}` : ''}${u ? ` · ${fmtNum((u.prompt_tokens || 0) + (u.completion_tokens || 0))} tok` : ''}${m.meta?.ms ? ` · ${(m.meta.ms / 1000).toFixed(1)}s` : ''}
      <span class="acts"><button title="Sao chép" data-c="copy">⧉</button><button title="Đọc to" data-c="speak">🔊</button><button title="Tạo lại" data-c="retry">↻</button></span>`;
    meta.querySelector('.acts').onclick = (e) => {
      const c = e.target.closest('button')?.dataset.c;
      const text = [...group.querySelectorAll('.md')].map((x) => x.innerText).join('\n\n').trim();
      if (c === 'copy') navigator.clipboard.writeText(text).then(() => toast('Đã chép'));
      if (c === 'speak') speak(text);
      if (c === 'retry') this.command('/retry');
    };
    body.appendChild(meta);
  },
  toolCard(c) {
    const T = TOOLS[c.function.name] || {};
    const args = safeJSON(c.function.arguments, {}) || {};
    let brief = ''; try { brief = T.brief ? String(T.brief(args) ?? '') : ''; } catch {}
    const d = document.createElement('details'); d.className = 'tool'; d.dataset.cid = c.id;
    d.innerHTML = `<summary><span>${T.icon || '🔧'}</span><span class="tn">${esc(T.label || c.function.name)}</span><span class="ta">${esc(brief)}</span><span class="ts"><span class="spin"></span></span></summary>
      <div class="tb"><div class="prog small dim"></div><div class="small dim">Tham số</div><pre>${esc(JSON.stringify(args, null, 2))}</pre><div class="res"></div></div>`;
    this.cards.set(c.id, d);
    return d;
  },
  markCard(card, st, ms) { const s = card.querySelector('.ts'); if (!s) return; s.innerHTML = st === 'ok' ? `<span style="color:var(--ok)">✓</span> <span class="dim">${ms != null ? (ms / 1000).toFixed(1) + 's' : ''}</span>` : st === 'stopped' ? '<span class="dim">⏹</span>' : '<span style="color:var(--danger)">✗</span>'; },
  async fillCard(card, c, msg) {
    this.markCard(card, msg.ok === false ? 'bad' : 'ok', msg.ms);
    const res = card.querySelector('.res');
    const data = safeJSON(msg.content, null);
    let html = `<div class="small dim">Kết quả</div><pre>${esc(truncate(data ? JSON.stringify(data, null, 2) : msg.content, 5000))}</pre>`;
    const name = c.function.name;
    if (name === 'image_generate' && data?.url) html = `<img src="${esc(data.url)}" alt="ảnh" loading="lazy">` + html;
    if (name === 'execute_code' && data) {
      html = `${data.stdout ? `<div class="small dim">Đầu ra</div><pre>${esc(data.stdout)}</pre>` : ''}${data.result != null ? `<pre>→ ${esc(data.result)}</pre>` : ''}${data.stderr ? `<div class="small" style="color:var(--danger)">Lỗi / cảnh báo</div><pre>${esc(data.stderr)}</pre>` : ''}${data.files_written?.length ? `<div class="small dim">Tệp: ${data.files_written.map(esc).join(', ')}</div>` : ''}`;
      res.innerHTML = html;
      for (const p of data.images || []) { if (Files.index[p]) { const img = document.createElement('img'); img.src = await Files.dataUrl(p).catch(() => ''); res.appendChild(img); card.open = true; } }
      return;
    }
    if (name === 'web_search' && data?.results) html = `<div class="small dim">${data.results.length} kết quả · ${esc(data.engine || '')}</div>` + data.results.map((r) => `<div class="small"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title || r.url)}</a><div class="dim">${esc((r.snippet || '').slice(0, 160))}</div></div>`).join('');
    if (name === 'delegate_task' && data?.results) html = data.results.map((r, i) => `<div class="small"><b>#${i + 1} ${esc(r.task?.slice?.(0, 90) || '')}</b> <span class="badge ${r.status === 'done' ? 'ok' : 'bad'}">${r.status}</span></div><div class="md small">${renderMd(r.report || r.error || '')}</div>`).join('<hr>');
    res.innerHTML = html;
  },

  /* ---------- sự kiện từ agent (luồng trực tiếp) ---------- */
  startLive() {
    const wrap = $('#mwrap') || (() => { $('#msgs').innerHTML = '<div class="msg-wrap" id="mwrap"></div>'; return $('#mwrap'); })();
    this.group = this.groupEl(); wrap.appendChild(this.group);
    this.group.querySelector('.body').innerHTML = '<div class="md"><span class="dim small"><span class="spin"></span> Đang nghĩ…</span></div>';
    this.scroll(true);
  },
  onEvent(e) {
    if (!this.group || !document.contains(this.group)) return;
    const body = this.group.querySelector('.body');
    if (e.type === 'assistant_start') {
      body.querySelector(':scope > .md .spin')?.closest('.md')?.remove();
      this.liveAsst = e.msg;
      this.parts = this.appendAssistant(this.group, e.msg, null);
      this.parts.querySelector('.md').innerHTML = '<span class="cursor"></span>';
    } else if (e.type === 'delta') {
      if (this.rafs.has('d')) return;
      this.rafs.set('d', requestAnimationFrame(() => {
        this.rafs.delete('d');
        if (!this.parts) return;
        const md = this.parts.querySelector('.md');
        md.innerHTML = renderMd(e.msg.content || '') ; md.classList.add('cursor');
        if (e.msg.reasoning && Settings.v.showReasoning) {
          let r = this.parts.querySelector('.reasoning');
          if (!r) { this.parts.insertAdjacentHTML('afterbegin', '<details class="reason" open><summary>💭 Suy luận</summary><div class="reasoning"></div></details>'); r = this.parts.querySelector('.reasoning'); }
          r.textContent = e.msg.reasoning; r.scrollTop = r.scrollHeight;
        }
        this.scroll();
      }));
    } else if (e.type === 'assistant_done') {
      cancelAnimationFrame(this.rafs.get('d')); this.rafs.delete('d');
      const old = this.parts; const p = this.appendAssistant(this.group, e.msg, null);
      old.replaceWith(p); this.parts = p;
      if (!e.msg.content && !e.msg.tool_calls?.length) p.querySelector('.md').innerHTML = '<span class="dim small">(model không trả nội dung)</span>';
      this.scroll();
    } else if (e.type === 'tool_progress') {
      const card = this.cards.get(e.call.id); if (card) { const pr = card.querySelector('.prog'); pr.textContent = (pr.textContent ? pr.textContent + '\n' : '') + e.text; pr.style.whiteSpace = 'pre-wrap'; card.querySelector('.ta').textContent = e.text; }
    } else if (e.type === 'tool_end') {
      const card = this.cards.get(e.call.id); if (card) this.fillCard(card, e.call, e.msg);
      this.scroll();
    }
  },
  scroll(force = false) {
    const b = $('#msgs'); if (!b) return;
    const near = b.scrollHeight - b.scrollTop - b.clientHeight < 180;
    if (force || near) b.scrollTop = b.scrollHeight;
  },
  renderTodos(list) {
    const box = $('#todoBox'); if (!box) return;
    if (!list?.length || list.every((t) => t.status === 'completed' || t.status === 'cancelled') && !this.busy) { box.innerHTML = ''; return; }
    const ic = { pending: '○', in_progress: '◐', completed: '●', cancelled: '⊘' };
    const done = list.filter((t) => t.status === 'completed').length;
    box.innerHTML = `<details class="todo" open><summary class="small"><b>Kế hoạch</b> · ${done}/${list.length} xong</summary><ul>${list.map((t) => `<li style="${t.status === 'completed' ? 'color:var(--dim);text-decoration:line-through' : t.status === 'in_progress' ? 'color:var(--accent)' : ''}">${ic[t.status] || '○'} ${esc(t.content)}</li>`).join('')}</ul></details>`;
  },

  /* ---------- hỏi lại & xin phép (UI chờ người dùng) ---------- */
  ask(question, choices = []) {
    return new Promise((resolve) => {
      const body = this.group?.querySelector('.body') || $('#mwrap');
      const d = document.createElement('div'); d.className = 'ask';
      d.innerHTML = `<div class="q">❓ ${esc(question)}</div><div class="chips">${choices.map((c, i) => `<button class="btn sm" data-i="${i}">${esc(c)}</button>`).join('')}</div>
        <div class="row"><input type="text" placeholder="Hoặc tự trả lời…" class="grow"><button class="btn primary sm" data-ok>Trả lời</button></div>`;
      body.appendChild(d); this.scroll(true);
      const finish = (ans) => { d.innerHTML = `<div class="q">❓ ${esc(question)}</div><div class="small">➜ ${esc(ans)}</div>`; this.waiters = this.waiters.filter((w) => w !== waiter); resolve(ans); };
      const waiter = { kind: 'ask', finish };
      this.waiters.push(waiter);
      d.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => finish(choices[+b.dataset.i])));
      const inp = d.querySelector('input');
      d.querySelector('[data-ok]').onclick = () => inp.value.trim() && finish(inp.value.trim());
      inp.onkeydown = (e) => { if (e.key === 'Enter' && inp.value.trim()) finish(inp.value.trim()); };
      setTimeout(() => inp.focus(), 50);
    });
  },
  approve(title, detail, kind) {
    const mode = Settings.v.approval;
    if (mode === 'yolo' || (mode === 'smart' && !['send', 'delete'].includes(kind))) return Promise.resolve(true);
    return new Promise((resolve) => {
      const body = this.group?.querySelector('.body') || $('#mwrap');
      const d = document.createElement('div'); d.className = 'ask';
      d.innerHTML = `<div class="q">🔐 ${esc(title)}</div><pre style="white-space:pre-wrap;margin:0 0 8px;font-size:13px">${esc(truncate(detail, 1500))}</pre><div class="row"><button class="btn primary sm" data-y>Cho phép</button><button class="btn sm" data-n>Từ chối</button></div>`;
      body.appendChild(d); this.scroll(true);
      const fin = (ok) => { d.innerHTML = `<div class="small">🔐 ${esc(title)}: <b>${ok ? 'đã cho phép' : 'đã từ chối'}</b></div>`; this.waiters = this.waiters.filter((w) => w !== waiter); resolve(ok); };
      const waiter = { kind: 'approve', finish: (t) => fin(/^(y|yes|có|ok|đồng ý|cho phép)/i.test(t)) };
      this.waiters.push(waiter);
      d.querySelector('[data-y]').onclick = () => fin(true);
      d.querySelector('[data-n]').onclick = () => fin(false);
    });
  },

  /* ---------- đính kèm, giọng nói ---------- */
  async attach() { const fs = await pickFiles(); if (fs.length) this.addFiles(fs); },
  async addFiles(files) {
    for (const f of files) {
      if (f.type.startsWith('image/') && f.size < 25e6) {
        const data = await shrinkImage(f);
        if (data) this.pending.images.push({ name: f.name, data });
      } else {
        if (f.size > 30e6) { toast(`${f.name} quá lớn (>30MB)`, 'bad'); continue; }
        const path = 'uploads/' + f.name.replace(/[^\w.\-À-ỹ ]+/g, '_');
        await Files.write(path, Files.isText(path) ? await readAsText(f) : await readAsBuf(f));
        this.pending.files.push(path);
      }
    }
    this.renderPending();
  },
  renderPending() {
    const p = $('#pending'); if (!p) return;
    p.innerHTML = [...this.pending.images.map((im, i) => `<span class="pa"><img src="${im.data}" alt=""><button class="x" data-act="rmpend" data-k="images:${i}">✕</button></span>`), ...this.pending.files.map((f, i) => `<span class="pa"><span class="pf">📄 ${esc(f)}</span><button class="x" data-act="rmpend" data-k="files:${i}">✕</button></span>`)].join('');
  },
  mic() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return;
    if (this.rec) { this.rec.stop(); return; }
    const r = new SR(); r.lang = Settings.v.voiceLang || 'vi-VN'; r.interimResults = true; r.continuous = false;
    const inp = $('#input'); const base = inp.value ? inp.value + ' ' : '';
    r.onresult = (e) => { inp.value = base + [...e.results].map((x) => x[0].transcript).join(''); this.autosize(); };
    r.onend = () => { this.rec = null; $('#micBtn')?.classList.remove('primary'); };
    r.onerror = (e) => toast('Micro: ' + e.error, 'bad');
    this.rec = r; r.start(); $('#micBtn')?.classList.add('primary');
  },

  /* ---------- lệnh / ---------- */
  slash() {
    const v = $('#input').value; const sl = $('#slash');
    if (!v.startsWith('/') || v.includes(' ') || v.includes('\n')) { sl.classList.add('hidden'); return; }
    const q = v.slice(1).toLowerCase();
    const items = [...COMMANDS.map(([c, d]) => [c, d]), ...Skills.enabled().map((s) => [s.name, '🧩 ' + s.description])].filter(([c]) => c.toLowerCase().includes(q)).slice(0, 40);
    if (!items.length) { sl.classList.add('hidden'); return; }
    this.slashIdx = 0;
    sl.innerHTML = items.map(([c, d], i) => `<div class="it ${i === 0 ? 'on' : ''}" data-cmd="${esc(c)}"><b>/${esc(c)}</b><span>${esc(d)}</span></div>`).join('');
    sl.classList.remove('hidden');
  },
  pickSlash(cmd) { const i = $('#input'); i.value = '/' + cmd + ' '; $('#slash').classList.add('hidden'); i.focus(); this.autosize(); },
  note(text, kind) {
    const s = this.ensureSession();
    s.messages.push({ id: uid('m_'), role: 'notice', local: true, content: text, kind, ts: Date.now() });
    Sessions.save(s); this.renderMessages();
  },
  async command(raw) {
    const m = raw.trim().match(/^\/([\w.-]+)\s*([\s\S]*)$/); if (!m) return false;
    const [, cmd, arg] = m; const s = this.session; const a = arg.trim();
    const clearInput = () => { const i = $('#input'); if (i) { i.value = ''; this.autosize(); } };
    switch (cmd) {
      case 'new': case 'clear': clearInput(); this.newSession(); return true;
      case 'help': clearInput(); this.note('Lệnh: ' + COMMANDS.map(([c, d]) => `/${c} — ${d}`).join(' · ') + ' · /<tên-kỹ-năng> — dùng kỹ năng'); return true;
      case 'stop': clearInput(); this.stop(); return true;
      case 'retry': {
        clearInput(); if (!s || this.busy) return true;
        const li = s.messages.map((x) => x.role).lastIndexOf('user'); if (li < 0) return true;
        s.messages.splice(li + 1); Sessions.save(s); this.renderMessages(); this.runTurn(); return true;
      }
      case 'undo': {
        clearInput(); if (!s || this.busy) return true;
        let n = Math.max(1, parseInt(a) || 1), idx = s.messages.length, lastText = '';
        while (n-- > 0) { const li = s.messages.slice(0, idx).map((x) => x.role).lastIndexOf('user'); if (li < 0) break; idx = li; lastText = s.messages[li].content; }
        s.messages.splice(idx); if ((s.compressedUpto || 0) > idx) { s.compressedUpto = 0; s.summary = ''; }
        Sessions.save(s); this.renderMessages(); $('#input').value = lastText; this.autosize(); return true;
      }
      case 'title': clearInput(); if (s && a) { s.title = a; s.titled = true; Sessions.save(s); this.renderHead(); this.renderList(); } return true;
      case 'compress': {
        clearInput(); if (!s) return true;
        toast('Đang nén ngữ cảnh…');
        try { const ok = await compressSession(s, { force: true, keepTurns: parseInt(a) || 2 }); if (!ok) toast('Chưa đủ nội dung để nén'); this.renderMessages(); this.renderHead(); } catch (e) { toast('Nén lỗi: ' + e.message, 'bad'); }
        return true;
      }
      case 'model': {
        clearInput(); const ap = activeProvider();
        if (!a) { Router.go('models'); return true; }
        Settings.v.models[ap.id] = a; Settings.save(); this.renderHead(); this.note(`Model của ${ap.P.name} → ${a}`); return true;
      }
      case 'personality': {
        clearInput();
        const all = { ...PERSONALITIES, ...Settings.v.customPersonalities };
        if (!a) { this.note('Tính cách: none, ' + Object.keys(all).join(', ') + ` (đang dùng: ${Settings.v.personality || 'none'})`); return true; }
        if (a === 'none') { Settings.set('personality', ''); this.note('Đã tắt tính cách'); return true; }
        if (!all[a]) { this.note('Không có tính cách ' + a); return true; }
        Settings.set('personality', a); this.note('Tính cách → ' + a); return true;
      }
      case 'goal': {
        clearInput(); const ss = this.ensureSession();
        if (!a || a === 'clear') { ss.goal = ''; this.note('Đã xoá mục tiêu thường trực'); }
        else { ss.goal = a; this.note('🎯 Mục tiêu thường trực: ' + a); }
        Sessions.save(ss); this.renderHead(); return true;
      }
      case 'plan': if (!a) return true; clearInput(); this.send(`Lập kế hoạch triển khai chi tiết (markdown) cho việc sau — CHƯA thực thi: chỉ được dùng công cụ để đọc/tìm hiểu, rồi ghi kế hoạch vào plans/${slug(a).slice(0, 40)}.md bằng write_file và tóm tắt ngắn cho tôi.\n\nViệc: ${a}`, { raw: true }); return true;
      case 'learn': clearInput(); this.send(`/learn — Hãy biến điều sau thành một kỹ năng tái sử dụng (skill_manage action=create). Thu thập nguồn bằng công cụ nếu cần (web_extract với URL, read_file với tệp, hoặc lấy từ hội thoại vừa rồi nếu tôi nói "điều vừa làm").\n\n${SKILL_STANDARDS}\n\nNội dung cần học: ${a || 'điều chúng ta vừa làm trong phiên này'}`, { raw: true }); return true;
      case 'btw': {
        clearInput(); if (!a) return true;
        const ss = this.ensureSession();
        const side = { id: uid('m_'), role: 'side', local: true, q: a, content: '…', ts: Date.now() };
        ss.messages.push(side); this.renderMessages();
        try {
          const r = await llmCall({ messages: [{ role: 'system', content: buildSystemPrompt({ session: ss }) + '\n\nĐây là câu hỏi nhanh bên lề, trả lời ngắn gọn, không dùng công cụ.' }, ...buildContext(ss), { role: 'user', content: a }], noStream: true });
          side.content = r.content || '(trống)';
        } catch (e) { side.content = 'Lỗi: ' + e.message; }
        Sessions.save(ss); this.renderMessages(); return true;
      }
      case 'bg': { clearInput(); if (a) runBackground(a); return true; }
      case 'refine': {
        clearInput(); if (!s) return true;
        toast('🧠 Đang tự xem lại phiên…');
        try { const r = await refineSession(s); this.note(r.saved?.length ? '🧠 Đã học: ' + r.saved.join('; ') : '🧠 ' + (r.note || 'Không có gì mới đáng lưu.')); } catch (e) { toast('Tự học lỗi: ' + e.message, 'bad'); }
        return true;
      }
      case 'search': {
        clearInput(); if (!a) return true;
        const r = await Sessions.search(a, { limit: 8 });
        this.note(r.length ? `🔎 "${a}": ` + r.map((x) => `${x.title} (${x.date})`).join(' · ') : `🔎 Không thấy "${a}" trong các phiên.`); return true;
      }
      case 'skills': clearInput(); Router.go('skills'); return true;
      case 'memory': clearInput(); Router.go('memory'); return true;
      case 'cron': clearInput(); Router.go('cron'); return true;
      case 'usage': case 'status': {
        clearInput(); const ss = this.session; const ap = activeProvider();
        const ct = ss ? contextTokens(ss) : 0; const d = Stats.day();
        this.note(`📊 ${ap.P.name} · ${ap.model || '?'} · ngữ cảnh ~${fmtNum(ct)}/${fmtNum(Settings.v.contextWindow)} token (${Math.round((ct / Settings.v.contextWindow) * 100)}%) · phiên dùng ${fmtNum(ss?.tokens || 0)} token · hôm nay ${fmtNum(d.prompt + d.completion)} token, ${d.toolCalls} lần gọi công cụ · công cụ bật: ${activeTools().length} · kỹ năng bật: ${Skills.enabled().length}`);
        return true;
      }
      case 'save': clearInput(); if (s) exportSessionMd(s); return true;
      case 'voice': clearInput(); Settings.set('ttsAuto', !Settings.v.ttsAuto); toast('Tự đọc to: ' + (Settings.v.ttsAuto ? 'bật' : 'tắt')); return true;
      case 'theme': clearInput(); Settings.set('theme', Settings.v.theme === 'dark' ? 'light' : 'dark'); document.documentElement.dataset.theme = Settings.v.theme; return true;
    }
    const sk = Skills.get(cmd);
    if (sk) {
      clearInput(); Stats.skill(sk.name);
      try { await Skills.load(sk); } catch (e) { toast(e.message, 'bad'); return true; }
      this.send(`[Người dùng kích hoạt kỹ năng "${sk.name}". Làm theo hướng dẫn của kỹ năng.]\n\n${sk.content}${sk.source === 'hermes' ? '\n\n[Kỹ năng viết cho bản CLI: thay lệnh terminal/curl bằng web_extract và execute_code.]' : ''}\n\n---\nYêu cầu: ${a || '(hỏi tôi cần gì)'}`, { raw: true, display: `/${sk.name} ${a}`.trim() });
      return true;
    }
    return false;
  },

  /* ---------- gửi & chạy lượt ---------- */
  async send(text, opts = {}) {
    text = String(text || '').trim();
    const hasAtt = this.pending.images.length || this.pending.files.length;
    if (!text && !hasAtt) return;
    if (this.waiters.length && !opts.raw) { const w = this.waiters[0]; $('#input').value = ''; w.finish(text); return; }
    if (text.startsWith('/') && !opts.raw) { if (await this.command(text)) return; }
    if (this.busy) { this.queue.push({ text, opts, images: this.pending.images, files: this.pending.files }); this.pending = { images: [], files: [] }; this.renderPending(); $('#input').value = ''; this.autosize(); this.setBusyUI(); toast('Đã xếp hàng — sẽ gửi khi agent xong'); return; }
    const s = this.ensureSession();
    const m = { id: uid('m_'), role: 'user', content: text, ts: Date.now() };
    const imgs = opts.images || this.pending.images, files = opts.files || this.pending.files;
    if (imgs.length) m.images = imgs;
    if (files.length) m.files = files;
    if (opts.display) { m.display = opts.display; }
    s.messages.push(m);
    this.pending = { images: [], files: [] }; this.renderPending();
    const inp = $('#input'); if (inp && !opts.keepInput) { inp.value = ''; this.autosize(); }
    Sessions.save(s);
    if (!$('#mwrap')) this.renderMessages(); else { $('#mwrap').appendChild(this.userEl(opts.display ? { ...m, content: opts.display } : m)); this.scroll(true); }
    this.renderList();
    await this.runTurn();
  },
  setBusyUI() {
    const b = $('#sendBtn'); if (!b) return;
    b.textContent = this.busy ? '⏹ Dừng' : 'Gửi ➤';
    b.classList.toggle('danger', this.busy); b.classList.toggle('primary', !this.busy);
    const q = $('#queueInfo'); if (q) q.textContent = this.queue.length ? `${this.queue.length} đang chờ` : '';
  },
  stop() { if (this.abort) { this.abort.abort(); toast('Đang dừng…'); } this.waiters.forEach((w) => w.finish('(người dùng đã dừng)')); speechSynthesis?.cancel?.(); },
  async runTurn() {
    const s = this.session; if (!s) return;
    this.busy = true; this.abort = new AbortController(); this.setBusyUI();
    const signal = this.abort.signal; const S = Settings.v;
    this.startLive();
    let result = null;
    try {
      if (!Server.checked) await Server.check();
      try { if (await compressSession(s)) { this.renderMessages(); this.startLive(); } } catch (e) { Logs.warn('compress', 'Nén tự động lỗi: ' + e.message); }
      const tools = activeTools();
      const work = [{ role: 'system', content: buildSystemPrompt({ session: s, tools }) }, ...buildContext(s)];
      const ctx = { session: s, depth: 0, allowed: new Set(tools.map((t) => t.function.name)), ask: (q, c) => this.ask(q, c), approve: (t, d, k) => this.approve(t, d, k), onTodos: (l) => { this.renderTodos(l); Sessions.save(s); } };
      result = await agentLoop({ session: s, work, tools, ctx, maxIter: S.maxIterations, signal, onEvent: (e) => this.onEvent(e) });
      Stats.turn();
      if (S.ttsAuto && result.final) speak(result.final);
    } catch (e) {
      const live = this.liveAsst;
      if (live && !s.messages.includes(live) && live.content) { live.meta = { ...(live.meta || {}), stopped: true }; s.messages.push(live); }
      if (e.name === 'AbortError') s.messages.push({ id: uid('m_'), role: 'notice', local: true, content: '⏹ Đã dừng', ts: Date.now() });
      else {
        Logs.error('agent', e.message);
        let hint = '';
        if (e.status === 401) hint = ' — kiểm tra API key / mật khẩu truy cập ở mục Mô hình.';
        else if (e.status === 429) hint = ' — nhà cung cấp giới hạn lượt, đợi một lát hoặc đổi model.';
        else if (/puter/i.test(e.message)) hint = ' — thử đăng nhập lại Puter hoặc đổi nguồn AI.';
        s.messages.push({ id: uid('m_'), role: 'notice', kind: 'error', local: true, content: '⚠ ' + e.message + hint, ts: Date.now() });
      }
    } finally {
      this.busy = false; this.abort = null; this.liveAsst = null; this.waiters = [];
      Sessions.save(s, true);
      if (this.session === s && Router.cur === 'chat') { this.renderMessages(); this.renderTodos(s.todos); this.renderHead(); this.renderList(); }
      this.setBusyUI();
    }
    if (result) {
      if (!s.titled) autoTitle(s).then(() => { if (this.session === s) { this.renderHead(); this.renderList(); } });
      s.turnsSinceLearn = (s.turnsSinceLearn || 0) + 1;
      if (S.autoLearn && (result.toolCount >= 5 || s.turnsSinceLearn >= (S.learnEvery || 8))) { s.turnsSinceLearn = 0; this.learnBg(s); }
    }
    const next = this.queue.shift();
    if (next) { this.setBusyUI(); this.send(next.text, { ...next.opts, images: next.images, files: next.files, keepInput: true }); }
  },
  async learnBg(s) {
    const q = $('#queueInfo'); if (q) q.textContent = '🧠 đang tự học…';
    try {
      const r = await refineSession(s);
      if (r.saved?.length) { s.messages.push({ id: uid('m_'), role: 'notice', local: true, content: '🧠 Đã học: ' + r.saved.join('; '), ts: Date.now() }); Sessions.save(s); if (this.session === s && !this.busy) this.renderMessages(); }
    } catch (e) { Logs.warn('learn', 'Tự học lỗi: ' + e.message); }
    if (q) q.textContent = '';
  },
  editFrom(m) {
    const s = this.session; if (!s || this.busy) return;
    const i = s.messages.indexOf(m); if (i < 0) return;
    s.messages.splice(i); if ((s.compressedUpto || 0) > i) { s.compressedUpto = 0; s.summary = ''; }
    Sessions.save(s); this.renderMessages();
    const inp = $('#input'); inp.value = m.content; this.autosize(); inp.focus();
  },
};

function slug(s) { return fold(s || 'phien').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'phien'; }
function exportSessionMd(s) {
  const lines = [`# ${s.title}`, `_${new Date(s.created).toLocaleString('vi-VN')} · THUDUN-AI_`, ''];
  for (const m of s.messages) {
    if (m.role === 'user') lines.push(`## 🧑 Bạn\n\n${m.display || m.content}\n`);
    else if (m.role === 'assistant') { if (m.content) lines.push(`## ☤ THUDUN-AI\n\n${m.content}\n`); (m.tool_calls || []).forEach((c) => lines.push(`> 🔧 ${c.function.name} \`${String(c.function.arguments).slice(0, 200)}\``)); }
    else if (m.role === 'notice') lines.push(`> ${m.content}\n`);
  }
  download(`${slug(s.title)}.md`, lines.join('\n'), 'text/markdown');
}
async function runBackground(prompt) {
  const s = Sessions.create({ title: '🌙 ' + prompt.slice(0, 50), source: 'bg' });
  s.titled = true;
  s.messages.push({ id: uid('m_'), role: 'user', content: prompt, ts: Date.now() });
  Sessions.save(s);
  toast('🌙 Đã chạy nền: ' + prompt.slice(0, 40));
  const tools = activeTools({ exclude: ['clarify'] });
  const work = [{ role: 'system', content: buildSystemPrompt({ session: s, tools }) + '\n\nĐây là phiên chạy nền: không hỏi lại người dùng, tự quyết định hợp lý.' }, ...buildContext(s)];
  try {
    await agentLoop({ session: s, work, tools, ctx: headlessCtx({ session: s, allowed: new Set(tools.map((t) => t.function.name)) }), maxIter: Settings.v.maxIterations });
    toast('🌙 Phiên nền xong: ' + s.title, 'ok');
  } catch (e) { s.messages.push({ id: uid('m_'), role: 'notice', local: true, kind: 'error', content: '⚠ ' + e.message, ts: Date.now() }); toast('🌙 Phiên nền lỗi', 'bad'); }
  Sessions.save(s, true);
  if (Chat.session?.id === s.id && Router.cur === 'chat') Chat.renderMessages();
}

Pages.chat = async (el, id) => {
  if (id && id !== Chat.session?.id) await Chat.open(id);
  else if (!Chat.session && !id) { const last = LS.get('lastSession'); if (last && Sessions.meta(last)) await Chat.open(last); }
  Chat.mount(el);
  if (Chat.busy) { Chat.renderMessages(); Chat.startLive(); }
  setTimeout(() => { if (!matchMedia('(pointer:coarse)').matches) $('#input')?.focus(); }, 50);
};
