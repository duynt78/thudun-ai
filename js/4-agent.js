/* =====================================================================
   Vòng lặp agent, system prompt, nén ngữ cảnh, vòng tự học, agent con, lịch
   ===================================================================== */
const MEMORY_GUIDANCE = 'Bạn có bộ nhớ lâu dài, giữ qua các phiên và được nạp vào đầu mỗi phiên; schema của công cụ memory định nghĩa điều gì thuộc về đó. Kỹ năng được ưu tiên: khi học được điều gì trong lúc làm việc — một quy trình, một cạm bẫy, sở thích và chỉnh sửa của người dùng cho loại việc đó — hãy ghi vào kỹ năng đã dùng hoặc tạo cho việc đó (skill_manage), nơi nó chỉ được nạp khi liên quan. Bộ nhớ là ngoại lệ hẹp cho sự thật áp dụng cho MỌI phiên bất kể việc gì (người dùng là ai, sự thật về môi trường, quy ước thường trực); nó có ngân sách ký tự cứng, nên khi đầy hãy thay hoặc gộp mục cũ thay vì bỏ qua việc lưu. Viết mục dưới dạng sự thật khẳng định, không phải mệnh lệnh: "Người dùng thích câu trả lời ngắn" ✓ — "Luôn trả lời ngắn" ✗ (câu mệnh lệnh sẽ bị đọc lại như chỉ thị ở phiên sau). Điều chỉ đúng trong vài ngày thuộc về lịch sử phiên; quy trình thuộc về kỹ năng.';
const SKILL_STANDARDS = `Chuẩn viết kỹ năng (theo Hermes):
- Frontmatter: name viết thường-gạch-nối (≤64 ký tự); description MỘT câu ≤ 120 ký tự nêu khả năng/khi nào dùng, không từ quảng cáo; version: 0.1.0.
- Thân bài theo thứ tự (bỏ mục không có nội dung): "# Tiêu đề" + 2–3 câu giới thiệu; "## Khi nào dùng"; "## Chuẩn bị"; "## Quy trình" (các bước đánh số, nêu đúng tên công cụ: web_search, web_extract, execute_code, read_file, write_file, patch, search_files, memory, delegate_task, image_generate, cronjob_manage); "## Cạm bẫy"; "## Kiểm tra" (một bước chứng minh đã làm đúng).
- Cụ thể: URL API chính xác, tham số, mẫu code ngắn chạy được. Không chép lan man.`;

function toolGroupsText() {
  return Object.entries(TOOLSETS).filter(([k]) => Settings.v.toolsets[k]).map(([, t]) => t.name.toLowerCase()).join(', ');
}

function buildSystemPrompt({ session = null, tools = [], mode = 'main' } = {}) {
  const S = Settings.v;
  const names = new Set(tools.map((t) => t.function.name));
  const a = activeProvider();
  const parts = [S.soul?.trim() || DEFAULT_SOUL];
  const pers = S.personality && (S.customPersonalities[S.personality] || PERSONALITIES[S.personality]);
  if (pers && mode !== 'refine') parts.push('# Tính cách đang bật\n' + pers);
  const now = new Date();
  const when = now.toLocaleString('vi-VN', { timeZone: S.timezone, weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  parts.push(`# Môi trường
- Bạn chạy trong web app THUDUN-AI (trình duyệt + máy chủ Vercel). Không có terminal/shell thật, không cài phần mềm lên máy người dùng.
- Nhóm công cụ đang bật: ${toolGroupsText() || 'không'}.
- Thời gian hiện tại: ${when} (${S.timezone}).
- Model: ${a.model || '(mặc định)'} qua ${a.P.name}.
- Không gian tệp ảo /workspace: ${Files.list().length} tệp${names.has('search_files') ? ' (search_files để xem)' : ''}.`);
  if (names.has('memory')) {
    parts.push(`# Bộ nhớ\n${MEMORY_GUIDANCE}\n<memory usage="${Memory.usage('memory')}">\n${Memory.block('memory') || '(trống)'}\n</memory>\n<user_profile usage="${Memory.usage('user')}">\n${Memory.block('user') || '(trống)'}\n</user_profile>`);
  } else if (Memory.d.user.length || Memory.d.memory.length) {
    parts.push(`# Điều đã biết về người dùng\n${Memory.block('user')}\n${Memory.block('memory')}`);
  }
  if (names.has('skill_view')) {
    const list = Skills.enabled().map((s) => `- ${s.name}${s.category ? ` [${s.category}]` : ''}: ${String(s.description || '').slice(0, 120)}`).join('\n');
    parts.push(`# Kỹ năng
Khi bạn tìm ra một quy trình không tầm thường, hãy ghi lại bằng skill_manage để dùng lại. Trước khi trả lời, quét danh sách kỹ năng dưới đây; nếu có kỹ năng khớp với việc, gọi skill_view để nạp rồi làm theo. Kỹ năng gắn nguồn Hermes được viết cho bản CLI: lệnh terminal/curl → thay bằng web_extract (đọc URL/API JSON) và execute_code.
<available_skills>
${list || '(chưa có)'}
</available_skills>`);
  }
  if (names.has('session_search')) parts.push('# Phiên cũ\nKhi người dùng nhắc tới điều đã bàn trước đó hoặc bạn nghi có ngữ cảnh từ phiên khác, dùng session_search để nhớ lại trước khi bắt họ nhắc lại.');
  if (names.has('todo_list')) parts.push('# Lập kế hoạch\nViệc từ 3 bước trở lên: dùng todo_list để lập danh sách và cập nhật trạng thái khi làm.');
  if (session?.goal) parts.push('# Mục tiêu thường trực (người dùng đặt bằng /goal)\n' + session.goal + '\nTiếp tục hướng tới mục tiêu này qua các lượt cho tới khi đạt; báo khi đã đạt.');
  if (session?.summary) parts.push('# Tóm tắt phần hội thoại trước (đã nén để tiết kiệm ngữ cảnh)\n' + session.summary);
  parts.push(`# Định dạng
Trả lời bằng ngôn ngữ của người dùng (mặc định tiếng Việt có dấu). Markdown gọn gàng. Dùng thông tin từ web thì ghi nguồn [tiêu đề](URL). Ảnh từ image_generate: chèn markdown ảnh trả về. Tệp đã tạo: nêu đường dẫn để người dùng mở ở mục Tệp. Không bịa kết quả công cụ; công cụ lỗi thì nói rõ và thử cách khác.`);
  return parts.join('\n\n');
}

/* ---- dựng ngữ cảnh gửi LLM từ phiên ---- */
function repairToolPairs(msgs) {
  const out = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (m.role === 'tool') continue;
    out.push(m);
    if (m.role === 'assistant' && m.tool_calls?.length) {
      const have = new Map();
      let j = i + 1;
      while (j < msgs.length && msgs[j].role === 'tool') { have.set(msgs[j].tool_call_id, msgs[j]); j++; }
      for (const c of m.tool_calls) out.push(have.get(c.id) || { role: 'tool', tool_call_id: c.id, name: c.function.name, content: '{"error":"Đã dừng trước khi công cụ chạy xong"}' });
      i = j - 1;
    }
  }
  return out;
}
function toLLM(m, withImages) {
  if (m.role === 'user') {
    let text = m.content || '';
    if (m.files?.length) text += `\n\n[Tệp đính kèm đã lưu trong /workspace: ${m.files.join(', ')}]`;
    if (m.images?.length && withImages) return { role: 'user', content: [{ type: 'text', text: text || 'Xem ảnh.' }, ...m.images.map((im) => ({ type: 'image_url', image_url: { url: im.data } }))] };
    if (m.images?.length) text += `\n[${m.images.length} ảnh đã gửi trước đó]`;
    return { role: 'user', content: text };
  }
  if (m.role === 'assistant') { const o = { role: 'assistant', content: m.content || '' }; if (m.tool_calls?.length) o.tool_calls = m.tool_calls; return o; }
  return { role: 'tool', tool_call_id: m.tool_call_id, name: m.name, content: m.content };
}
function buildContext(session) {
  const raw = session.messages.slice(session.compressedUpto || 0).filter((m) => ['user', 'assistant', 'tool'].includes(m.role) && !m.local);
  const msgs = repairToolPairs(raw);
  const imgUsers = msgs.map((m, i) => (m.role === 'user' && m.images?.length ? i : -1)).filter((i) => i >= 0).slice(-2);
  return msgs.map((m, i) => toLLM(m, imgUsers.includes(i)));
}

/* ---- thực thi công cụ ---- */
async function executeToolCalls(calls, ctx, onEvent) {
  const out = new Array(calls.length);
  const runOne = async (c, i) => {
    const name = c.function.name; const T = TOOLS[name];
    const args = safeJSON(c.function.arguments || '{}');
    const msg = { id: uid('m_'), role: 'tool', tool_call_id: c.id, name, ts: Date.now() };
    onEvent?.({ type: 'tool_start', call: c, args });
    let result; let ok = true; const t0 = performance.now();
    if (!T) { ok = false; result = { error: `Công cụ "${name}" không tồn tại. Hiện có: ${[...ctx.allowed].join(', ')}` }; }
    else if (args === null || typeof args !== 'object') { ok = false; result = { error: 'Tham số không phải JSON hợp lệ: ' + String(c.function.arguments).slice(0, 300) }; }
    else if (!ctx.allowed.has(name)) { ok = false; result = { error: `Công cụ "${name}" đang tắt trong phiên này.` }; }
    else {
      try { result = await T.run(args, { ...ctx, progress: (s) => onEvent?.({ type: 'tool_progress', call: c, text: s }) }); }
      catch (e) { if (e.name === 'AbortError') throw e; ok = false; result = { error: e.message || String(e) }; }
    }
    Stats.tool(name);
    const str = typeof result === 'string' ? result : JSON.stringify(result);
    msg.content = truncate(str, 16000);
    msg.ok = ok && !(result && (result.success === false || result.error));
    msg.ms = Math.round(performance.now() - t0);
    if (!msg.ok) Logs.warn('tool', `${name} lỗi`, result?.error || str);
    onEvent?.({ type: 'tool_end', call: c, msg, result });
    out[i] = { msg, llm: { role: 'tool', tool_call_id: c.id, name, content: msg.content } };
  };
  // Giữ đúng thứ tự gọi; các lệnh liền nhau an toàn để chạy song song (chỉ đọc) được gộp thành một đợt.
  let batch = [];
  const flush = async () => { if (batch.length) { await Promise.all(batch.map(([c, i]) => runOne(c, i))); batch = []; } };
  for (let i = 0; i < calls.length; i++) {
    if (ctx.signal?.aborted) break;
    const c = calls[i];
    if (TOOLS[c.function.name]?.parallel) { batch.push([c, i]); continue; }
    await flush();
    await runOne(c, i);
  }
  await flush();
  return out.filter(Boolean);
}

/** Vòng lặp agent: gọi LLM → chạy công cụ → lặp tới khi có câu trả lời cuối. */
async function agentLoop({ session = null, work, tools, ctx, maxIter = 30, onEvent, signal, override, persist = true }) {
  let iter = 0, toolCount = 0, final = '';
  while (true) {
    if (signal?.aborted) throw new DOMException('Đã dừng', 'AbortError');
    iter++;
    const over = iter > maxIter;
    if (over) work.push({ role: 'user', content: '[Hệ thống] Đã dùng hết số bước công cụ cho lượt này. Tóm tắt kết quả hiện có và trả lời người dùng ngay, không gọi công cụ.' });
    const asst = { id: uid('m_'), role: 'assistant', content: '', ts: Date.now() };
    onEvent?.({ type: 'assistant_start', msg: asst });
    const res = await llmCall({
      messages: work, tools: over ? [] : tools, signal, override,
      onDelta: (d) => { asst.content = d.content || ''; if (d.reasoning) asst.reasoning = d.reasoning; onEvent?.({ type: 'delta', msg: asst }); },
    });
    asst.content = res.content || '';
    if (res.reasoning) asst.reasoning = res.reasoning;
    asst.meta = { model: res.model, provider: res.provider, ms: res.ms, usage: res.usage };
    if (session) session.tokens = (session.tokens || 0) + (res.usage?.prompt_tokens || 0) + (res.usage?.completion_tokens || 0);
    const calls = over ? [] : (res.tool_calls || []).filter((c) => c.function?.name).map((c) => ({ id: c.id || uid('call_'), type: 'function', function: { name: c.function.name, arguments: c.function.arguments || '{}' } }));
    if (calls.length) asst.tool_calls = calls;
    work.push(toLLM(asst));
    if (persist && session) session.messages.push(asst);
    onEvent?.({ type: 'assistant_done', msg: asst });
    if (!calls.length) { final = asst.content; break; }
    const results = await executeToolCalls(calls, { ...ctx, signal }, onEvent);
    for (const r of results) { work.push(r.llm); if (persist && session) session.messages.push(r.msg); }
    toolCount += calls.length;
    if (persist && session) Sessions.save(session);
  }
  return { final, iter, toolCount };
}

function headlessCtx(extra = {}) {
  return {
    depth: 0, session: null, onTodos: null,
    ask: async () => '(Không có người dùng trực tiếp để hỏi. Tự chọn phương án hợp lý nhất và ghi rõ giả định.)',
    approve: async (t, d, kind) => Settings.v.approval === 'yolo' || (Settings.v.approval === 'smart' && !['send', 'delete'].includes(kind)),
    ...extra,
  };
}

/* ---- agent con (delegate_task) ---- */
async function runSubagent(task, sets, parent, n) {
  const tools = activeTools({ only: sets, exclude: ['delegate_task', 'clarify', 'send_message', 'cronjob_manage', 'memory', 'todo_list', 'skill_manage'] });
  const sys = buildSystemPrompt({ tools, mode: 'sub' }) + `\n\n# Vai trò\nBạn là agent con #${n} của THUDUN-AI, làm việc độc lập với ngữ cảnh riêng. Không hỏi lại người dùng. Hoàn thành nhiệm vụ rồi kết thúc bằng BÁO CÁO ngắn gọn: kết quả chính, dữ kiện quan trọng kèm nguồn (URL), tệp đã tạo, điều chưa chắc chắn.`;
  const work = [{ role: 'system', content: sys }, { role: 'user', content: `Nhiệm vụ: ${task.goal}\n\nNgữ cảnh từ agent chính:\n${task.context || '(không có)'}` }];
  const ctx = headlessCtx({ depth: 1, allowed: new Set(tools.map((t) => t.function.name)), session: null });
  const t0 = Date.now();
  parent.progress?.(`#${n} bắt đầu: ${task.goal.slice(0, 80)}`);
  try {
    const r = await agentLoop({
      work, tools, ctx, maxIter: Settings.v.subagentMaxIter || 14, signal: parent.signal, persist: false,
      override: Settings.v.subagentModel ? { model: Settings.v.subagentModel } : undefined,
      onEvent: (e) => { if (e.type === 'tool_start') parent.progress?.(`#${n} ${TOOLS[e.call.function.name]?.icon || '🔧'} ${TOOLS[e.call.function.name]?.brief?.(e.args || {})?.toString().slice(0, 90) || e.call.function.name}`); },
    });
    parent.progress?.(`#${n} xong (${r.toolCount} công cụ, ${Math.round((Date.now() - t0) / 1000)}s)`);
    return { task: task.goal, status: 'done', report: r.final || '(không có báo cáo)', tool_calls: r.toolCount, seconds: Math.round((Date.now() - t0) / 1000) };
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    parent.progress?.(`#${n} lỗi: ${e.message}`);
    return { task: task.goal, status: 'error', error: e.message };
  }
}

/* ---- nén ngữ cảnh ---- */
function transcriptOf(msgs, maxChars = 60000) {
  const lines = [];
  for (const m of msgs) {
    if (m.role === 'user') lines.push('NGƯỜI DÙNG: ' + Sessions.textOf(m));
    else if (m.role === 'assistant') { if (m.content) lines.push('TRỢ LÝ: ' + m.content); (m.tool_calls || []).forEach((c) => lines.push(`  [gọi ${c.function.name}] ${String(c.function.arguments).slice(0, 300)}`)); }
    else if (m.role === 'tool') lines.push(`  [kết quả ${m.name}] ${String(m.content).slice(0, 500)}`);
  }
  let t = lines.join('\n');
  if (t.length > maxChars) t = '…' + t.slice(-maxChars);
  return t;
}
function contextTokens(session) { return estTokens(buildSystemPrompt({ session, tools: activeTools() })) + estTokens(buildContext(session)) + estTokens(activeTools()); }
async function compressSession(session, { force = false, keepTurns = 3 } = {}) {
  const S = Settings.v;
  if (!force && contextTokens(session) < S.contextWindow * S.compressAt) return false;
  const msgs = session.messages; const start = session.compressedUpto || 0;
  let users = 0, cut = -1;
  for (let i = msgs.length - 1; i >= start; i--) if (msgs[i].role === 'user') { users++; if (users === keepTurns + 1) { cut = i + 1; while (cut < msgs.length && msgs[cut].role !== 'user') cut++; break; } }
  if (cut <= start || cut >= msgs.length) return false;
  const old = msgs.slice(start, cut).filter((m) => ['user', 'assistant', 'tool'].includes(m.role));
  if (!old.length) return false;
  const r = await llmCall({
    messages: [
      { role: 'system', content: 'Bạn nén lịch sử hội thoại cho một agent AI. Viết bản tóm tắt súc tích (≤ 400 từ, cùng ngôn ngữ hội thoại) giữ lại: mục tiêu của người dùng, quyết định đã chốt, dữ kiện/số liệu/URL quan trọng, tệp đã tạo, việc đang dở và bước tiếp theo, sở thích người dùng thể hiện. Không thêm thông tin mới, không lời dẫn.' },
      { role: 'user', content: (session.summary ? 'Tóm tắt các phần trước nữa:\n' + session.summary + '\n\n' : '') + 'Đoạn hội thoại cần nén:\n' + transcriptOf(old) },
    ], noStream: true, maxTokens: 1200, temperature: 0.2,
  });
  if (!r.content?.trim()) return false;
  session.summary = r.content.trim();
  msgs.splice(cut, 0, { id: uid('m_'), role: 'notice', local: true, content: `🗜️ Đã nén ${old.length} tin nhắn trước vào bản tóm tắt để tiết kiệm ngữ cảnh`, ts: Date.now() });
  session.compressedUpto = cut;
  Sessions.save(session);
  Logs.info('compress', `Nén ${old.length} tin nhắn (phiên ${session.title})`);
  return true;
}

/* ---- vòng tự học (review sau lượt → bộ nhớ/kỹ năng) ---- */
async function refineSession(session, { onEvent } = {}) {
  const tools = activeTools({ only: ['memory', 'skills'] }).filter((t) => t.function.name !== 'skills_list');
  if (!tools.length) return { saved: [] };
  const from = session.lastRefine || 0;
  const recent = session.messages.slice(from).filter((m) => ['user', 'assistant', 'tool'].includes(m.role));
  if (recent.length < 2) return { saved: [], note: 'Chưa có gì mới để học.' };
  const sys = buildSystemPrompt({ tools, mode: 'refine' }) + `\n\n# Nhiệm vụ: tự xem lại và rút kinh nghiệm
Bạn đang xem lại một đoạn hội thoại vừa diễn ra (người dùng không thấy bước này). Rút ra điều đáng lưu lâu dài:
1. Sự thật bền vững về người dùng (tên, vai trò, sở thích, cách giao tiếp, chỉnh sửa họ đưa ra) → memory target="user". Chỉ điều họ thực sự nói/thể hiện, không suy diễn.
2. Quy trình không tầm thường vừa làm được, cạm bẫy vừa gặp, sở thích người dùng cho LOẠI việc này → tạo hoặc vá kỹ năng (skill_manage). Nếu đã có kỹ năng liên quan thì patch thay vì tạo mới.
3. Không lưu: chuyện vặt một lần, dữ kiện chỉ đúng vài ngày, nội dung đã có sẵn trong bộ nhớ/kỹ năng.
Nếu không có gì đáng lưu, trả lời "Không có gì mới" và không gọi công cụ. Cuối cùng trả lời 1–2 câu liệt kê đã lưu gì.
${SKILL_STANDARDS}`;
  const work = [{ role: 'system', content: sys }, { role: 'user', content: 'Đoạn hội thoại cần xem lại:\n' + transcriptOf(recent, 30000) }];
  const saved = [];
  const ctx = headlessCtx({ allowed: new Set(tools.map((t) => t.function.name)), approve: async () => false });
  const r = await agentLoop({
    work, tools, ctx, maxIter: 6, persist: false,
    onEvent: (e) => { if (e.type === 'tool_end' && e.msg.ok && ['memory', 'skill_manage'].includes(e.call.function.name)) { const a = safeJSON(e.call.function.arguments, {}); saved.push(e.call.function.name === 'memory' ? `bộ nhớ (${a.target}): ${(a.content || a.old_text || '').slice(0, 60)}` : `kỹ năng ${a.action} ${a.name}`); } onEvent?.(e); },
  });
  session.lastRefine = session.messages.length;
  Sessions.save(session);
  if (saved.length) Logs.info('learn', 'Tự học: ' + saved.join('; '));
  return { saved, final: r.final };
}

async function autoTitle(session) {
  if (session.titled) return;
  const first = session.messages.find((m) => m.role === 'user');
  if (!first) return;
  session.title = (first.content || 'Ảnh').replace(/\s+/g, ' ').slice(0, 60);
  session.titled = true; Sessions.save(session);
  if (!Settings.v.autoTitle) return;
  const ans = session.messages.find((m) => m.role === 'assistant' && m.content);
  try {
    const r = await llmCall({ messages: [{ role: 'system', content: 'Đặt tiêu đề rất ngắn (3–7 từ) cho cuộc trò chuyện, cùng ngôn ngữ với người dùng. Chỉ trả về tiêu đề, không dấu ngoặc kép, không dấu chấm cuối.' }, { role: 'user', content: `Người dùng: ${(first.content || '').slice(0, 600)}\nTrợ lý: ${(ans?.content || '').slice(0, 400)}` }], noStream: true, maxTokens: 40, temperature: 0.3 });
    const t = (r.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/["'“”*#`]/g, '').split('\n').map((x) => x.trim()).filter(Boolean)[0];
    if (t && t.length < 90) { session.title = t; Sessions.save(session); }
  } catch {}
}

/* ---- chạy lịch tự động ---- */
const CronRunner = {
  running: new Set(), busy: false,
  start() { setInterval(() => this.tick(), 30000); setTimeout(() => this.tick(), 5000); },
  async tick() {
    if (this.busy) return; this.busy = true;
    try {
      const now = Date.now();
      for (const j of Cron.jobs) {
        if (!j.enabled || this.running.has(j.id)) continue;
        if (!j.nextRun) { j.nextRun = Cron.next(j); Cron.save(); if (!j.nextRun) continue; }
        if (j.nextRun > now) continue;
        if (now - j.nextRun > 24 * 3600e3 && j.sched?.type !== 'once') { j.lastStatus = 'bỏ qua (lỡ > 24 giờ)'; j.nextRun = Cron.next(j, now); Cron.save(); continue; }
        await this.runJob(j, now - j.nextRun > 5 * 60e3 ? 'chạy bù' : 'đúng lịch');
      }
    } finally { this.busy = false; }
  },
  async runJob(j, reason = 'thủ công') {
    if (this.running.has(j.id)) return;
    this.running.add(j.id); Bus.emit('cron');
    const t0 = Date.now(); let output = '', status = 'ok';
    Logs.info('cron', `Bắt đầu "${j.name}" (${reason})`);
    try {
      const tools = activeTools({ exclude: ['clarify', 'send_message', 'cronjob_manage', 'todo_list'] });
      const pre = (await Promise.all((j.skills || []).map((n) => Skills.get(n)).filter(Boolean).map((s) => Skills.load(s).catch(() => null)))).filter((s) => s?.content).map((s) => `\n\n## Kỹ năng nạp sẵn: ${s.name}\n${s.content}`).join('');
      const sys = buildSystemPrompt({ tools, mode: 'cron' }) + `\n\n# Chế độ tác vụ theo lịch\nBạn đang chạy tác vụ tự động "${j.name}". Không có người dùng trực tiếp, không hỏi lại. Kết quả cuối cùng của bạn được gửi nguyên văn tới người dùng${j.deliver === 'telegram' ? ' qua Telegram (văn bản thuần, gọn)' : ' trong hộp Kết quả của app'}. Chỉ trả về nội dung kết quả, không lời dẫn.` + pre;
      const work = [{ role: 'system', content: sys }, { role: 'user', content: j.prompt }];
      const r = await agentLoop({ work, tools, ctx: headlessCtx({ allowed: new Set(tools.map((t) => t.function.name)) }), maxIter: Math.min(Settings.v.maxIterations, 20), persist: false });
      output = r.final || '(không có nội dung)';
      if (j.deliver === 'telegram') {
        const d = await apiPost('/api/notify', { text: `⏰ ${j.name}\n\n${output}`, chat_id: Settings.v.telegramChatId || undefined }).catch((e) => ({ ok: false, error: { message: e.message } }));
        if (!d.ok) { status = 'gửi Telegram lỗi'; output += `\n\n_(Không gửi được Telegram: ${d.error?.message})_`; }
      }
      if (Settings.v.notifyBrowser && 'Notification' in window && Notification.permission === 'granted') new Notification('THUDUN-AI · ' + j.name, { body: output.replace(/[#*_`]/g, '').slice(0, 180) });
    } catch (e) { status = 'lỗi'; output = 'Lỗi: ' + e.message; Logs.error('cron', `"${j.name}" lỗi`, e.message); }
    j.lastRun = Date.now(); j.lastStatus = status; j.runs = (j.runs || 0) + 1;
    if (j.sched?.type === 'once') { j.enabled = false; j.nextRun = null; } else j.nextRun = Cron.next(j, Date.now());
    Cron.save(); this.running.delete(j.id);
    await Cron.addRun({ id: uid('r_'), job: j.id, name: j.name, t: t0, ms: Date.now() - t0, status, reason, output });
    toast(`⏰ ${j.name}: ${status === 'ok' ? 'xong' : status}`, status === 'ok' ? 'ok' : 'bad');
    Bus.emit('cron');
  },
};
