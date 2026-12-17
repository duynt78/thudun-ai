/* =====================================================================
   Giao diện: tiện ích chung, điều hướng
   ===================================================================== */
function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + kind; t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 300); }, kind === 'bad' ? 6000 : 3200);
}
function modal({ title = '', body = '', foot = '', wide = false, onClose } = {}) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true"><div class="mh"><h3>${title}</h3><button class="btn ghost icon" data-x aria-label="Đóng">✕</button></div><div class="mb">${body}</div>${foot ? `<div class="mf">${foot}</div>` : ''}</div>`;
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
  bg.querySelector('[data-x]').onclick = close;
  document.addEventListener('keydown', onKey);
  document.body.appendChild(bg);
  return { el: bg.querySelector('.modal'), close };
}
function confirmBox(text, { ok = 'Đồng ý', danger = false } = {}) {
  return new Promise((res) => {
    const m = modal({ title: 'Xác nhận', body: `<p style="margin:0;white-space:pre-wrap">${esc(text)}</p>`, foot: `<button class="btn" data-no>Huỷ</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(ok)}</button>`, onClose: () => res(false) });
    m.el.querySelector('[data-no]').onclick = () => { m.close(); };
    m.el.querySelector('[data-yes]').onclick = () => { res(true); m.close(); };
  });
}
function promptBox(title, value = '', { multiline = false, placeholder = '' } = {}) {
  return new Promise((res) => {
    const inp = multiline ? `<textarea id="pbv" rows="6" placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input type="text" id="pbv" value="${esc(value)}" placeholder="${esc(placeholder)}">`;
    const m = modal({ title, body: inp, foot: '<button class="btn" data-no>Huỷ</button><button class="btn primary" data-yes>Lưu</button>', onClose: () => res(null) });
    const i = m.el.querySelector('#pbv'); setTimeout(() => { i.focus(); i.select?.(); }, 30);
    const done = () => { const v = i.value; res(v); m.close(); };
    m.el.querySelector('[data-yes]').onclick = done;
    m.el.querySelector('[data-no]').onclick = () => m.close();
    if (!multiline) i.onkeydown = (e) => { if (e.key === 'Enter') done(); };
  });
}
function pickFiles({ multiple = true, accept = '' } = {}) {
  return new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.multiple = multiple; if (accept) i.accept = accept;
    i.onchange = () => res([...i.files]); i.click();
  });
}
const readAsText = (f) => new Promise((r, j) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = j; fr.readAsText(f); });
const readAsBuf = (f) => new Promise((r, j) => { const fr = new FileReader(); fr.onload = () => r(new Uint8Array(fr.result)); fr.onerror = j; fr.readAsArrayBuffer(f); });
function shrinkImage(file, max = 1280, q = 0.85) {
  return new Promise((res) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      res(c.toDataURL(file.type === 'image/png' && s === 1 ? 'image/png' : 'image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); res(null); };
    img.src = url;
  });
}
/* Truy cập bằng bàn phím: phần tử bấm được (data-act) không phải nút/link thì gắn role=button + tabindex, Enter/Space để bấm */
function a11yActs(root = document) {
  root.querySelectorAll?.('[data-act]:not(button):not(a):not(input):not(select):not(textarea):not([role])').forEach((el) => { el.setAttribute('role', 'button'); el.tabIndex = 0; });
}
new MutationObserver((ms) => { for (const m of ms) m.addedNodes.forEach((n) => { if (n.nodeType === 1) { if (n.matches?.('[data-act]')) a11yActs(n.parentNode || n); a11yActs(n); } }); }).observe(document.documentElement, { childList: true, subtree: true });
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target?.getAttribute?.('role') === 'button' && e.target.dataset.act) { e.preventDefault(); e.target.click(); }
});
function bindActs(root, handlers) {
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !root.contains(el)) return;
    const h = handlers[el.dataset.act];
    if (h) { e.preventDefault(); h(el, e); }
  });
}
function enhanceMd(root) {
  root.querySelectorAll('a[href]').forEach((a) => { a.target = '_blank'; a.rel = 'noopener noreferrer'; });
  root.querySelectorAll('pre > code').forEach((code) => {
    const pre = code.parentElement; if (pre.querySelector('.codebar')) return;
    const lang = ((code.className.match(/language-([\w+-]+)/) || [])[1] || '').toLowerCase();
    const bar = document.createElement('div'); bar.className = 'codebar';
    const runnable = ['python', 'py', 'javascript', 'js'].includes(lang);
    bar.innerHTML = `${runnable ? '<button data-c="run">▶ Chạy</button>' : ''}${['html', 'svg'].includes(lang) ? '<button data-c="view">👁 Xem</button>' : ''}<button data-c="save">💾 Lưu</button><button data-c="copy">Sao chép</button>`;
    pre.appendChild(bar);
    bar.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const src = code.textContent;
      if (b.dataset.c === 'copy') { await navigator.clipboard.writeText(src).catch(() => {}); b.textContent = 'Đã chép'; setTimeout(() => (b.textContent = 'Sao chép'), 1200); }
      if (b.dataset.c === 'save') {
        const ext = { python: 'py', py: 'py', javascript: 'js', js: 'js', html: 'html', css: 'css', json: 'json', svg: 'svg', markdown: 'md', md: 'md', csv: 'csv', sql: 'sql', bash: 'sh', sh: 'sh', typescript: 'ts' }[lang] || 'txt';
        const p = await promptBox('Lưu vào /workspace', `snippets/code_${Date.now().toString(36)}.${ext}`);
        if (p) { await Files.write(p, src); toast('Đã lưu ' + p, 'ok'); }
      }
      if (b.dataset.c === 'view') {
        let ifr = pre.nextElementSibling;
        if (ifr?.tagName === 'IFRAME') { ifr.remove(); return; }
        ifr = document.createElement('iframe'); ifr.className = 'preview'; ifr.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals'); ifr.srcdoc = lang === 'svg' ? `<body style="margin:0;display:grid;place-items:center;min-height:100vh">${src}</body>` : src;
        pre.after(ifr);
      }
      if (b.dataset.c === 'run') {
        let out = pre.nextElementSibling;
        if (!out?.classList.contains('codeout')) { out = document.createElement('div'); out.className = 'codeout'; pre.after(out); }
        out.innerHTML = '<span class="spin"></span> Đang chạy…';
        const r = await executeCode({ language: lang.startsWith('py') ? 'python' : 'javascript', code: src }, (s) => (out.innerHTML = `<span class="spin"></span> ${esc(s)}`));
        out.innerHTML = esc([r.stdout, r.result != null ? '→ ' + r.result : '', r.stderr ? '⚠ ' + r.stderr : ''].filter(Boolean).join('\n') || '(không có đầu ra)');
        for (const p of r.images || []) { const img = document.createElement('img'); img.src = await Files.dataUrl(p); out.appendChild(img); }
        if (r.files_written?.length) out.insertAdjacentHTML('beforeend', `<div class="dim">Tệp: ${r.files_written.map(esc).join(', ')}</div>`);
      }
    };
  });
}

/* ---------------- Điều hướng ---------------- */
const NAV = [
  ['chat', '💬', 'Trò chuyện'], ['sessions', '🕘', 'Phiên'], ['skills', '🧩', 'Kỹ năng'], ['memory', '🧠', 'Bộ nhớ'], ['cron', '⏰', 'Lịch tự động'], ['files', '📁', 'Tệp'],
  ['-'], ['tools', '🛠️', 'Công cụ'], ['models', '🤖', 'Mô hình'], ['persona', '🎭', 'Tính cách'], ['channels', '📨', 'Kênh'],
  ['-'], ['analytics', '📊', 'Thống kê'], ['logs', '📜', 'Nhật ký'], ['system', '⚙️', 'Hệ thống'],
];
const Pages = {};
const Router = {
  cur: null,
  go(name, arg) { location.hash = '#/' + name + (arg ? '/' + encodeURIComponent(arg) : ''); },
  async render() {
    const [, name = 'chat', arg] = (location.hash || '#/chat').split('/');
    const page = Pages[name] ? name : 'chat';
    this.cur = page;
    $$('#nav .nav-item').forEach((a) => a.classList.toggle('active', a.dataset.page === page));
    $('#topbar .title').textContent = NAV.find((n) => n[0] === page)?.[2] || APP.name;
    document.body.classList.remove('nav-open');
    document.body.classList.toggle('chat-mode', page === 'chat');
    const prev = $('#page'); const main = prev.cloneNode(false); prev.replaceWith(main);
    main.className = 'page ' + (page === 'chat' ? 'chat-page' : '');
    main.scrollTop = 0;
    try { await Pages[page](main, arg ? decodeURIComponent(arg) : undefined); }
    catch (e) { main.innerHTML = `<div class="empty"><div class="big">⚠️</div>Lỗi hiển thị trang: ${esc(e.message)}</div>`; Logs.error('ui', e.message, e.stack); }
  },
};
function renderNav() {
  $('#navItems').innerHTML = NAV.map((n) => n[0] === '-' ? '<div class="nav-sep"></div>' : `<a href="#/${n[0]}" class="nav-item" data-page="${n[0]}"><span class="ic">${n[1]}</span>${n[2]}<span class="badge hidden" id="nb-${n[0]}"></span></a>`).join('');
}
function renderNavFoot() {
  const h = Server.health;
  const a = activeProvider();
  const running = CronRunner.running.size;
  $('#navFoot').innerHTML = `
    <div title="Máy chủ Vercel /api"><span class="dot ${h ? 'ok' : Server.checked ? 'bad' : ''}"></span>Máy chủ: ${h ? 'hoạt động' : Server.checked ? 'không có /api' : '…'}</div>
    <div title="Nguồn AI đang dùng" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span class="dot ${a.id === 'server' && !h?.ai?.configured ? 'bad' : 'ok'}"></span>${esc(providerLabel())}</div>
    <div><span class="dot ${Cron.jobs.some((j) => j.enabled) ? 'ok' : ''}"></span>Lịch: ${Cron.jobs.filter((j) => j.enabled).length} đang bật${running ? ` · ${running} đang chạy` : ''}</div>
    <div class="dim">v${APP.version} · dựa trên Hermes Agent</div>`;
  const nb = $('#nb-cron'); if (nb) { nb.textContent = running ? '●' : ''; nb.classList.toggle('hidden', !running); nb.classList.add('gold'); }
}
