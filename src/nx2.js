// Reads the edits Capture NX / NX 2 stored inside a NEF (Nikon maker note, tag 0x0e01).
'use strict';
function readNx(file) { // Uint8Array -> settings, or null when the photo was never edited there
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength), le0 = v.getUint16(0) === 0x4949; if (!le0 && v.getUint16(0) !== 0x4d4d) return null;
  const find = (base, at, le, tag) => { const n = v.getUint16(base + at, le); for (let i = 0; i < n; i++) { const e = base + at + 2 + i * 12; if (v.getUint16(e, le) === tag) return { len: v.getUint32(e + 4, le), off: v.getUint32(e + 8, le) }; } return null; };
  try {
    const ex = find(0, v.getUint32(4, le0), le0, 0x8769), mn = ex && find(0, ex.off, le0, 0x927c); if (!mn || String.fromCharCode(...file.subarray(mn.off, mn.off + 5)) !== 'Nikon') return null;
    const b = mn.off + 10, le = v.getUint16(b) === 0x4949, d = find(b, v.getUint32(b + 4, le), le, 0xe01); if (!d || d.len < 44) return null;
    const p0 = b + d.off, end = p0 + d.len; if (v.getUint32(p0, true) !== 0x7a86a940) return null; const T = new Map(), B = new Map(); let sw = 0; // B: curve blocks share one id, so they are kept under the switch before them
    for (let p = p0 + 22; p + 22 < end;) { const id = v.getUint32(p, true), n = v.getUint32(p + 18, true) - 4; if (n < 0 || p + 22 + n > end) break; const q = new DataView(file.buffer, file.byteOffset + p + 22, n); if (id === 0x7ddc9d) B.set(sw, q); else sw = id; if (!T.has(id) || id !== 0x76a43205) T.set(id, q); p += 22 + n; }
    const on = id => T.get(id)?.byteLength > 0 && T.get(id).getUint8(0) !== 0, has = (id, n) => T.get(id)?.byteLength >= n ? T.get(id) : null, o = { exp: 0, sh: 0, hi: 0, sat: 0, con: 0, vig: 0, curve: null, wb: null, cam: null, flip: on(0x76a43206), other: [] };
    let q; if (on(0x76a43203) && (q = has(0x56a54260, 26))) o.exp = q.getFloat64(18, true);
    if (on(0x416391c6) && (q = has(0x116fea21, 7))) { o.sh = q.getInt8(0); o.sat = q.getInt8(1); o.hi = q.getInt8(6); }
    if (on(0x416391c6)) { // Quick Fix: contrast and tone curve
      if (on(0x88f55e48) && (q = B.get(0x88f55e48)) && q.byteLength > 11) o.con = Math.round(q.getFloat64(3, true) * 100);
      if (on(0xa7264a72) && (q = B.get(0xa7264a72))) { const n = Math.round((q.byteLength - 122) / 16), at = q.byteLength - 8 - n * 16; if (n > 2 && n < 30 && q.getUint32(at - 4, true) === n) { const c = Array.from({ length: n }, (_, i) => [q.getFloat64(at + i * 16, true), q.getFloat64(at + i * 16 + 8, true)]); if (c.every((x, i) => x[0] >= 0 && x[0] <= 1 && x[1] >= 0 && x[1] <= 1 && (!i || x[0] > c[i - 1][0]))) o.curve = c; else o.other.push('Tone curve'); } }
    }
    if (on(0x76a43205) && (q = has(0xac6bd5c0, 4))) o.vig = q.getUint32(0, true);
    if (on(0x76a43204) && (q = has(0xbf3c6c20, 17))) o.wb = [q.getFloat64(0, true), q.getFloat64(8, true)];
    if (o.wb && (q = find(b, v.getUint32(b + 4, le), le, 0x0c))) { const r = i => v.getUint32(b + q.off + i * 8, le) / v.getUint32(b + q.off + i * 8 + 4, le); if (r(0) > .2 && r(1) > .2 && r(0) < 8 && r(1) < 8) o.cam = [r(0), r(1)]; } // what the camera recorded
    if (!(Math.abs(o.exp) <= 5)) o.exp = 0; for (const k of ['sh', 'hi', 'sat', 'con', 'vig']) if (!(Math.abs(o[k]) <= 100)) o[k] = 0; if (o.wb && !o.wb.every(x => x > .2 && x < 8)) o.wb = null;
    for (const [id, n] of [[0x76a43201, 'Levels & Curves'], [0x8ae85e, 'LCH'], [0x76a43202, 'Color Balance'], [0x5f0e7d23, 'Color Booster'], [0xab5eca5e, 'Photo Effects'], [0x76a43200, 'Unsharp Mask'], [0xce5554aa, 'D-Lighting'], [0x2175eb78, 'D-Lighting']]) if (on(id) && !o.other.includes(n)) o.other.push(n);
    return o;
  } catch { return null; }
}
module.exports = { readNx };
