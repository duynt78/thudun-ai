/* =====================================================================
   Khởi động
   ===================================================================== */
async function boot() {
  renderNav();
  $('#menuBtn').onclick = () => document.body.classList.toggle('nav-open');
  $('#scrim').onclick = () => document.body.classList.remove('nav-open');
  Bus.on('cron', () => { renderNavFoot(); if (Router.cur === 'cron') Pages.cron._draw?.(); });
  Bus.on('settings', () => renderNavFoot());
  Bus.on('health', () => renderNavFoot());
  const md = ensureMarkdown();
  const hc = Server.check();
  const sk = Skills.init().catch((e) => Logs.error('skills', e.message));
  await Promise.race([Promise.all([hc, md]), sleep(3500)]);
  renderNavFoot();
  window.addEventListener('hashchange', () => Router.render());
  await Router.render();
  md.then(() => { if (Router.cur === 'chat' && !Chat.busy) Chat.renderMessages(); });
  sk.then(() => { if (Router.cur === 'skills') Router.render(); });
  hc.then(() => { renderNavFoot(); if (Router.cur === 'chat' && !Chat.session) Chat.renderMessages(); });
  CronRunner.start();
  setInterval(() => Server.check(), 5 * 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) CronRunner.tick(); });
  Logs.info('app', `THUDUN-AI v${APP.version} khởi động`);
}
boot();
