// UI test driver: loaded by main.js when NATIV_TEST is set (development only)
const fs = require('fs'), path = require('path'), P = process.env.PHOTOS, SH = process.env.SHOTS;
module.exports = async (win, app) => {
  const js = c => win.webContents.executeJavaScript(`(async()=>{${c}})()`), wait = ms => new Promise(r => setTimeout(r, ms));
  const shot = async n => { await wait(400); fs.writeFileSync(path.join(SH, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('console-message', e => { if (['warning', 'error'].includes(e.level)) log('[console]', e.message.slice(0, 600)); });
  const t0 = Date.now(), log = (...a) => { const l = [((Date.now() - t0) / 1000).toFixed(1) + 's', ...a].join(' '); if (process.env.LOGFILE) fs.appendFileSync(process.env.LOGFILE, l + '\n'); else console.log(l); };
  try { while (!await js('return !!window.READY').catch(() => 0)) await wait(100); await require(path.resolve(process.env.CASE))({ js, wait, shot, log, P, win }); } catch (e) { log('FAIL', e.stack || e); }
  app.exit(0);
};
