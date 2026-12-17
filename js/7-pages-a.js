/* =====================================================================
   Các trang quản lý
   ===================================================================== */
const head = (title, desc, actions = '') => `<div class="page-head"><div><h1>${title}</h1>${desc ? `<p>${desc}</p>` : ''}</div><div class="actions">${actions}</div></div>`;
const sw = (id, on, attrs = '') => `<label class="switch"><input type="checkbox" ${on ? 'checked' : ''} data-sw="${id}" ${attrs}><i></i></label>`;

/* ---------------- Phiên ---------------- */
Pages.sessions = async (el) => {
  const draw = async () => {
    const q = $('#sq', el)?.value || '';
    let rows = Sessions.index;
    let found = null;
    if (q.trim().length > 1) found = await Sessions.search(q, { limit: 50 });
    el.querySelector('#slist').innerHTML = found
      ? (found.length ? found.map((r) => `<div class="card click" data-act="open" data-id="${r.id}" style="margin-bottom:10px"><div class="row between"><b>${esc(r.title)}</b><span class="dim small">${r.date}</span></div>${r.matches.map((m) => `<p class="small">${m.role === 'user' ? '🧑' : '☤'} ${esc(m.snippet)}</p>`).join('')}</div>`).join('') : '<div class="empty">Không tìm thấy</div>')
      : (rows.length ? `<div class="card" style="padding:0;overflow-x:auto"><table class="t"><thead><tr><th>Tiêu đề</th><th>Tin</th><th>Token</th><th>Cập nhật</th><th></th></tr></thead><tbody>${rows.map((s) => `<tr><td><a href="#/chat/${s.id}">${s.pinned ? '📌 ' : ''}${s.source === 'bg' ? '🌙 ' : ''}${esc(s.title)}</a></td><td>${s.count || 0}</td><td>${fmtNum(s.tokens || 0)}</td><td class="dim">${fmtTime(s.updated)}</td><td style="white-space:nowrap"><button class="btn sm ghost" data-act="ren" data-id="${s.id}">✎</button><button class="btn sm ghost" data-act="exp" data-id="${s.id}">⬇</button><button class="btn sm ghost" data-act="del" data-id="${s.id}">🗑</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><div class="big">🕘</div>Chưa có phiên nào</div>');
  };
  el.innerHTML = head('Phiên', `${Sessions.index.length} cuộc trò chuyện — lưu trong trình duyệt này. Agent tìm lại được bằng session_search.`, '<button class="btn" data-act="import">⬆ Nhập JSON</button><button class="btn danger" data-act="clear">Xoá tất cả</button>') +
    '<div style="margin-bottom:14px"><input type="search" id="sq" placeholder="Tìm toàn văn trong mọi phiên (không dấu cũng được)…"></div><div id="slist"></div>';
  let t; $('#sq', el).oninput = () => { clearTimeout(t); t = setTimeout(draw, 250); };
  bindActs(el, {
    open: (b) => Router.go('chat', b.dataset.id),
    ren: async (b) => { const s = await Sessions.load(b.dataset.id); const v = await promptBox('Đổi tiêu đề', s.title); if (v?.trim()) { s.title = v.trim(); s.titled = true; Sessions.save(s); draw(); } },
    exp: async (b) => exportSessionMd(await Sessions.load(b.dataset.id)),
    del: async (b) => { const m = Sessions.meta(b.dataset.id); if (await confirmBox(`Xoá phiên "${m.title}"?`, { ok: 'Xoá', danger: true })) { await Sessions.remove(b.dataset.id); if (Chat.session?.id === b.dataset.id) Chat.session = null; draw(); } },
    clear: async () => { if (await confirmBox('Xoá TẤT CẢ phiên trò chuyện? Không hoàn tác được.', { ok: 'Xoá tất cả', danger: true })) { for (const s of [...Sessions.index]) await Sessions.remove(s.id); Chat.session = null; draw(); } },
    import: async () => {
      const [f] = await pickFiles({ multiple: false, accept: '.json' }); if (!f) return;
      const j = safeJSON(await readAsText(f)); const list = Array.isArray(j) ? j : j?.messages ? [j] : j?.sessions || [];
      let n = 0; for (const s of list) { if (!s?.messages) continue; s.id = uid('s_'); Sessions.cache.set(s.id, s); Sessions.index.unshift({ id: s.id, title: s.title || 'Phiên nhập', created: s.created || Date.now(), updated: Date.now(), count: s.messages.length }); await Sessions.save(s, true); n++; }
      toast(`Đã nhập ${n} phiên`, 'ok'); draw();
    },
  });
  draw();
};

/* ---------------- Kỹ năng ---------------- */
Pages.skills = async (el) => {
  if (!Skills.loaded) await Skills.init();
  let cat = '', src = '', q = '';
  const SRC = { '': 'Tất cả', on: 'Đang bật', off: 'Đang tắt', hermes: 'Hermes', thudun: 'THUDUN', agent: 'Agent tự tạo', user: 'Bạn tạo' };
  const draw = () => {
    const cats = [...new Set(Skills.list.map((s) => s.category))].sort();
    let list = Skills.list.filter((s) => (!cat || s.category === cat) && (!src || (src === 'on' ? s.enabled : src === 'off' ? !s.enabled : s.source === src)) && (!q || fold(s.name + ' ' + s.description).includes(fold(q))));
    list = list.sort((a, b) => (b.enabled - a.enabled) || (b.uses || 0) - (a.uses || 0) || a.name.localeCompare(b.name));
    el.querySelector('#cats').innerHTML = `<button class="chip ${!cat ? 'on' : ''}" data-act="cat" data-v="">Mọi nhóm</button>` + cats.map((c) => `<button class="chip ${cat === c ? 'on' : ''}" data-act="cat" data-v="${esc(c)}">${esc(c)}</button>`).join('');
    el.querySelector('#srcs').innerHTML = Object.entries(SRC).map(([k, v]) => `<button class="chip ${src === k ? 'on' : ''}" data-act="src" data-v="${k}">${v}</button>`).join('');
    el.querySelector('#sgrid').innerHTML = list.length ? list.map((s) => `<div class="card click" data-act="view" data-n="${esc(s.name)}" style="${s.enabled ? '' : 'opacity:.62'}">
      <div class="row between"><h3 style="margin:0">${esc(s.name)}</h3><span data-stop>${sw('sk:' + s.name, s.enabled)}</span></div>
      <p>${esc(s.description)}</p>
      <div class="row" style="margin-top:8px"><span class="badge">${esc(s.category)}</span><span class="badge ${s.source === 'agent' ? 'gold' : s.source === 'hermes' ? 'teal' : ''}">${SRC[s.source] || s.source}</span>${s.uses ? `<span class="badge">dùng ${s.uses}×</span>` : ''}${s.modified ? '<span class="badge gold">đã sửa</span>' : ''}</div></div>`).join('') : '<div class="empty">Không có kỹ năng phù hợp</div>';
  };
  el.innerHTML = head('Kỹ năng', `${Skills.list.length} kỹ năng — quy trình agent nạp khi cần (skill_view). Agent tự tạo/sửa kỹ năng sau việc phức tạp: đó là vòng tự học. <span class="small dim">Kỹ năng Hermes tải nội dung từ GitHub khi mở lần đầu.</span>`,
    '<button class="btn primary" data-act="create">＋ Tạo kỹ năng</button><button class="btn" data-act="import">⬆ Nhập SKILL.md</button><button class="btn" data-act="export">⬇ Xuất</button>') +
    '<div class="stack" style="margin-bottom:14px"><input type="search" id="skq" placeholder="Tìm kỹ năng…"><div class="chips" id="srcs"></div><div class="chips" id="cats"></div></div><div class="grid c3" id="sgrid"></div>';
  $('#skq', el).oninput = (e) => { q = e.target.value; draw(); };
  el.addEventListener('change', (e) => { const k = e.target.dataset.sw; if (k?.startsWith('sk:')) { Skills.setEnabled(k.slice(3), e.target.checked); draw(); } });
  el.addEventListener('click', (e) => { if (e.target.closest('[data-stop]')) e.stopPropagation(); }, true);
  bindActs(el, {
    cat: (b) => { cat = b.dataset.v; draw(); }, src: (b) => { src = b.dataset.v; draw(); },
    view: async (b) => { const sk = Skills.get(b.dataset.n); try { await Skills.load(sk); } catch (e) { return toast(e.message, 'bad'); } skillModal(sk, draw); },
    create: () => skillModal(null, draw),
    import: async () => {
      const fs = await pickFiles({ accept: '.md,.txt' });
      for (const f of fs) { const r = await Skills.manage({ action: 'create', name: '', content: await readAsText(f) }, 'user'); toast(r.success ? 'Đã nhập ' + r.name : f.name + ': ' + r.error, r.success ? 'ok' : 'bad'); }
      draw();
    },
    export: () => download('thudun-skills.json', JSON.stringify(Skills.list.filter((s) => !s.builtin || s.modified), null, 2), 'application/json'),
  });
  draw();
};
function skillModal(s, after) {
  const isNew = !s;
  const tpl = `---\nname: ten-ky-nang\ndescription: Một câu nêu khi nào dùng kỹ năng này.\nversion: 0.1.0\n---\n# Tên kỹ năng\n\nGiới thiệu 2–3 câu.\n\n## Khi nào dùng\n- …\n\n## Quy trình\n1. …\n\n## Cạm bẫy\n- …\n`;
  const m = modal({
    title: isNew ? 'Tạo kỹ năng' : `🧩 ${esc(s.name)}`, wide: true,
    body: isNew ? `<textarea class="code" id="skc" rows="18">${esc(tpl)}</textarea><p class="hint">Frontmatter bắt buộc có name (chữ thường-gạch-nối) và description.</p>`
      : `<div class="chips" style="margin-bottom:12px"><button class="chip on" data-tab="v">Xem</button><button class="chip" data-tab="e">Sửa</button>${s.files?.length ? `<button class="chip" data-tab="f">Tệp kèm (${s.files.length})</button>` : ''}</div>
        <div data-pane="v" class="md">${renderMd(s.content.replace(/^---[\s\S]*?---\n?/, ''))}</div>
        <div data-pane="e" class="hidden"><textarea class="code" id="skc" rows="20">${esc(s.content)}</textarea></div>
        <div data-pane="f" class="hidden">${(s.files || []).map((f) => `<details class="tool" data-fp="${esc(f.path)}"><summary><span class="tn">${esc(f.path)}</span></summary><div class="tb"><pre>${f.content != null ? esc(f.content) : 'Đang tải…'}</pre></div></details>`).join('')}</div>`,
    foot: isNew ? '<button class="btn primary" data-save>Tạo</button>'
      : `<span class="dim small grow">${esc(s.source)} · ${esc(s.category)}${s.uses ? ` · dùng ${s.uses} lần` : ''}</span>${!s.builtin ? '<button class="btn danger" data-del>Xoá</button>' : ''}<button class="btn" data-use>Dùng trong chat</button><button class="btn primary" data-save>Lưu</button>`,
  });
  if (!isNew) {
    enhanceMd(m.el.querySelector('[data-pane=v]'));
    m.el.querySelectorAll('details[data-fp]').forEach((d) => d.addEventListener('toggle', async () => { if (!d.open) return; const pre = d.querySelector('pre'); try { pre.textContent = await Skills.loadFile(s, d.dataset.fp); } catch (e) { pre.textContent = e.message; } }, { once: true }));
  }
  m.el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { m.el.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === t)); m.el.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== t.dataset.tab)); }
    if (e.target.closest('[data-save]')) {
      const content = m.el.querySelector('#skc').value;
      const r = isNew ? await Skills.manage({ action: 'create', name: '', content }, 'user') : await Skills.manage({ action: 'edit', name: s.name, content }, 'user');
      if (!r.success) return toast(r.error, 'bad');
      toast(isNew ? 'Đã tạo kỹ năng' : 'Đã lưu', 'ok'); m.close(); after?.();
    }
    if (e.target.closest('[data-del]') && (await confirmBox(`Xoá kỹ năng ${s.name}?`, { ok: 'Xoá', danger: true }))) { await Skills.manage({ action: 'delete', name: s.name }, 'user'); m.close(); after?.(); }
    if (e.target.closest('[data-use]')) { m.close(); Router.go('chat'); setTimeout(() => { const i = $('#input'); if (i) { i.value = '/' + s.name + ' '; i.focus(); } }, 120); }
  });
}

/* ---------------- Bộ nhớ ---------------- */
Pages.memory = (el) => {
  const box = (t, title, desc) => {
    const used = Memory.used(t), lim = Memory.limit(t), pct = Math.min(100, Math.round((used / lim) * 100));
    return `<div class="card"><div class="row between"><h3>${title}</h3><span class="small dim">${Memory.usage(t)}</span></div><p>${desc}</p>
      <div class="bar ${pct > 90 ? 'bad' : pct > 70 ? 'warn' : ''}" style="margin:8px 0 12px"><i style="width:${pct}%"></i></div>
      <div class="stack">${Memory.d[t].length ? Memory.d[t].map((e) => `<div class="row" style="align-items:flex-start;border:1px solid var(--border);border-radius:9px;padding:8px 10px"><div class="grow" style="white-space:pre-wrap">${esc(e.text)}</div><button class="btn sm ghost" data-act="edit" data-t="${t}" data-id="${e.id}">✎</button><button class="btn sm ghost" data-act="del" data-t="${t}" data-id="${e.id}">✕</button></div>`).join('') : '<div class="dim small">(trống)</div>'}</div>
      <div class="row" style="margin-top:10px"><input type="text" placeholder="Thêm mục mới…" id="add-${t}" class="grow"><button class="btn" data-act="add" data-t="${t}">Thêm</button></div></div>`;
  };
  const draw = () => {
    el.innerHTML = head('Bộ nhớ', 'Nạp vào đầu mỗi phiên, như MEMORY.md và USER.md của Hermes. Agent tự ghi khi học được điều bền vững về bạn; quy trình thì lưu thành kỹ năng.', '<button class="btn" data-act="limits">Giới hạn ký tự</button>') +
      `<div class="grid c2">${box('user', '👤 Hồ sơ người dùng (USER)', 'Bạn là ai, sở thích, cách giao tiếp, những chỉnh sửa bạn hay đưa ra.')}${box('memory', '📝 Ghi chú của agent (MEMORY)', 'Sự thật về môi trường, quy ước thường trực không thuộc việc cụ thể.')}</div>`;
  };
  bindActs(el, {
    add: (b) => { const t = b.dataset.t; const i = $('#add-' + t); const r = Memory.apply({ action: 'add', target: t, content: i.value }); if (!r.success) toast(r.error, 'bad'); draw(); },
    del: (b) => { const t = b.dataset.t; Memory.d[t] = Memory.d[t].filter((e) => e.id !== b.dataset.id); Memory.save(); draw(); },
    edit: async (b) => { const t = b.dataset.t; const e = Memory.d[t].find((x) => x.id === b.dataset.id); const v = await promptBox('Sửa mục', e.text, { multiline: true }); if (v != null && v.trim()) { e.text = v.trim(); Memory.save(); draw(); } },
    limits: async () => {
      const v = await promptBox('Giới hạn ký tự "user,memory"', `${Memory.limit('user')},${Memory.limit('memory')}`);
      const [u, m] = (v || '').split(',').map((x) => parseInt(x)); if (u > 100 && m > 100) { Settings.v.memoryLimits = { user: u, memory: m }; Settings.save(); draw(); }
    },
  });
  draw();
};

/* ---------------- Lịch tự động ---------------- */
Pages.cron = async (el) => {
  const draw = async () => {
    const runs = await Cron.runs();
    const tg = Server.health?.telegram?.configured;
    el.innerHTML = head('Lịch tự động', 'Agent tự chạy theo lịch (mỗi lần là một phiên mới) — bản tin, theo dõi giá, báo cáo định kỳ. Có thể bảo agent trong chat: "mỗi sáng 7h tóm tắt tin AI cho tôi".', '<button class="btn primary" data-act="new">＋ Tạo lịch</button>') +
      `<div class="card" style="margin-bottom:14px;border-color:rgba(251,191,36,.4)"><p class="small" style="margin:0">⏱ Lịch chạy khi app <b>đang mở</b> trong một tab trình duyệt (máy tính hoặc điện thoại). Lần bị lỡ trong 24 giờ sẽ chạy bù khi mở lại. ${tg ? 'Telegram đã cấu hình: có thể gửi kết quả về Telegram.' : 'Muốn nhận kết quả qua Telegram: xem mục <a href="#/channels">Kênh</a>.'}</p></div>
      <div class="stack">${Cron.jobs.length ? Cron.jobs.map((j) => `<div class="card"><div class="row between"><div class="grow"><h3 style="margin:0">${esc(j.name)} ${CronRunner.running.has(j.id) ? '<span class="spin"></span>' : ''}</h3><p class="small">${esc(j.sched?.text || j.schedule)} · gửi về ${j.deliver === 'telegram' ? 'Telegram' : 'app'}${j.skills?.length ? ' · kỹ năng: ' + j.skills.map(esc).join(', ') : ''}</p></div>${sw('cj:' + j.id, j.enabled)}</div>
        <p class="small" style="white-space:pre-wrap">${esc(j.prompt.slice(0, 300))}</p>
        <div class="row small dim" style="margin-top:6px"><span>Lần tới: ${j.enabled && j.nextRun ? `${new Date(j.nextRun).toLocaleString('vi-VN')} (${relTime(j.nextRun)})` : '—'}</span><span>· Lần trước: ${j.lastRun ? fmtTime(j.lastRun) + ' — ' + esc(j.lastStatus) : 'chưa chạy'}</span><span>· ${j.runs || 0} lần</span></div>
        <div class="row" style="margin-top:10px"><button class="btn sm" data-act="run" data-id="${j.id}">▶ Chạy ngay</button><button class="btn sm" data-act="edit" data-id="${j.id}">✎ Sửa</button><button class="btn sm danger" data-act="del" data-id="${j.id}">Xoá</button></div></div>`).join('') : '<div class="empty"><div class="big">⏰</div>Chưa có lịch nào</div>'}</div>
      <div class="page-head" style="margin-top:26px"><div><h1 style="font-size:18px">📥 Kết quả</h1><p>${runs.length} lần chạy gần nhất</p></div><div class="actions">${runs.length ? '<button class="btn sm" data-act="clearruns">Xoá kết quả</button>' : ''}</div></div>
      <div class="stack">${runs.slice(0, 60).map((r) => `<details class="tool"><summary><span>${r.status === 'ok' ? '✅' : '⚠️'}</span><span class="tn">${esc(r.name)}</span><span class="ta">${fmtTime(r.t)} · ${esc(r.reason || '')} · ${(r.ms / 1000).toFixed(0)}s</span></summary><div class="tb md">${renderMd(r.output)}</div></details>`).join('') || '<div class="dim small">Chưa có kết quả</div>'}</div>`;
    el.querySelectorAll('.tb.md').forEach(enhanceMd);
  };
  el.onchange = (e) => { const k = e.target.dataset.sw; if (k?.startsWith('cj:')) { Cron.update(k.slice(3), { enabled: e.target.checked }); draw(); } };
  bindActs(el, {
    new: () => cronModal(null, draw), edit: (b) => cronModal(Cron.jobs.find((j) => j.id === b.dataset.id), draw),
    run: (b) => { CronRunner.runJob(Cron.jobs.find((j) => j.id === b.dataset.id), 'thủ công'); setTimeout(draw, 200); },
    del: async (b) => { if (await confirmBox('Xoá lịch này?', { ok: 'Xoá', danger: true })) { Cron.remove(b.dataset.id); draw(); } },
    clearruns: async () => { await DB.set('cron:runs', []); draw(); },
  });
  Pages.cron._draw = draw;
  draw();
};
function cronModal(j, after) {
  const presets = ['mỗi 30 phút', 'mỗi 1 giờ', 'hằng ngày 07:30', 'hằng ngày 21:00', 'thứ 2-6 08:00', '0 9 * * 1'];
  const m = modal({
    title: j ? 'Sửa lịch' : 'Tạo lịch tự động',
    body: `<div class="stack">
      <label class="f"><span>Tên</span><input type="text" id="cn" value="${esc(j?.name || '')}" placeholder="Bản tin AI buổi sáng"></label>
      <label class="f"><span>Yêu cầu cho agent (tự đủ ý, mỗi lần chạy là phiên mới)</span><textarea id="cp" rows="5" placeholder="Tìm 5 tin AI quan trọng nhất 24 giờ qua, mỗi tin 2 câu tiếng Việt kèm link nguồn.">${esc(j?.prompt || '')}</textarea></label>
      <label class="f"><span>Lịch</span><input type="text" id="cs" value="${esc(j?.schedule || 'hằng ngày 07:30')}"><span class="chips">${presets.map((p) => `<button class="chip" type="button" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</span><span class="hint" id="cprev"></span></label>
      <label class="f"><span>Gửi kết quả về</span><select id="cd"><option value="app">Hộp Kết quả trong app</option><option value="telegram" ${j?.deliver === 'telegram' ? 'selected' : ''}>Telegram ${Server.health?.telegram?.configured ? '' : '(chưa cấu hình)'}</option></select></label>
      <label class="f"><span>Kỹ năng nạp sẵn (tên, cách nhau dấu phẩy)</span><input type="text" id="ck" value="${esc((j?.skills || []).join(', '))}" list="skl"><datalist id="skl">${Skills.enabled().map((s) => `<option value="${esc(s.name)}">`).join('')}</datalist></label></div>`,
    foot: '<button class="btn" data-x2>Huỷ</button><button class="btn primary" data-ok>Lưu</button>',
  });
  const prev = () => { const s = Cron.parse($('#cs', m.el).value); const fake = { sched: s, created: Date.now(), lastRun: 0 }; $('#cprev', m.el).textContent = s.error ? '⚠ ' + s.error : `✓ ${s.text} — lần tới: ${new Date(Cron.next(fake) || Date.now()).toLocaleString('vi-VN')}`; };
  $('#cs', m.el).oninput = prev; prev();
  m.el.onclick = (e) => {
    const p = e.target.closest('[data-p]'); if (p) { $('#cs', m.el).value = p.dataset.p; prev(); }
    if (e.target.closest('[data-x2]')) m.close();
    if (e.target.closest('[data-ok]')) {
      const data = { name: $('#cn', m.el).value.trim(), prompt: $('#cp', m.el).value.trim(), schedule: $('#cs', m.el).value.trim(), deliver: $('#cd', m.el).value, skills: $('#ck', m.el).value.split(',').map((x) => x.trim()).filter(Boolean) };
      const r = j ? Cron.update(j.id, data) : Cron.create(data);
      if (!r.success) return toast(r.error, 'bad');
      toast('Đã lưu lịch', 'ok'); m.close(); after?.();
    }
  };
}

/* ---------------- Tệp ---------------- */
Pages.files = (el) => {
  const draw = () => {
    const list = Files.list();
    const total = list.reduce((n, f) => n + f.size, 0);
    el.innerHTML = head('Tệp', `Không gian làm việc ảo /workspace — ${list.length} tệp, ${fmtSize(total)}. Agent đọc/ghi được (read_file, write_file, Python). Lưu trong trình duyệt này.`, '<button class="btn primary" data-act="up">⬆ Tải lên</button><button class="btn" data-act="newf">＋ Tệp mới</button>' + (list.length ? '<button class="btn danger" data-act="clear">Xoá tất cả</button>' : '')) +
      (list.length ? `<div class="card filelist" style="padding:0">${list.map((f) => `<div class="fl" data-act="open" data-p="${esc(f.path)}"><span>${/^image\//.test(f.mime) ? '🖼' : /html/.test(f.mime) ? '🌐' : f.binary ? '📦' : '📄'}</span><span class="p">${esc(f.path)}</span>${f.by === 'agent' ? '<span class="badge gold">agent</span>' : ''}<span class="dim small">${fmtSize(f.size)}</span><span class="dim small" style="min-width:86px;text-align:right">${fmtTime(f.mtime)}</span></div>`).join('')}</div>` : '<div class="empty"><div class="big">📁</div>Chưa có tệp. Tải lên dữ liệu (CSV, ảnh, văn bản…) hoặc nhờ agent tạo.</div>');
  };
  bindActs(el, {
    up: async () => { const fs = await pickFiles(); for (const f of fs) { const p = 'uploads/' + f.name; await Files.write(p, Files.isText(p) ? await readAsText(f) : await readAsBuf(f)); } if (fs.length) toast(`Đã tải lên ${fs.length} tệp`, 'ok'); draw(); },
    newf: async () => { const p = await promptBox('Đường dẫn tệp mới', 'notes/ghi-chu.md'); if (p) { await Files.write(p, ''); fileModal(Files.norm(p), draw); draw(); } },
    open: (b) => fileModal(b.dataset.p, draw),
    clear: async () => { if (await confirmBox('Xoá tất cả tệp trong /workspace?', { ok: 'Xoá', danger: true })) { for (const f of Files.list()) await Files.remove(f.path); draw(); } },
  });
  draw();
};
async function fileModal(path, after) {
  const meta = Files.index[path]; if (!meta) return;
  const isImg = /^image\//.test(meta.mime), isHtml = /html|svg/.test(meta.mime);
  let body = '';
  if (isImg) body = `<img src="${await Files.dataUrl(path)}" style="max-width:100%;border-radius:10px">`;
  else if (meta.binary) body = `<p class="muted">Tệp nhị phân (${esc(meta.mime)}, ${fmtSize(meta.size)}). Tải về để mở, hoặc nhờ agent xử lý bằng Python.</p>`;
  else body = `${isHtml ? '<div class="chips" style="margin-bottom:10px"><button class="chip on" data-tab="e">Mã</button><button class="chip" data-tab="p">Xem trước</button></div>' : ''}<textarea class="code" id="fc" rows="20">${esc(await Files.readText(path))}</textarea><iframe class="preview hidden" sandbox="allow-scripts allow-forms allow-modals" style="height:60vh"></iframe>`;
  const m = modal({ title: '📄 ' + esc(path), wide: true, body, foot: `<span class="dim small grow">${fmtSize(meta.size)} · ${fmtTime(meta.mtime)}</span><button class="btn danger" data-del>Xoá</button><button class="btn" data-dl>⬇ Tải về</button><button class="btn" data-att>Đính kèm vào chat</button>${meta.binary ? '' : '<button class="btn primary" data-save>Lưu</button>'}` });
  m.el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { m.el.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === t)); const ifr = m.el.querySelector('iframe'); const ta = m.el.querySelector('#fc'); if (t.dataset.tab === 'p') { ifr.srcdoc = ta.value; ifr.classList.remove('hidden'); ta.classList.add('hidden'); } else { ifr.classList.add('hidden'); ta.classList.remove('hidden'); } }
    if (e.target.closest('[data-save]')) { await Files.write(path, m.el.querySelector('#fc').value); toast('Đã lưu', 'ok'); after?.(); }
    if (e.target.closest('[data-dl]')) download(path.split('/').pop(), await Files.blob(path));
    if (e.target.closest('[data-att]')) { Chat.pending.files.push(path); m.close(); Router.go('chat'); setTimeout(() => Chat.renderPending(), 150); }
    if (e.target.closest('[data-del]') && (await confirmBox('Xoá ' + path + '?', { ok: 'Xoá', danger: true }))) { await Files.remove(path); m.close(); after?.(); }
  });
}

