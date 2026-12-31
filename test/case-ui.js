// Real mouse and keyboard input: thumbnails, selection, wheel on sliders, save dialog, saving several photos.
// PHOTOS must hold at least 20 photos.
const fs = require('fs'), path = require('path');
module.exports = async ({ js, log, shot, wait, P, win }) => {
  const ok = (n, c, x = '') => { log(c ? 'ok  ' : 'FAIL', n, x); }, wc = win.webContents;
  const key = async (k, m = []) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: m }); wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: m }); await wait(60); };
  const at = s => js(`const e = document.querySelector(${JSON.stringify(s)}); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]`);
  const click = async (s, m = [], n = 1) => { const [x, y] = await at(s); for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x, y, button: 'left', clickCount: n, modifiers: m }); await wait(120); };
  const wheel = async (s, dy, n = 1) => { const [x, y] = await at(s); await wait(350); for (let i = 0; i < n; i++) { wc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy, canScroll: true }); await wait(60); } await wait(500); };
  await js(`await openFolder(${JSON.stringify(P)})`); await wait(3000);
  const t = await js(`return [...document.querySelectorAll('.th')].map(e => { const i = e.querySelector('.im'), b = i.getBoundingClientRect(), r = e.getBoundingClientRect(); return b.bottom <= r.bottom && b.height > 60; })`);
  ok('thumbnails whole', t.length >= 20 && t.every(Boolean), t.length);
  const n = () => js('return S.sel.size'); await click('.th:nth-child(2)'); await key('Down', ['shift']); await key('Right', ['shift']); const cols = await js(`return getComputedStyle(document.querySelector('#grid')).gridTemplateColumns.split(' ').length`); ok('shift+arrows', await n() === cols + 2, `${await n()} of ${cols} columns`); await key('Left', ['shift']); ok('shrinks back', await n() === cols + 1, await n());
  await key('Right'); ok('arrow alone', await n() === 1); await click('.th:nth-child(1)'); await click('.th:nth-child(6)', ['shift']); ok('shift+click', await n() === 6); await key('A', ['control']); ok('ctrl+A', await n() === t.length);
  await click('.th:nth-child(1)'); await key('Right', ['shift']); await shot('ui-list'); const dir = path.join(P, 'out'); fs.mkdirSync(dir, { recursive: true }); fs.readdirSync(dir).forEach(f => fs.unlinkSync(path.join(dir, f)));
  await js(`S.set.batchDir = ${JSON.stringify(dir)}; S.set.out = { fmt: 'jpg', q: 78, max: 1200 }`); await click('#savesel'); await js(`document.querySelector('#dlg').open || 0`);
  const own = await js(`return S.set.batchDir`); await shot('ui-batch'); await click('#dlg .btns button:last-child'); for (let i = 0; i < 60 && fs.readdirSync(dir).filter(f => /jpg$/.test(f)).length < 2; i++) await wait(500); await wait(500); ok('two photos saved', fs.readdirSync(dir).length === 2, own === dir ? '' : 'wrong folder');
  await click('.th:nth-child(1)'); await key('Enter'); for (let i = 0; i < 80 && !await js('return !!D()?.im'); i++) await wait(250); await wait(500);
  const val = s => js(`return +document.querySelector(${JSON.stringify(s)}).value`), sl = await js(`const q = [...document.querySelectorAll('#edits .sl')].find(x => x.textContent === T('Contrast') && x.closest('.step').textContent.includes(T('Camera Settings'))); q.id = 'tsl'; return q.textContent`);
  const v0 = await val('#tsl input[type=range]'); await wheel('#tsl input[type=range]', 120, 3); const v1 = await val('#tsl input[type=range]'); await wheel('#tsl label', -120, 1); const v2 = await val('#tsl input[type=range]');
  ok('wheel changes ' + sl, v1 > v0 && v2 < v1, [v0, v1, v2].join(' > ')); ok('picture follows', await js('return D().edit.cam.con') === v2 && await js('return D().undo.length') > 0);
  await click('#stage'); await click('#save'); ok('save dialog', await js(`return document.querySelector('#dlg').open && !!document.querySelector('#qp')`)); await js(`const q = document.querySelector('#qp'); q.value = 100; q.onchange()`); ok('quality preset', await val('#q') === 100); await wheel('#q', -120, 2); ok('wheel on quality', await val('#q') === 98, await val('#q')); await shot('ui-save'); await click('#dlg .btns button:first-child');
  // right-click: copy settings from one photo, apply to others, compare
  const right = async s => { const [x, y] = await at(s); for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x, y, button: 'right', clickCount: 1 }); await wait(200); }, item = async t => { const ok1 = await js(`const m = [...document.querySelectorAll('#pop .mi:not(.dis)')].find(x => x.textContent.includes(T(${JSON.stringify(t)}))); if (m) m.id = 'mitem'; return !!m`); if (ok1) await click('#mitem'); return ok1; };
  await js(`D().edit.qf.exp = -1; commit(true); await save()`); await right('.th:nth-child(1)'); ok('copy from menu', await item('Copy settings')); await wait(200);
  await click('.th:nth-child(3)'); await click('.th:nth-child(5)', ['shift']); await right('.th:nth-child(4)'); await shot('ui-menu'); ok('apply to three', await item('Apply settings')); await wait(1200);
  ok('settings arrived', await js(`const L = shown().slice(2, 5); return L.every(f => f.side?.edit?.qf.exp === -1 && f.side.edit.cam.con === D().edit.cam.con) && !shown()[5].side?.edit`));
  await click('.th:nth-child(2)'); await click('.th:nth-child(6)', ['shift']); await right('.th:nth-child(2)'); ok('compare from menu', await item('Compare')); for (let i = 0; i < 200 && !await js('return !!cmp?.ready'); i++) await wait(300);
  ok('five side by side', await js(`return cmp.panes.length === 5 && cmp.panes.every(p => p.done && p.img.offsetWidth > 100)`)); await shot('ui-compare5'); await wheel('#cmp .cv', 120, 3); ok('zoom together', await js(`return cmp.view.z > 1.5 && new Set(cmp.panes.map(p => p.img.style.width)).size === 1`)); await key('Escape'); ok('escape closes', await js(`return !cmp && !document.querySelector('#cmp')`));
  log('ALL OK');
};
