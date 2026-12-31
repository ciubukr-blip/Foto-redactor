importScripts('match.js', 'quickfix.js', 'hints.js', 'sharp.js'); const HINT_W = .2;
const enc = v => { v = Math.min(1, Math.max(0, v)); return v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055; };
// nx: edits another program already applied to the JPEG {gain:[r,g,b], exp, hi, sh, sat, con, vig, curve: table}. They are taken out of the learned look, so they stay adjustable.
const contrast = (x, k) => { const S = x * x * (3 - 2 * x), F = x + (x - S); return k >= 0 ? x + (S + (S - x) * .35 * k - x) * k : x + (F + (.5 - F) * .35 - x) * -k; }; // as in the "tone" shader
const undo = (f, y) => { let a = 0, b = 1; for (let i = 0; i < 14; i++) { const m = (a + b) / 2; f(m) < y ? a = m : b = m; } return (a + b) / 2; };
function attempt(m, j, at, nx) {
  let S = Match.sampleGrid(m.half, m.w, m.h, j.d, j.w, j.h, 320, at);
  if (m.adobe) for (const s of S) { const l = s.y.map(v => v ** 2.19921875); s.y = [1.39836 * l[0] - .39836 * l[1], l[1], -.04293 * l[1] + 1.04293 * l[2]].map(enc); } // camera JPEG was Adobe RGB
  if (nx) {
    const wt = QuickFix.weights(nx.sh, nx.hi), k = QuickFix.satK(nx.sat), back = c => { if (nx.curve) c = c.map(v => undo(x => nx.curve[x * 1023 + .5 | 0], v)); return nx.con > 0 ? c.map(v => QuickFix.uncontrast(v, nx.con)) : nx.con ? c.map(v => undo(x => contrast(x, nx.con), v)) : c; }; let zone = () => 0;
    if (nx.sh || nx.hi) { // small copy of the JPEG for the brightness of the surroundings
      const f = 160 / Math.max(j.w, j.h), w = Math.round(j.w * f), h = Math.round(j.h * f), px = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = [0, 0, 0]; for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) { const i = ((((y + (b + .5) / 4) / h * j.h | 0) * j.w) + ((x + (a + .5) / 4) / w * j.w | 0)) * 4; for (let q = 0; q < 3; q++) c[q] += j.d[i + q] / 4080; } px.push(back(c)); }
      zone = QuickFix.mapOf(px, w, h, 160 * Math.max(m.w, m.h) / (Math.max(j.w, j.h) * (at ? at.s : Math.max(m.w, m.h) / Math.max(j.w, j.h))), wt, k);
    }
    const e = 2 ** nx.exp; for (const s of S) { const U = at ? (s.u * m.w - at.x) / at.s / j.w : s.u, V = at ? (s.v * m.h - at.y) / at.s / j.h : s.v, g = e * 2 ** (nx.vig * 1.2 * s.r2); s.y = QuickFix.undo(back(s.y), zone(U, V), wt, k); s.c = s.c.map((v, i) => v * g * nx.gain[i]); }
  }
  const H = HINTS[m.hint]; if (H) for (let i = 0; i < H.length; i += 7) S.push({ c: [H[i] / 1e5, H[i + 1] / 1e5, H[i + 2] / 1e5], y: [H[i + 3] / 1000, H[i + 4] / 1000, H[i + 5] / 1000], r2: 0, w: H[i + 6] * HINT_W, u: .5, v: .5, hint: 1 });
  const P = Match.fit(S, m.rgbCam); let e = 0, n = 0; for (const s of S) if (s.w > .3 && !s.hint) { const a = Match.applyOne(P, s.c, s.r2); e += Math.abs(a[0] - s.y[0]) + Math.abs(a[1] - s.y[1]) + Math.abs(a[2] - s.y[2]); n += 3; }
  delete P.res; return { P, err: n ? e / n : 1, turn: 0, j, at };
}
function mirror(d, w, h) { const s = new Uint32Array(d.buffer, d.byteOffset, w * h), o = new Uint32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = s[y * w + w - 1 - x]; return new Uint8ClampedArray(o.buffer); }
onmessage = ({ data: m }) => {
  try {
    const j = { d: m.flip ? mirror(m.jpg, m.jw, m.jh) : m.jpg, w: m.jw, h: m.jh }, same = Math.abs(m.jw / m.jh / (m.w / m.h) - 1) < .04; let r = same ? attempt(m, j, null, m.nx) : { err: 1 };
    if (r.err > .03) { // turned or cropped by other software (Capture NX 2 rewrites the JPEG inside the NEF)
      const f = Match.locate(m.half, m.w, m.h, j.d, j.w, j.h); if (f) { const q = attempt(m, f.jpg, f.at, m.nx); q.turn = (4 - f.turn) % 4; q.box = [f.at.x / m.w, f.at.y / m.h, (f.at.x + f.jpg.w * f.at.s) / m.w, (f.at.y + f.jpg.h * f.at.s) / m.h]; if (q.err < r.err) r = q; }
    }
    if (r.P && r.err < .08) try { // how much the camera sharpened
      const b = m.big && !m.nx ? { d: m.big, w: m.bw, h: m.bh } : null, look = (c, r2) => Match.applyOne(r.P, c, r2); r.sharp = Sharp.measure(m.half, m.w, m.h, b || r.j, b ? null : r.at, look, Match.halfTable); if (r.sharp && m.nx?.con > 0) r.sharp.amt /= 2 ** m.nx.con;
    } catch { }
    delete r.j; delete r.at; postMessage({ id: m.id, ...r });
  } catch (e) { postMessage({ id: m.id, error: String(e) }); }
};
