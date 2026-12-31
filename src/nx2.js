// Reads the edits Capture NX / NX 2 stored inside a NEF (Nikon maker note, tag 0x0e01).
'use strict';
function readNx(file) { // Uint8Array -> settings, or null when the photo was never edited there
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength), le0 = v.getUint16(0) === 0x4949; if (!le0 && v.getUint16(0) !== 0x4d4d) return null;
  const find = (base, at, le, tag) => { const n = v.getUint16(base + at, le); for (let i = 0; i < n; i++) { const e = base + at + 2 + i * 12; if (v.getUint16(e, le) === tag) return { len: v.getUint32(e + 4, le), off: v.getUint32(e + 8, le) }; } return null; };
  try {
    const ex = find(0, v.getUint32(4, le0), le0, 0x8769), mn = ex && find(0, ex.off, le0, 0x927c); if (!mn || String.fromCharCode(...file.subarray(mn.off, mn.off + 5)) !== 'Nikon') return null;
    const b = mn.off + 10, le = v.getUint16(b) === 0x4949, d = find(b, v.getUint32(b + 4, le), le, 0xe01); if (!d || d.len < 44) return null;
    const p0 = b + d.off, end = p0 + d.len; if (v.getUint32(p0, true) !== 0x7a86a940) return null; const T = new Map();
    for (let p = p0 + 22; p + 22 < end;) { const id = v.getUint32(p, true), n = v.getUint32(p + 18, true) - 4; if (n < 0 || p + 22 + n > end) break; if (!T.has(id) || id !== 0x76a43205) T.set(id, new DataView(file.buffer, file.byteOffset + p + 22, n)); p += 22 + n; }
    const on = id => T.get(id)?.byteLength > 0 && T.get(id).getUint8(0) !== 0, has = (id, n) => T.get(id)?.byteLength >= n ? T.get(id) : null, o = { exp: 0, sh: 0, hi: 0, sat: 0, wb: null, flip: on(0x76a43206), other: [] };
    let q; if (on(0x76a43203) && (q = has(0x56a54260, 26))) o.exp = q.getFloat64(18, true);
    if (on(0x416391c6) && (q = has(0x116fea21, 7))) { o.sh = q.getInt8(0); o.sat = q.getInt8(1); o.hi = q.getInt8(6); }
    if (on(0x76a43204) && (q = has(0xbf3c6c20, 17))) o.wb = [q.getFloat64(0, true), q.getFloat64(8, true)];
    if (!(Math.abs(o.exp) <= 5)) o.exp = 0; for (const k of ['sh', 'hi', 'sat']) if (!(Math.abs(o[k]) <= 100)) o[k] = 0; if (o.wb && !o.wb.every(x => x > .2 && x < 8)) o.wb = null;
    for (const [id, n] of [[0x76a43201, 'Levels & Curves'], [0x8ae85e, 'LCH'], [0x76a43202, 'Color Balance'], [0x5f0e7d23, 'Color Booster'], [0xab5eca5e, 'Photo Effects'], [0x76a43200, 'Unsharp Mask'], [0xce5554aa, 'D-Lighting'], [0x2175eb78, 'D-Lighting']]) if (on(id) && !o.other.includes(n)) o.other.push(n);
    return o;
  } catch { return null; }
}
module.exports = { readNx };
