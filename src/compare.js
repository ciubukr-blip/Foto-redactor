'use strict';
// ---------------- right-click menu of the photo list ----------------
const savedEdit = async p => S.docs.find(x => x.path === p && x.edit)?.edit || (await api.sideGet(p))?.edit;
async function copyFrom(p) {
  let e = await savedEdit(p); if (!e) { msg(T('Opening...'), 0); try { const im = await loadImage(p); e = im.start || newEdit(im.rot); eng.free(im); } catch (x) { return msg(String(x.message || x), 5000); } } // may carry Capture NX 2 edits
  S.clip = portable(e); S.clipName = base(p); msg(`${T('Settings copied from')} ${base(p)}. ${T('Select other photos, right-click, Apply settings.')}`, 4500);
}
const fileErr = e => msg('⚠ ' + (/BADNAME/.test(e) ? T('This name cannot be used') : /EXISTS/.test(e) ? T('A file with this name already exists') : String(e.message || e).replace(/^.*Error: /, '')), 6000);
async function renamePhoto(f) {
  const v = await ask(T('Rename') + ' – ' + f.name, f.name); if (!v || v === f.name) return; const ext = f.name.slice(f.name.lastIndexOf('.')), name = v.toLowerCase().endsWith(ext.toLowerCase()) ? v : v + ext;
  try { const to = await api.rename(f.path, name), d = S.docs.find(x => x.path === f.path); if (d) { d.path = to; d.name = name; } if (S.sel.delete(f.path)) S.sel.add(to); f.path = to; f.name = name; drawGrid(); drawTabs(); drawMeta(); drawStatus(); } catch (e) { fileErr(e); }
}
async function newFolder() { if (!S.folder) return; const v = await ask(T('New Folder'), ''); if (v) try { await api.mkdir(S.folder.dir, v); const r = await api.list(S.folder.dir); S.folder.dirs = r.dirs; drawFolders(); drawGrid(); } catch (e) { fileErr(e); } }
async function protect(L, on) { try { for (const f of L) { await api.protect(f.path, on); f.locked = on; } } catch (e) { fileErr(e); } drawGrid(); }
function photoMenu(f, x, y) { // same order as in Capture NX 2
  if (!S.sel.has(f.path)) selectTo(shown().indexOf(f)); S.lastArea = 'browser'; const L = shown().filter(q => S.sel.has(q.path)), n = L.length, can = n >= 2 && n <= 5, B = fn => () => { S.lastArea = 'browser'; fn(); };
  popup({ getBoundingClientRect: () => ({ left: x, top: y, bottom: y }) }, [
    { l: 'Open in Editor', f: async () => { for (const q of L.slice(0, 8)) await openFile(q.path); } }, can ? { l: `${T('Compare Images')} (${n})`, sub: [{ l: 'In Editor (edit side by side)', f: () => tile(L.map(q => q.path)) }, { l: 'Full screen (zoom together)', f: () => compare(L) }] } : { l: 'Compare (select 2 to 5 photos)', dis: true },
    { l: 'Rename...', dis: n !== 1, f: () => renamePhoto(f) }, { l: 'Protect File', c: L.every(q => q.locked), f: () => protect(L, !L.every(q => q.locked)) }, 0, { l: 'New Folder...', f: newFolder }, 0,
    { l: 'Copy settings', f: () => copyFrom(f.path) }, { l: S.clip ? `${T('Apply settings')} (${S.clipName || T('Copied adjustments')}) → ${n} ${T('images')}` : 'Apply settings', dis: !S.clip, f: B(pasteAdj) },
    { l: 'Save Adjustments...', f: async () => { const e = await savedEdit(f.path); e ? saveSettingsFile(e, f.path) : msg(T('This photo has no adjustments yet')); } }, { l: 'Load Adjustments...', f: () => loadSettingsFile(true) }, 0, { l: 'Save as JPEG...', f: B(batch) }, { l: 'Show in folder', f: () => api.reveal(f.path) }]);
}
$('#grid').addEventListener('contextmenu', e => { const c = e.target.closest('.th'); e.preventDefault(); if (c) photoMenu(c.f, e.clientX, e.clientY); else if (S.folder) popup({ getBoundingClientRect: () => ({ left: e.clientX, top: e.clientY, bottom: e.clientY }) }, [{ l: 'New Folder...', f: newFolder }, { l: 'Load Adjustments...', dis: !S.sel.size, f: () => loadSettingsFile(true) }]); });

// ---------------- photos side by side in the editor, as windows ----------------
// The live canvas sits in the window of the active photo; the others show their last picture until they are clicked.
const stageHome = [$('#stage').parentNode, $('#stage').nextSibling], tiles = el('div', { id: 'tiles' }); stageHome[0].insertBefore(tiles, $('#stage'));
function drawTiles() {
  tiles.style.display = S.tile ? 'grid' : 'none'; document.body.classList.toggle('tiled', !!S.tile); if (!S.tile) { if ($('#stage').parentNode !== stageHome[0]) stageHome[0].insertBefore($('#stage'), stageHome[1]); return; }
  const n = S.tile.length; tiles.style.gridTemplateColumns = `repeat(${n === 4 ? 2 : Math.min(3, n)},1fr)`;
  for (const d of S.tile) { d.win ||= tileWin(d); d.win.classList.toggle('on', d === S.cur); d.win.querySelector('b').textContent = (dirty(d) ? '• ' : '') + d.name; if (d.win.parentNode !== tiles) tiles.append(d.win); } for (const w of [...tiles.children]) if (!S.tile.some(d => d.win === w)) w.remove();
  if (S.tile.includes(S.cur)) { const b = S.cur.win.querySelector('.wb'); if ($('#stage').parentNode !== b) b.append($('#stage')); }
}
function tileWin(d) { const w = el('div', { className: 'win' }, el('header', {}, el('b', {}), el('span', {}), el('button', { className: 'ic', title: T('Close'), onclick: e => { e.stopPropagation(); closeDoc(d); } }, '×')), el('div', { className: 'wb' }, el('canvas', { className: 'snap' }))); w.addEventListener('pointerdown', e => { if (d !== S.cur && !e.target.closest('button')) { e.preventDefault(); e.stopPropagation(); activate(d); } }, true); return w; }
function snapTile(d) { if (!d?.win || !d.im || !d.edit || d !== S.cur) return; paint(); const c = d.win.querySelector('.snap'), s = $('#cv'); c.width = s.width; c.height = s.height; c.getContext('2d').drawImage(s, 0, 0); } // same tick as the drawing, so the canvas is still filled
function tileSwitch(d) { if (!S.tile) return; if (!S.tile.includes(d)) return untile(true); if (S.cur !== d) { if (S.crop) endCrop(); snapTile(S.cur); } }
function tileClosed(d) { d.win?.remove(); if (S.tile) { if (d.win?.contains($('#stage'))) stageHome[0].insertBefore($('#stage'), stageHome[1]); S.tile = S.tile.filter(x => x !== d); if (S.tile.length < 2) untile(true); } }
function untile(quiet) { S.tile = null; drawTiles(); if (!quiet) drawTabs(); render(); }
async function tile(paths) {
  closeCompare(); S.tile = null; if (S.ws === 'browser' || S.ws === 'meta') workspace('multi'); const L = [];
  for (const p of paths) { let d = S.docs.find(x => x.path === p); if (!d) { await openFile(p); d = S.docs.find(x => x.path === p); } if (d) L.push(d); } if (L.length < 2) return;
  S.tile = L; drawTabs(); for (const d of [...L].reverse()) { if (!S.tile) return; d.view.fit = true; await activate(d); await new Promise(r => setTimeout(r, 60)); } // every window gets its picture; the first one ends up active
}

// ---------------- compare 2 to 5 photos side by side ----------------
let cmp = null;
function closeCompare() { if (!cmp) return; cmp.urls.forEach(u => URL.revokeObjectURL(u)); cmp.box.remove(); cmp = null; render(); }
async function compare(L) {
  closeCompare(); closePop(); const V = { z: 1, x: .5, y: .5 }, me = cmp = { urls: [], panes: [] }, n = () => me.panes.length, url = b => { const u = URL.createObjectURL(b); me.urls.push(u); return u; };
  const place = () => { for (const p of me.panes) { const i = p.img, W = p.view.clientWidth, H = p.view.clientHeight; if (!i.naturalWidth) continue; const k = Math.min(W / i.naturalWidth, H / i.naturalHeight) * V.z, w = i.naturalWidth * k, h = i.naturalHeight * k; i.style.width = w + 'px'; i.style.height = h + 'px'; i.style.transform = `translate(${w <= W ? (W - w) / 2 : cl(W / 2 - V.x * w, W - w, 0)}px,${h <= H ? (H - h) / 2 : cl(H / 2 - V.y * h, H - h, 0)}px)`; } me.zoom.textContent = Math.round(V.z * 100) + '%'; };
  const setZ = z => { V.z = cl(z, 1, 16); if (V.z === 1) V.x = V.y = .5; place(); }, layout = () => { me.grid.style.gridTemplateColumns = `repeat(${n() === 4 ? 2 : Math.min(3, n())},1fr)`; place(); };
  me.zoom = el('span', { style: 'min-width:44px' }); me.grid = el('div', { id: 'cmpgrid' }); me.box = el('div', { id: 'cmp' }, el('header', {}, el('b', {}, T('Compare')), el('span', { style: 'flex:1;opacity:.75' }, T('Wheel: zoom all. Drag: move all.')), me.zoom, el('button', { onclick: () => setZ(1) }, T('Fit to Screen')), el('button', { onclick: () => setZ(4) }, '400%'), el('button', { id: 'cmpx', onclick: closeCompare }, T('Close'))), me.grid); document.body.append(me.box); me.place = place; me.view = V;
  for (const f of L) {
    const p = { f, img: el('img', { draggable: false }), view: el('div', { className: 'cv' }), st: el('span', {}) }, info = el('small', {}); p.view.append(p.img); p.info = info; p.img.onload = place;
    const rate = () => p.st.replaceChildren(...stars(f.side?.rating || 0, async v => { const s = await api.sideGet(f.path) || { v: 1 }; s.rating = v; await api.sideSet(f.path, s); f.side = s; rate(); drawGrid(); })); rate();
    p.box = el('figure', {}, p.view, el('figcaption', {}, el('span', { style: 'flex:1;overflow:hidden;text-overflow:ellipsis' }, f.name, ' ', info), p.st, el('button', { onclick: () => { closeCompare(); openFile(f.path); } }, T('Edit')), el('button', { title: T('Remove from comparison'), onclick: () => { p.gone = true; p.box.remove(); me.panes = me.panes.filter(q => q !== p); n() ? layout() : closeCompare(); } }, '×')));
    p.view.onwheel = e => { e.preventDefault(); e.stopPropagation(); setZ(V.z * 2 ** (-Math.sign(e.deltaY) * .35)); };
    p.view.onpointerdown = e => { if (e.button) return; p.view.setPointerCapture(e.pointerId); let q = [e.clientX, e.clientY]; p.view.onpointermove = m => { V.x = cl(V.x - (m.clientX - q[0]) / p.img.offsetWidth, 0, 1); V.y = cl(V.y - (m.clientY - q[1]) / p.img.offsetHeight, 0, 1); q = [m.clientX, m.clientY]; place(); }; }; p.view.onpointerup = p.view.onpointercancel = () => p.view.onpointermove = null; p.view.ondblclick = () => setZ(V.z > 1 ? 1 : 4);
    me.panes.push(p); me.grid.append(p.box);
  }
  layout(); me.ro = new ResizeObserver(place); me.ro.observe(me.grid);
  await Promise.all(me.panes.map(async p => { try { const b = await thumbBlob(p.f, 1600); if (cmp === me && !p.done) p.img.src = url(b); } catch { } })); // camera preview first
  for (const p of [...me.panes]) { // then the real picture with its own edits
    if (cmp !== me) return; if (p.gone) continue; p.info.textContent = '…'; let im = null; const o = S.docs.find(d => d.path === p.f.path && d.im);
    try { const had = o ? null : (await api.sideGet(p.f.path))?.edit; im = o ? o.im : await loadImage(p.f.path, null, had); if (cmp !== me) return; const m = im.meta || {}, b = await produce(im, o?.edit || had || im.start || newEdit(im.rot), { fmt: 'jpg', q: 93, max: 3600 }); if (cmp !== me) return; p.done = true; p.img.src = url(new Blob([b], { type: 'image/jpeg' })); p.info.textContent = [m.shutter && (m.shutter < .3 ? '1/' + Math.round(1 / m.shutter) : m.shutter) + ' s', m.aperture && 'f/' + +m.aperture.toFixed(1), m.iso && 'ISO ' + m.iso].filter(Boolean).join(' · '); }
    catch (e) { p.info.textContent = '⚠ ' + (e.message || e); } finally { if (im && !o) eng.free(im); }
  }
  me.ready = true;
}
addEventListener('keydown', e => { if (!cmp) return; if (e.key === 'Escape') closeCompare(); e.stopImmediatePropagation(); if (e.key !== 'Tab' && e.key !== 'Enter' && e.key !== ' ') e.preventDefault(); }, true);
