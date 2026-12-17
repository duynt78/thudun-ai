/* ---------------- Công cụ ---------------- */
Pages.tools = (el) => {
  const S = Settings.v;
  const draw = () => {
    el.innerHTML = head('Công cụ', 'Bật/tắt nhóm công cụ agent được dùng (toolsets) và mức xin phép.') +
      `<div class="card" style="margin-bottom:14px"><div class="grid c2">
        <label class="f"><span>Xin phép trước khi</span><select id="appr"><option value="smart" ${S.approval === 'smart' ? 'selected' : ''}>Thông minh — chỉ khi gửi tin hoặc xoá</option><option value="ask" ${S.approval === 'ask' ? 'selected' : ''}>Luôn hỏi — cả khi tạo lịch</option><option value="yolo" ${S.approval === 'yolo' ? 'selected' : ''}>Không hỏi (YOLO)</option></select></label>
        <label class="f"><span>Số bước công cụ tối đa mỗi lượt</span><input type="number" id="mi" min="3" max="80" value="${S.maxIterations}"></label>
        <label class="f"><span>Agent con chạy song song</span><input type="number" id="sp" min="1" max="5" value="${S.subagentParallel}"></label>
        <label class="f"><span>Số bước tối đa của agent con</span><input type="number" id="sm" min="3" max="40" value="${S.subagentMaxIter}"></label></div></div>
      <div class="grid c2">${Object.entries(TOOLSETS).map(([k, t]) => {
        const off = !Server.up && ['web', 'messaging'].includes(k);
        return `<div class="card"><div class="row between"><h3 style="margin:0">${t.icon} ${t.name}</h3>${sw('ts:' + k, S.toolsets[k])}</div><p>${t.desc}</p>${off ? '<p class="small" style="color:var(--warn)">Cần máy chủ /api (Vercel).</p>' : ''}<div class="chips" style="margin-top:8px">${t.tools.map((n) => `<span class="badge mono" title="${esc(TOOLS[n]?.schema.function.description || '')}">${n}${Stats.d.tools[n] ? ` · ${Stats.d.tools[n]}` : ''}</span>`).join('')}</div></div>`;
      }).join('')}</div>`;
    $('#appr', el).onchange = (e) => Settings.set('approval', e.target.value);
    $('#mi', el).onchange = (e) => Settings.set('maxIterations', clamp(+e.target.value || 30, 3, 80));
    $('#sp', el).onchange = (e) => Settings.set('subagentParallel', clamp(+e.target.value || 3, 1, 5));
    $('#sm', el).onchange = (e) => Settings.set('subagentMaxIter', clamp(+e.target.value || 14, 3, 40));
  };
  el.onchange = (e) => { const k = e.target.dataset.sw; if (k?.startsWith('ts:')) { S.toolsets[k.slice(3)] = e.target.checked; Settings.save(); } };
  draw();
};

/* ---------------- Mô hình ---------------- */
Pages.models = (el) => {
  const S = Settings.v;
  const draw = () => {
    const a = activeProvider();
    const sel = S.provider; const P = PROVIDERS[sel];
    const h = Server.health;
    const modelVal = S.models[sel] ?? '';
    const ph = sel === 'server' ? h?.ai?.model || 'theo LLM_MODEL' : sel === 'auto' ? '' : P.model || '';
    el.innerHTML = head('Mô hình', 'Chọn nguồn AI. Không cần khóa: Puter hoặc Pollinations. Có khóa riêng: nhập ở đây (lưu trong trình duyệt) hoặc đặt biến môi trường trên Vercel.', '<button class="btn primary" data-act="test">⚡ Thử kết nối</button>') +
      `<div class="grid c3" style="margin-bottom:16px">${Object.entries(PROVIDERS).map(([k, p]) => `<div class="card click ${sel === k ? 'sel' : ''}" data-act="pick" data-k="${k}"><div class="row between"><b>${esc(p.name)}</b>${k === a.id && sel === 'auto' ? '<span class="badge gold">đang dùng</span>' : ''}${p.keyUrl && S.keys[k] ? '<span class="badge ok">có khóa</span>' : ''}${k === 'server' ? `<span class="badge ${h?.ai?.configured ? 'ok' : 'bad'}">${h?.ai?.configured ? 'đã cấu hình' : 'chưa cấu hình'}</span>` : ''}</div><p class="small">${esc(p.desc)}</p></div>`).join('')}</div>
      <div class="card stack">
        <h3>${esc(P.name)}</h3>
        ${sel === 'auto' ? `<p>Hiện đang dùng: <b>${esc(providerLabel())}</b>.</p>` : ''}
        ${sel === 'server' ? `<p class="small">${h ? (h.ai.configured ? `Máy chủ: ${esc(h.ai.provider)} · ${esc(h.ai.base)} · model mặc định <b>${esc(h.ai.model)}</b>` : 'Chưa đặt LLM_BASE_URL, LLM_API_KEY, LLM_MODEL trên Vercel (Settings → Environment Variables → Redeploy).') : 'Không thấy máy chủ /api.'}</p>` : ''}
        ${P.keyUrl ? `<label class="f"><span>API key${P.keyOptional ? ' (không bắt buộc)' : ''}</span><input type="password" id="mk" value="${esc(S.keys[sel] || '')}" placeholder="dán khóa vào đây" autocomplete="off"><span class="hint">Lấy khóa: <a href="${P.keyUrl}" target="_blank" rel="noopener">${P.keyUrl.replace('https://', '')}</a>. Khóa lưu trong trình duyệt này, gửi qua máy chủ Vercel của bạn tới nhà cung cấp.</span></label>` : ''}
        ${sel === 'custom' ? `<label class="f"><span>Base URL (tương thích OpenAI)</span><input type="url" id="mb" value="${esc(S.customBase)}" placeholder="https://api.together.xyz/v1"></label><label class="f"><span>API key (nếu cần)</span><input type="password" id="mk" value="${esc(S.keys.custom || '')}"></label><label class="row"><input type="checkbox" id="md" ${S.customDirect ? 'checked' : ''}> Gọi thẳng từ trình duyệt (cho máy cục bộ như Ollama/LM Studio — cần bật CORS)</label>` : ''}
        ${sel !== 'auto' ? `<label class="f"><span>Model</span><div class="row"><input type="text" id="mm" class="grow" value="${esc(modelVal)}" placeholder="${esc(ph)}" list="mlist"><button class="btn" data-act="list">Tải danh sách</button></div><datalist id="mlist">${(P.models || []).map((x) => `<option value="${esc(x)}">`).join('')}</datalist><span class="hint">Để trống = mặc định (${esc(ph || '—')}). Tên model thay đổi theo thời gian — bấm "Tải danh sách" để lấy tên đúng.</span></label>` : ''}
        ${sel === 'server' || sel === 'auto' || h?.password ? `<label class="f"><span>Mật khẩu truy cập máy chủ (ACCESS_PASSWORD)</span><input type="password" id="mp" value="${esc(S.password)}" placeholder="${h?.password ? 'máy chủ yêu cầu mật khẩu' : 'chỉ cần khi đã đặt ACCESS_PASSWORD'}"></label>` : ''}
        <div id="testOut" class="small"></div>
      </div>
      <div class="card stack" style="margin-top:14px"><h3>Nâng cao</h3><div class="grid c2">
        <label class="f"><span>Nhiệt độ (temperature): <b id="tv">${S.temperature}</b></span><input type="range" min="0" max="1.5" step="0.05" id="mt" value="${S.temperature}"></label>
        <label class="f"><span>Token tối đa mỗi câu trả lời</span><input type="number" id="mx" value="${S.maxTokens}" min="256" max="64000"></label>
        <label class="f"><span>Cửa sổ ngữ cảnh của model (token)</span><input type="number" id="cw" value="${S.contextWindow}" min="4000" max="2000000" step="1000"></label>
        <label class="f"><span>Tự nén ngữ cảnh khi đạt (%)</span><input type="number" id="ca" value="${Math.round(S.compressAt * 100)}" min="30" max="95"></label>
        <label class="f"><span>Cách gọi công cụ</span><select id="tm"><option value="auto" ${S.toolMode === 'auto' ? 'selected' : ''}>Tự động (function calling, lỗi thì chuyển văn bản)</option><option value="native" ${S.toolMode === 'native' ? 'selected' : ''}>Function calling gốc</option><option value="text" ${S.toolMode === 'text' ? 'selected' : ''}>Văn bản &lt;tool_call&gt; (kiểu Hermes)</option></select></label>
        <label class="f"><span>Mức suy luận (reasoning_effort)</span><select id="re">${['', 'low', 'medium', 'high'].map((x) => `<option value="${x}" ${S.reasoningEffort === x ? 'selected' : ''}>${x || 'không gửi'}</option>`).join('')}</select></label>
        <label class="f"><span>Model cho agent con (để trống = như trên)</span><input type="text" id="sbm" value="${esc(S.subagentModel)}"></label>
        <label class="f"><span>Tự học sau mỗi N lượt (và sau việc ≥5 công cụ)</span><input type="number" id="le" value="${S.learnEvery}" min="2" max="50"></label></div>
        <div class="row">${sw('autoLearn', S.autoLearn)} Vòng tự học (tự lưu bộ nhớ/kỹ năng)</div>
        <div class="row">${sw('autoTitle', S.autoTitle)} Tự đặt tiêu đề phiên bằng AI</div>
        <div class="row">${sw('showReasoning', S.showReasoning)} Hiện phần suy luận (nếu model trả)</div>
        <div class="row"><button class="btn sm" data-act="resettext">Xoá ghi nhớ "model không hỗ trợ tools" (${Object.keys(TextMode.flagged).length})</button></div>
      </div>`;
    const on = (id, f) => { const x = $('#' + id, el); if (x) x.onchange = (e) => { f(e.target); renderNavFoot(); Chat.renderHead?.(); }; };
    on('mk', (t) => { S.keys[sel] = t.value.trim(); Settings.save(); });
    on('mb', (t) => { S.customBase = t.value.trim(); Settings.save(); });
    on('md', (t) => Settings.set('customDirect', t.checked));
    on('mm', (t) => { S.models[sel] = t.value.trim(); Settings.save(); });
    on('mp', (t) => Settings.set('password', t.value));
    on('mx', (t) => Settings.set('maxTokens', clamp(+t.value || 4096, 256, 64000)));
    on('cw', (t) => Settings.set('contextWindow', clamp(+t.value || 64000, 4000, 2e6)));
    on('ca', (t) => Settings.set('compressAt', clamp((+t.value || 70) / 100, 0.3, 0.95)));
    on('tm', (t) => Settings.set('toolMode', t.value));
    on('re', (t) => Settings.set('reasoningEffort', t.value));
    on('sbm', (t) => Settings.set('subagentModel', t.value.trim()));
    on('le', (t) => Settings.set('learnEvery', clamp(+t.value || 8, 2, 50)));
    const mt = $('#mt', el); mt.oninput = () => { $('#tv', el).textContent = mt.value; }; mt.onchange = () => Settings.set('temperature', +mt.value);
  };
  el.onchange = (e) => { const k = e.target.dataset.sw; if (k) Settings.set(k, e.target.checked); };
  bindActs(el, {
    pick: (b) => { Settings.set('provider', b.dataset.k); draw(); renderNavFoot(); },
    resettext: () => { TextMode.flagged = {}; LS.set('textmode', {}); draw(); },
    list: async () => {
      const a = activeProvider(); const out = $('#testOut', el);
      if (a.P.kind === 'puter') { await ensurePuter().catch(() => {}); try { const ms = await puter.ai.listModels(); const ids = (ms || []).map((m) => m.id || m).filter(Boolean); $('#mlist', el).innerHTML = ids.map((x) => `<option value="${esc(x)}">`).join(''); out.innerHTML = `<span class="badge ok">${ids.length} model</span> — gõ vào ô Model để chọn`; } catch (e) { out.textContent = 'Không tải được: ' + e.message; } return; }
      out.innerHTML = '<span class="spin"></span> Đang tải…';
      const headers = { 'content-type': 'application/json' }; if (a.key) headers['x-llm-key'] = a.key; if (S.password) headers['x-access-password'] = S.password;
      try {
        const r = await fetch('/api/models', { method: 'POST', headers, body: JSON.stringify({ provider: a.P.p, baseUrl: a.base }) }); const j = await r.json();
        if (!j.ok) throw new Error(j.error?.message || 'lỗi');
        $('#mlist', el).innerHTML = j.models.map((x) => `<option value="${esc(x)}">`).join('');
        out.innerHTML = `<span class="badge ok">${j.models.length} model</span> — gõ vào ô Model để lọc. ${j.models.slice(0, 12).map(esc).join(', ')}${j.models.length > 12 ? '…' : ''}`;
      } catch (e) { out.innerHTML = `<span class="badge bad">Lỗi</span> ${esc(e.message)}`; }
    },
    test: async () => {
      const out = $('#testOut', el); out.innerHTML = '<span class="spin"></span> Đang gọi thử…';
      try {
        const t0 = Date.now();
        const r = await llmCall({ messages: [{ role: 'system', content: 'Trả lời đúng một từ.' }, { role: 'user', content: 'Nói "OK".' }], noStream: true, maxTokens: 20 });
        out.innerHTML = `<span class="badge ok">✓ Hoạt động</span> ${esc(providerLabel())} trả lời "${esc((r.content || '').slice(0, 60))}" sau ${((Date.now() - t0) / 1000).toFixed(1)}s`;
      } catch (e) { out.innerHTML = `<span class="badge bad">✗ Lỗi</span> ${esc(e.message)}`; }
    },
  });
  draw();
};

/* ---------------- Tính cách ---------------- */
Pages.persona = (el) => {
  const S = Settings.v;
  const draw = () => {
    const all = { ...PERSONALITIES, ...S.customPersonalities };
    el.innerHTML = head('Tính cách', 'SOUL là bản sắc cốt lõi của agent (như SOUL.md của Hermes). Tính cách là lớp phủ giọng điệu có thể đổi nhanh bằng /personality.', '<button class="btn" data-act="sys">👁 Xem system prompt</button>') +
      `<div class="card stack"><h3>SOUL — bản sắc cốt lõi</h3><textarea id="soul" rows="9">${esc(S.soul)}</textarea><div class="row"><button class="btn primary" data-act="savesoul">Lưu</button><button class="btn" data-act="resetsoul">Khôi phục mặc định</button></div></div>
      <div class="page-head" style="margin-top:22px"><div><h1 style="font-size:18px">Tính cách</h1><p>Đang dùng: <b>${esc(S.personality || 'none')}</b></p></div><div class="actions"><button class="btn" data-act="addp">＋ Tính cách riêng</button></div></div>
      <div class="grid c3"><div class="card click ${!S.personality ? 'sel' : ''}" data-act="pp" data-k=""><b>none</b><p class="small">Chỉ dùng SOUL.</p></div>${Object.entries(all).map(([k, v]) => `<div class="card click ${S.personality === k ? 'sel' : ''}" data-act="pp" data-k="${esc(k)}"><div class="row between"><b>${esc(k)}</b>${S.customPersonalities[k] ? '<button class="btn sm ghost" data-act="delp" data-k="' + esc(k) + '">✕</button>' : ''}</div><p class="small">${esc(v.slice(0, 140))}${v.length > 140 ? '…' : ''}</p></div>`).join('')}</div>`;
  };
  bindActs(el, {
    savesoul: () => { Settings.set('soul', $('#soul', el).value.trim() || DEFAULT_SOUL); toast('Đã lưu SOUL', 'ok'); },
    resetsoul: () => { Settings.set('soul', DEFAULT_SOUL); draw(); },
    pp: (b, e) => { if (e.target.closest('[data-act=delp]')) return; Settings.set('personality', b.dataset.k); draw(); },
    delp: (b) => { delete S.customPersonalities[b.dataset.k]; if (S.personality === b.dataset.k) S.personality = ''; Settings.save(); draw(); },
    addp: async () => { const n = await promptBox('Tên tính cách (không dấu)', 'mentor'); if (!n) return; const p = await promptBox('Mô tả giọng điệu', 'Bạn là người hướng dẫn tận tâm. Gợi mở, không giảng giải.', { multiline: true }); if (!p) return; S.customPersonalities[slug(n)] = p; Settings.save(); draw(); },
    sys: () => { const t = buildSystemPrompt({ session: Chat.session, tools: activeTools() }); modal({ title: `System prompt (~${fmtNum(estTokens(t))} token)`, wide: true, body: `<pre style="white-space:pre-wrap;font-size:12.5px;font-family:var(--mono)">${esc(t)}</pre>` }); },
  });
  draw();
};

/* ---------------- Kênh (Telegram gateway) ---------------- */
Pages.channels = (el) => {
  const draw = () => {
    const h = Server.health; const tg = h?.telegram || {};
    const host = location.host;
    el.innerHTML = head('Kênh', 'Trò chuyện với THUDUN-AI ngoài trình duyệt. Bot Telegram chạy trên máy chủ Vercel của bạn (webhook), dùng nguồn AI máy chủ.') +
      `<div class="card stack"><div class="row between"><h3 style="margin:0">✈️ Telegram</h3><span class="badge ${tg.configured ? 'ok' : 'bad'}">${tg.configured ? 'đã có TELEGRAM_BOT_TOKEN' : 'chưa cấu hình'}</span></div>
        <div class="row small"><span class="badge ${h?.ai?.configured ? 'ok' : 'bad'}">AI máy chủ: ${h?.ai?.configured ? 'có' : 'chưa'}</span><span class="badge ${tg.allowedUsers ? 'ok' : 'bad'}">Người được phép: ${tg.allowedUsers || 0}</span><span class="badge ${h?.password ? 'ok' : ''}">ACCESS_PASSWORD: ${h?.password ? 'có' : 'chưa'}</span></div>
        <ol class="steps">
          <li>Mở Telegram, chat với <b>@BotFather</b> → <code class="k">/newbot</code> → đặt tên → nhận <b>token</b>.</li>
          <li>Chat với <b>@userinfobot</b> để biết <b>ID</b> Telegram của bạn (một dãy số).</li>
          <li>Vercel → project → <b>Settings → Environment Variables</b>, thêm: <code class="k">TELEGRAM_BOT_TOKEN</code> = token, <code class="k">TELEGRAM_ALLOWED_USERS</code> = ID của bạn (nhiều ID cách nhau dấu phẩy), <code class="k">ACCESS_PASSWORD</code> = mật khẩu tuỳ ý, cùng 3 biến AI <code class="k">LLM_BASE_URL</code>, <code class="k">LLM_API_KEY</code>, <code class="k">LLM_MODEL</code>. Rồi <b>Deployments → Redeploy</b>.</li>
          <li>Nhập mật khẩu ở mục Mô hình (hoặc ô dưới), bấm <b>Đăng ký webhook</b>. Webhook: <code class="k">https://${esc(host)}/api/telegram</code></li>
          <li>Nhắn bot trên Telegram. Bot tìm web, đọc trang, nhớ ngắn hạn vài lượt gần nhất (<code class="k">/new</code> để xoá).</li></ol>
        <div class="grid c2"><label class="f"><span>Mật khẩu truy cập</span><input type="password" id="cp" value="${esc(Settings.v.password)}"></label><label class="f"><span>Chat ID nhận tin (để trống = ID đầu tiên được phép)</span><input type="text" id="cc" value="${esc(Settings.v.telegramChatId)}"></label></div>
        <div class="row"><button class="btn primary" data-act="setup">Đăng ký webhook</button><button class="btn" data-act="test">Gửi tin thử</button><button class="btn" data-act="refresh">↻ Kiểm tra lại</button></div>
        <div id="cout" class="small"></div></div>
      <div class="card" style="margin-top:14px"><h3>🔔 Thông báo trình duyệt</h3><p>Hiện thông báo khi lịch tự động chạy xong (khi app mở trong nền).</p><div class="row">${sw('notifyBrowser', Settings.v.notifyBrowser)} Bật thông báo <span class="dim small">(quyền: ${'Notification' in window ? Notification.permission : 'không hỗ trợ'})</span></div></div>
      <div class="card" style="margin-top:14px"><h3>Nền tảng khác</h3><p>Discord, Slack, WhatsApp, Signal, Email có trong Hermes Agent gốc (cần tiến trình gateway chạy liên tục). Bản web THUDUN-AI hỗ trợ Telegram qua webhook serverless.</p></div>`;
    $('#cp', el).onchange = (e) => Settings.set('password', e.target.value);
    $('#cc', el).onchange = (e) => Settings.set('telegramChatId', e.target.value.trim());
  };
  el.onchange = async (e) => {
    if (e.target.dataset.sw === 'notifyBrowser') {
      if (e.target.checked && 'Notification' in window && Notification.permission !== 'granted') { const p = await Notification.requestPermission(); if (p !== 'granted') { e.target.checked = false; toast('Trình duyệt chưa cho phép thông báo', 'bad'); return; } }
      Settings.set('notifyBrowser', e.target.checked); draw();
    }
  };
  bindActs(el, {
    refresh: async () => { await Server.check(); draw(); },
    setup: async () => {
      const out = $('#cout', el); out.innerHTML = '<span class="spin"></span>';
      try { const r = await fetch('/api/tg-setup', { headers: { 'x-access-password': Settings.v.password } }); const j = await r.json(); out.innerHTML = j.ok ? `<span class="badge ok">✓ Đã đăng ký</span> Bot @${esc(j.bot?.username || '?')} → ${esc(j.webhook)}` : `<span class="badge bad">✗</span> ${esc(j.error?.message || JSON.stringify(j.setWebhook || j))}`; } catch (e) { out.textContent = e.message; }
    },
    test: async () => { const out = $('#cout', el); out.innerHTML = '<span class="spin"></span>'; const j = await apiPost('/api/notify', { text: '👋 Tin thử từ THUDUN-AI — kết nối Telegram hoạt động!', chat_id: Settings.v.telegramChatId || undefined }); out.innerHTML = j.ok ? '<span class="badge ok">✓ Đã gửi</span>' : `<span class="badge bad">✗</span> ${esc(j.error?.message || 'lỗi')}`; },
  });
  draw();
};

/* ---------------- Thống kê ---------------- */
Pages.analytics = (el) => {
  const days = []; for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5); const k = todayKey(d); days.push([k, Stats.d.days[k] || { prompt: 0, completion: 0, calls: 0, turns: 0, toolCalls: 0 }]); }
  const max = Math.max(1, ...days.map(([, d]) => d.prompt + d.completion));
  const tot = days.reduce((a, [, d]) => ({ t: a.t + d.prompt + d.completion, c: a.c + d.calls, tc: a.tc + d.toolCalls, tu: a.tu + d.turns }), { t: 0, c: 0, tc: 0, tu: 0 });
  const tools = Object.entries(Stats.d.tools).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const skills = Object.entries(Stats.d.skills).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const est = days.some(([, d]) => d.est);
  el.innerHTML = head('Thống kê', '14 ngày gần nhất, trên trình duyệt này.' + (est ? ' Một số số token là ước tính (nhà cung cấp không trả usage).' : '')) +
    `<div class="grid c3" style="margin-bottom:14px">${[['Phiên', Sessions.index.length], ['Token (14 ngày)', fmtNum(tot.t)], ['Lượt gọi LLM', fmtNum(tot.c)], ['Lượt chat', fmtNum(tot.tu)], ['Gọi công cụ', fmtNum(tot.tc)], ['Kỹ năng · Bộ nhớ', `${Skills.list.filter((s) => s.source === 'agent').length} tự tạo · ${Memory.d.user.length + Memory.d.memory.length} mục`]].map(([k, v]) => `<div class="card"><div class="small dim">${k}</div><div class="stat">${v}</div></div>`).join('')}</div>
    <div class="card"><h3>Token mỗi ngày</h3><div class="chart">${days.map(([k, d]) => `<div class="col" title="${k}: ${fmtNum(d.prompt)} vào + ${fmtNum(d.completion)} ra"><i style="height:${Math.round(((d.prompt + d.completion) / max) * 120)}px"></i><span>${k.slice(8)}/${k.slice(5, 7)}</span></div>`).join('')}</div></div>
    <div class="grid c2" style="margin-top:14px"><div class="card"><h3>Công cụ dùng nhiều</h3>${tools.length ? `<table class="t">${tools.map(([n, c]) => `<tr><td>${TOOLS[n]?.icon || '🔧'} ${esc(n)}</td><td style="text-align:right">${c}</td></tr>`).join('')}</table>` : '<p>Chưa có</p>'}</div>
    <div class="card"><h3>Kỹ năng dùng nhiều</h3>${skills.length ? `<table class="t">${skills.map(([n, c]) => `<tr><td>🧩 ${esc(n)}</td><td style="text-align:right">${c}</td></tr>`).join('')}</table>` : '<p>Chưa có</p>'}</div></div>`;
};

/* ---------------- Nhật ký ---------------- */
Pages.logs = (el) => {
  let lv = '';
  const draw = () => {
    const items = Logs.items.filter((x) => !lv || x.level === lv).slice().reverse();
    el.innerHTML = head('Nhật ký', `${Logs.items.length} sự kiện gần nhất`, '<button class="btn" data-act="exp">⬇ Xuất</button><button class="btn danger" data-act="clr">Xoá</button>') +
      `<div class="chips" style="margin-bottom:12px">${[['', 'Tất cả'], ['error', 'Lỗi'], ['warn', 'Cảnh báo'], ['info', 'Thông tin']].map(([k, v]) => `<button class="chip ${lv === k ? 'on' : ''}" data-act="lv" data-k="${k}">${v}</button>`).join('')}</div>
      <div class="card" style="padding:6px 12px">${items.length ? items.map((x) => `<div class="log"><span class="lt">${new Date(x.t).toLocaleString('vi-VN')}</span><span class="lv ${x.level}">${x.level}</span><span class="dim">${esc(x.type)}</span><span class="grow">${esc(x.msg)}${x.data ? `<details><summary class="dim">chi tiết</summary><pre style="white-space:pre-wrap">${esc(x.data)}</pre></details>` : ''}</span></div>`).join('') : '<div class="empty">Trống</div>'}</div>`;
  };
  bindActs(el, { lv: (b) => { lv = b.dataset.k; draw(); }, clr: () => { Logs.items = []; LS.set('logs', []); draw(); }, exp: () => download('thudun-logs.json', JSON.stringify(Logs.items, null, 2), 'application/json') });
  draw();
};

/* ---------------- Hệ thống ---------------- */
Pages.system = (el) => {
  const S = Settings.v;
  const draw = () => {
    el.innerHTML = head('Hệ thống', 'Kiểm tra sức khoẻ (doctor), sao lưu và tuỳ chọn chung.') +
      `<div class="card stack"><div class="row between"><h3 style="margin:0">🩺 Kiểm tra (doctor)</h3><button class="btn primary" data-act="doctor">Chạy kiểm tra</button></div><div id="doc" class="stack small"></div></div>
      <div class="card stack" style="margin-top:14px"><h3>Tuỳ chọn</h3><div class="grid c2">
        <label class="f"><span>Giao diện</span><select id="th"><option value="dark" ${S.theme === 'dark' ? 'selected' : ''}>Tối</option><option value="light" ${S.theme === 'light' ? 'selected' : ''}>Sáng</option></select></label>
        <label class="f"><span>Ngôn ngữ giọng nói (mic & đọc to)</span><input type="text" id="vl" value="${esc(S.voiceLang)}"></label>
        <label class="f"><span>Múi giờ</span><input type="text" id="tz" value="${esc(S.timezone)}"></label></div>
        <div class="row">${sw('ttsAuto', S.ttsAuto)} Tự đọc to câu trả lời</div></div>
      <div class="card stack" style="margin-top:14px"><h3>💾 Sao lưu</h3><p>Mọi dữ liệu (phiên, bộ nhớ, kỹ năng, tệp, lịch) nằm trong trình duyệt này. Xuất ra tệp để chuyển sang máy khác.</p>
        <label class="row small"><input type="checkbox" id="bk"> Kèm API key & mật khẩu trong tệp sao lưu</label>
        <div class="row"><button class="btn primary" data-act="backup">⬇ Xuất sao lưu</button><button class="btn" data-act="restore">⬆ Nhập sao lưu</button><button class="btn danger" data-act="wipe">Xoá toàn bộ dữ liệu</button></div></div>
      <div class="card" style="margin-top:14px"><h3>Giới thiệu</h3><p><b>THUDUN-AI</b> v${APP.version} — web app agent AI tự cải thiện, phỏng theo <a href="https://github.com/NousResearch/hermes-agent" target="_blank" rel="noopener">Hermes Agent</a> của Nous Research (giấy phép MIT). Thư viện kỹ năng Hermes đi kèm giữ nguyên giấy phép MIT.</p>
      <p class="small">Lưu trữ: ${DB.memOnly ? '<span class="badge bad">bộ nhớ tạm (IndexedDB bị chặn — dữ liệu mất khi tải lại)</span>' : '<span class="badge ok">IndexedDB</span>'} · Máy chủ: ${Server.health ? `v${esc(Server.health.version)} ${esc(Server.health.region || '')}` : 'không có'}</p></div>`;
    $('#th', el).onchange = (e) => { Settings.set('theme', e.target.value); document.documentElement.dataset.theme = e.target.value; };
    $('#vl', el).onchange = (e) => Settings.set('voiceLang', e.target.value.trim() || 'vi-VN');
    $('#tz', el).onchange = (e) => { try { new Date().toLocaleString('vi-VN', { timeZone: e.target.value }); Settings.set('timezone', e.target.value.trim()); } catch { toast('Múi giờ không hợp lệ', 'bad'); } };
  };
  el.onchange = (e) => { const k = e.target.dataset.sw; if (k) Settings.set(k, e.target.checked); };
  bindActs(el, {
    doctor: () => runDoctor($('#doc', el)),
    backup: async () => {
      const files = [];
      for (const f of Files.list()) { const d = await DB.get('file:' + f.path); files.push({ path: f.path, binary: typeof d !== 'string', data: typeof d === 'string' ? d : bytesToB64(d) }); }
      const settings = structuredClone(Settings.v); if (!$('#bk', el).checked) { settings.keys = {}; settings.password = ''; }
      const data = { app: 'thudun-ai', version: APP.version, exported: new Date().toISOString(), settings, memory: Memory.d, sessions: await Sessions.all(), sessionIndex: Sessions.index, skillsUser: (await DB.get('skills:user')) || [], skillState: LS.get('skillstate', {}), cron: Cron.jobs, cronRuns: await Cron.runs(), stats: Stats.d, files };
      download(`thudun-backup-${todayKey()}.json`, JSON.stringify(data), 'application/json');
    },
    restore: async () => {
      const [f] = await pickFiles({ multiple: false, accept: '.json' }); if (!f) return;
      const d = safeJSON(await readAsText(f)); if (d?.app !== 'thudun-ai') return toast('Không phải tệp sao lưu THUDUN-AI', 'bad');
      if (!(await confirmBox('Nhập sao lưu sẽ ghi đè dữ liệu hiện tại. Tiếp tục?', { ok: 'Nhập' }))) return;
      const keepKeys = Settings.v.keys, keepPw = Settings.v.password;
      Settings.v = Object.assign(structuredClone(DEFAULT_SETTINGS), d.settings || {}); if (!Object.keys(Settings.v.keys || {}).length) Settings.v.keys = keepKeys; if (!Settings.v.password) Settings.v.password = keepPw; Settings.save();
      Memory.d = d.memory || { memory: [], user: [] }; Memory.save();
      for (const s of d.sessions || []) await DB.set('sess:' + s.id, s);
      Sessions.index = d.sessionIndex || []; Sessions.cache.clear(); Sessions.saveIndex();
      await DB.set('skills:user', d.skillsUser || []); LS.set('skillstate', d.skillState || {});
      Cron.jobs = d.cron || []; Cron.save(); await DB.set('cron:runs', d.cronRuns || []);
      Stats.d = d.stats || Stats.d; Stats.save();
      for (const fl of d.files || []) await Files.write(fl.path, fl.binary ? Uint8Array.from(atob(fl.data), (c) => c.charCodeAt(0)) : fl.data);
      toast('Đã nhập sao lưu — đang tải lại', 'ok'); setTimeout(() => location.reload(), 800);
    },
    wipe: async () => {
      if (!(await confirmBox('Xoá TOÀN BỘ dữ liệu THUDUN-AI trên trình duyệt này (phiên, bộ nhớ, kỹ năng tự tạo, tệp, lịch, cài đặt, khóa API)?', { ok: 'Xoá hết', danger: true }))) return;
      await DB.clear(); Object.keys(localStorage).filter((k) => k.startsWith('thudun.')).forEach((k) => localStorage.removeItem(k)); location.reload();
    },
  });
  draw();
};
function bytesToB64(u8) { let s = ''; const a = new Uint8Array(u8); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); }
async function runDoctor(box) {
  const row = (name) => { const d = document.createElement('div'); d.className = 'row'; d.innerHTML = `<span class="spin"></span><b>${esc(name)}</b><span class="dim grow"></span>`; box.appendChild(d); return (ok, msg) => { d.firstChild.outerHTML = ok === null ? '<span>➖</span>' : ok ? '<span style="color:var(--ok)">✓</span>' : '<span style="color:var(--danger)">✗</span>'; d.lastChild.textContent = msg; }; };
  box.innerHTML = '';
  let r = row('Máy chủ /api/health'); const h = await Server.check(); r(!!h, h ? `v${h.version} · AI máy chủ: ${h.ai.configured ? h.ai.model : 'chưa cấu hình'} · tìm web: ${h.search} · Telegram: ${h.telegram.configured ? 'có' : 'chưa'}` : 'Không gọi được — trang đang chạy ngoài Vercel hoặc thiếu thư mục api/');
  r = row('Nguồn AI'); try { const t0 = Date.now(); const x = await llmCall({ messages: [{ role: 'system', content: 'Trả lời một từ.' }, { role: 'user', content: 'Nói OK' }], noStream: true, maxTokens: 20 }); r(true, `${providerLabel()} → "${(x.content || '').slice(0, 30)}" (${((Date.now() - t0) / 1000).toFixed(1)}s)`); } catch (e) { r(false, e.message); }
  r = row('Gọi công cụ (function calling)'); try { const x = await llmCall({ messages: [{ role: 'system', content: 'Use the tool.' }, { role: 'user', content: 'Call the ping tool with value 42.' }], tools: [fn('ping', 'Ping test', { value: { type: 'integer' } }, ['value'])], noStream: true, maxTokens: 100 }); const ok = x.tool_calls?.[0]?.function?.name === 'ping'; r(ok, ok ? `OK${TextMode.isOn(activeProvider()) ? ' (chế độ văn bản <tool_call>)' : ' (gốc)'}` : 'Model không gọi công cụ — thử model khác hoặc chế độ văn bản'); } catch (e) { r(false, e.message); }
  r = row('Tìm web'); if (!h) r(null, 'Cần máy chủ'); else { const j = await apiPost('/api/search', { query: 'Nous Research Hermes Agent', limit: 3 }).catch((e) => ({ error: { message: e.message } })); r(!!j.results?.length, j.results?.length ? `${j.results.length} kết quả qua ${j.engine}` : j.error?.message || 'Không có kết quả: ' + (j.tried || []).join('; ')); }
  r = row('Đọc trang web'); if (!h) r(null, 'Cần máy chủ'); else { const j = await apiPost('/api/fetch', { url: 'https://example.com' }).catch((e) => ({ error: e.message })); r(!!j.ok, j.ok ? `"${j.title}" qua ${j.via}` : j.error?.message || j.error || 'lỗi'); }
  r = row('Lưu trữ IndexedDB'); try { await DB.set('doctor', Date.now()); const v = await DB.get('doctor'); r(!!v && !DB.memOnly, DB.memOnly ? 'Bị chặn — đang dùng bộ nhớ tạm' : 'OK'); } catch (e) { r(false, e.message); }
  r = row('Thư viện kỹ năng Hermes'); try { const t = Skills.list.find((s) => s.source === 'hermes'); if (t) { t.content = null; await Skills.load(t); } r(!!t, `${Skills.list.filter((s) => s.source === 'hermes').length} kỹ năng · tải nội dung từ GitHub OK`); } catch (e) { r(false, e.message); }
  r = row('JavaScript sandbox'); const js = await runJS('return 6*7'); r(js.result === '42', js.result === '42' ? 'OK' : js.err || 'lỗi');
  const py = document.createElement('div'); py.className = 'row'; py.innerHTML = '<span>🐍</span><b>Python (Pyodide)</b><span class="dim grow">Tải ~10 MB lần đầu</span><button class="btn sm">Thử</button>'; box.appendChild(py);
  py.querySelector('button').onclick = async () => { py.lastElementChild.remove(); const d = py.querySelector('.dim'); d.textContent = 'Đang tải…'; const x = await executeCode({ language: 'python', code: 'import sys\nsum(range(10))' }, (s) => (d.textContent = s)); d.textContent = x.result === '45' ? `OK — ${x.ms} ms` : x.stderr || 'lỗi'; };
}
