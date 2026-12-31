'use strict';
// ---------------- right-click menu of the photo list ----------------
const savedEdit = async p => S.docs.find(x => x.path === p && x.edit)?.edit || (await api.sideGet(p))?.edit;
async function copyFrom(p) {
  let e = await savedEdit(p); if (!e) { msg(T('Opening...'), 0); try { const im = await loadImage(p); e = im.start || newEdit(im.rot); eng.free(im); } catch (x) { return msg(String(x.message || x), 5000); } } // may carry Capture NX 2 edits
  S.clip = portable(e); S.clipName = base(p); msg(`${T('Settings copied from')} ${base(p)}. ${T('Select other photos, right-click, Apply settings.')}`, 4500);
}
function photoMenu(f, x, y) {
  if (!S.sel.has(f.path)) selectTo(shown().indexOf(f)); S.lastArea = 'browser'; const n = S.sel.size, L = shown().filter(q => S.sel.has(q.path));
  const it = [{ l: 'Edit this photo', f: () => openFile(f.path) }]; if (n >= 2 && n <= 5) it.push({ l: `${T('Compare')} ${n} ${T('images')}`, f: () => compare(L) }); else it.push({ l: 'Compare (select 2 to 5 photos)', dis: true });
  it.push(0, { l: 'Copy settings', f: () => copyFrom(f.path) }, { l: S.clip ? `${T('Apply settings')} (${S.clipName || T('Copied adjustments')}) → ${n} ${T('images')}` : 'Apply settings', dis: !S.clip, f: () => { S.lastArea = 'browser'; pasteAdj(); } }, 0, { l: 'Save as JPEG...', f: () => { S.lastArea = 'browser'; batch(); } }, { l: 'Show in folder', f: () => api.reveal(f.path) });
  popup({ getBoundingClientRect: () => ({ left: x, top: y, bottom: y }) }, it);
}
$('#grid').addEventListener('contextmenu', e => { const c = e.target.closest('.th'); e.preventDefault(); if (c) photoMenu(c.f, e.clientX, e.clientY); });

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
