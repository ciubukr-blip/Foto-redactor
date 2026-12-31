// File writers: JPEG EXIF block and 16-bit TIFF. No external libraries.
'use strict';
function exifBlock(m) {
  const te = new TextEncoder(), A = s => te.encode(s + '\0'), d = m.time ? new Date(m.time * 1000) : null, z = n => String(n).padStart(2, '0');
  const ds = d && `${d.getFullYear()}:${z(d.getMonth() + 1)}:${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
  const R = (n, q) => { const b = new DataView(new ArrayBuffer(8)); b.setUint32(0, n, true); b.setUint32(4, q, true); return new Uint8Array(b.buffer); }, S = v => new Uint8Array([v & 255, v >> 8 & 255]);
  const i0 = [[0x10f, 2, A(m.make || '')], [0x110, 2, A(m.model || '')], [0x112, 3, S(1)], [0x131, 2, A('Nativ')]]; if (ds) i0.push([0x132, 2, A(ds)]); if (m.artist) i0.push([0x13b, 2, A(m.artist)]); if (m.copyright) i0.push([0x8298, 2, A(m.copyright)]);
  const ex = []; if (m.shutter) ex.push([0x829a, 5, m.shutter < .3 ? R(1, Math.round(1 / m.shutter)) : R(Math.round(m.shutter * 1000), 1000)]); if (m.aperture) ex.push([0x829d, 5, R(Math.round(m.aperture * 100), 100)]); if (m.iso) ex.push([0x8827, 3, S(Math.min(65535, m.iso))]);
  ex.push([0x9000, 7, te.encode('0232')]); if (ds) ex.push([0x9003, 2, A(ds)]); if (m.focal) ex.push([0x920a, 5, R(Math.round(m.focal * 100), 100)]); ex.push([0xa001, 3, S(1)]); if (m.lens) ex.push([0xa434, 2, A(m.lens)]);
  const size = e => 2 + e.length * 12 + 4 + e.reduce((s, x) => s + (x[2].length > 4 ? x[2].length + (x[2].length & 1) : 0), 0);
  const p0 = 8, p1 = p0 + size([...i0, [0, 4, new Uint8Array(4)]]), b = new Uint8Array(p1 + size(ex)), v = new DataView(b.buffer); b.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  const put = (at, e) => { v.setUint16(at, e.length, true); let q = at + 2, x = at + 2 + e.length * 12 + 4; for (const [t, ty, d] of e) { v.setUint16(q, t, true); v.setUint16(q + 2, ty, true); v.setUint32(q + 4, d.length / [0, 1, 1, 2, 4, 8, 0, 1][ty], true); if (d.length > 4) { v.setUint32(q + 8, x, true); b.set(d, x); x += d.length + (d.length & 1); } else b.set(d, q + 8); q += 12; } };
  const ptr = new Uint8Array(4); new DataView(ptr.buffer).setUint32(0, p1, true); put(p0, [...i0, [0x8769, 4, ptr]].sort((a, b) => a[0] - b[0])); put(p1, ex); return b;
}
const withExif = (jpg, m) => { const e = exifBlock(m), n = e.length + 8, o = new Uint8Array(jpg.length + n + 2); o.set([0xff, 0xd8, 0xff, 0xe1, n >> 8, n & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]); o.set(e, 12); o.set(jpg.subarray(2), 12 + e.length); return o.subarray(0, 12 + e.length + jpg.length - 2); };
function tiff16(px, w, h, m) {
  const te = new TextEncoder(), T = [[256, 4, w], [257, 4, h], [258, 3, [16, 16, 16]], [259, 3, 1], [262, 3, 2], [271, 2, (m.make || '-') + '\0'], [272, 2, (m.model || '-') + '\0'], [273, 4, 0], [274, 3, 1], [277, 3, 3], [278, 4, h], [279, 4, w * h * 6], [282, 5, [300, 1]], [283, 5, [300, 1]], [296, 3, 2], [305, 2, 'Nativ\0']];
  const ext = T.map(t => t[1] === 2 ? te.encode(t[2]) : t[1] === 5 ? new Uint8Array(new Uint32Array(t[2]).buffer) : Array.isArray(t[2]) ? new Uint8Array(new Uint16Array(t[2]).buffer) : null);
  let q = 8 + 2 + T.length * 12 + 4; const at = ext.map(e => { if (!e || e.length <= 4) return 0; const a = q; q += e.length + (e.length & 1); return a; }); q = (q + 7) & ~7;
  const b = new Uint8Array(q + px.byteLength), v = new DataView(b.buffer); b.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]); v.setUint16(8, T.length, true); T[7][2] = q;
  T.forEach((t, i) => { const p = 10 + i * 12; v.setUint16(p, t[0], true); v.setUint16(p + 2, t[1], true); const e = ext[i]; v.setUint32(p + 4, e ? t[1] === 2 ? e.length : t[1] === 5 ? 1 : 3 : 1, true); if (e) { if (at[i]) { v.setUint32(p + 8, at[i], true); b.set(e, at[i]); } else b.set(e, p + 8); } else if (t[1] === 3) v.setUint16(p + 8, t[2], true); else v.setUint32(p + 8, t[2], true); });
  b.set(new Uint8Array(px.buffer, px.byteOffset, px.byteLength), q); return b;
}
