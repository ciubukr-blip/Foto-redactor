importScripts('match.js');
const enc = v => { v = Math.min(1, Math.max(0, v)); return v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055; };
// nx: edits another program already applied to the JPEG {gain:[r,g,b], exp, hi, sh, sat, con, vig, curve: table}. They are taken out of the learned look, so they stay adjustable.
const contrast = (x, k) => { const S = x * x * (3 - 2 * x), F = x + (x - S); return k >= 0 ? x + (S + (S - x) * .35 * k - x) * k : x + (F + (.5 - F) * .35 - x) * -k; }; // as in the "tone" shader
const undo = (f, y) => { let a = 0, b = 1; for (let i = 0; i < 14; i++) { const m = (a + b) / 2; f(m) < y ? a = m : b = m; } return (a + b) / 2; };
function attempt(m, j, at, nx) {
  let S = Match.sampleGrid(m.half, m.w, m.h, j.d, j.w, j.h, 320, at), mid;
  if (m.adobe) for (const s of S) { const l = s.y.map(v => v ** 2.19921875); s.y = [1.39836 * l[0] - .39836 * l[1], l[1], -.04293 * l[1] + 1.04293 * l[2]].map(enc); } // camera JPEG was Adobe RGB
  if (nx) {
    const k = 1 + nx.sat, e = 2 ** nx.exp; for (const s of S) { if (nx.curve) s.y = s.y.map(v => undo(x => nx.curve[x * 1023 + .5 | 0], v)); const l = .2126 * s.y[0] + .7152 * s.y[1] + .0722 * s.y[2]; s.y = s.y.map(v => Math.min(1, Math.max(0, l + (v - l) / k))); if (nx.con) s.y = s.y.map(v => undo(x => contrast(x, nx.con), v)); const g = e * 2 ** (nx.vig * 1.2 * s.r2); s.o = s.c; s.c = s.c.map((v, i) => v * g * nx.gain[i]); }
    if (nx.hi || nx.sh) {
      mid = Match.midStop(Match.fit(S.filter((_, i) => i % 6 === 0), m.rgbCam).curve); const { w, h } = m.small, A = Match.areas(m.small);
      const at = (u, v) => { const x = Math.min(w - 1.001, Math.max(0, u * w - .5)), y = Math.min(h - 1.001, Math.max(0, v * h - .5)), i = x | 0, k = y | 0, f = x - i, g = y - k, q = (a, b, c) => A[((k + b) * w + i + a) * 4 + c], z = c => (q(0, 0, c) * (1 - f) + q(1, 0, c) * f) * (1 - g) + (q(0, 1, c) * (1 - f) + q(1, 1, c) * f) * g; return [z(0), z(1)]; };
      for (const s of S) { const [a, b] = at(s.u, s.v), B = a * Match.lum2(...s.o) + b + nx.exp - mid, g = 2 ** Match.areaGain(B, Match.lum2(...s.c) - mid - B, nx.hi, nx.sh); s.c = s.c.map(v => v * g); }
    }
  }
  const P = Match.fit(S, m.rgbCam); let e = 0, n = 0; for (const s of S) if (s.w > .3) { const a = Match.applyOne(P, s.c, s.r2); e += Math.abs(a[0] - s.y[0]) + Math.abs(a[1] - s.y[1]) + Math.abs(a[2] - s.y[2]); n += 3; }
  delete P.res; if (mid !== undefined) P.mid = mid; return { P, err: n ? e / n : 1, turn: 0 };
}
function mirror(d, w, h) { const s = new Uint32Array(d.buffer, d.byteOffset, w * h), o = new Uint32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = s[y * w + w - 1 - x]; return new Uint8ClampedArray(o.buffer); }
onmessage = ({ data: m }) => {
  try {
    const j = { d: m.flip ? mirror(m.jpg, m.jw, m.jh) : m.jpg, w: m.jw, h: m.jh }, same = Math.abs(m.jw / m.jh / (m.w / m.h) - 1) < .04; let r = same ? attempt(m, j, null, m.nx) : { err: 1 };
    if (r.err > .03) { // turned or cropped by other software (Capture NX 2 rewrites the JPEG inside the NEF)
      const f = Match.locate(m.half, m.w, m.h, j.d, j.w, j.h); if (f) { const q = attempt(m, f.jpg, f.at, m.nx); q.turn = (4 - f.turn) % 4; q.box = [f.at.x / m.w, f.at.y / m.h, (f.at.x + f.jpg.w * f.at.s) / m.w, (f.at.y + f.jpg.h * f.at.s) / m.h]; if (q.err < r.err) r = q; }
    }
    postMessage({ id: m.id, ...r });
  } catch (e) { postMessage({ id: m.id, error: String(e) }); }
};
