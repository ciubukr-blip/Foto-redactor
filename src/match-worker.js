importScripts('match.js');
const enc = v => { v = Math.min(1, Math.max(0, v)); return v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055; };
function attempt(m, j, at) {
  const S = Match.sampleGrid(m.half, m.w, m.h, j.d, j.w, j.h, 320, at);
  if (m.adobe) for (const s of S) { const l = s.y.map(v => v ** 2.19921875); s.y = [1.39836 * l[0] - .39836 * l[1], l[1], -.04293 * l[1] + 1.04293 * l[2]].map(enc); } // camera JPEG was Adobe RGB
  const P = Match.fit(S, m.rgbCam); let e = 0, n = 0; for (const s of S) if (s.w > .3) { const a = Match.applyOne(P, s.c, s.r2); e += Math.abs(a[0] - s.y[0]) + Math.abs(a[1] - s.y[1]) + Math.abs(a[2] - s.y[2]); n += 3; }
  delete P.res; return { P, err: n ? e / n : 1, turn: 0 };
}
onmessage = ({ data: m }) => {
  try {
    const j = { d: m.jpg, w: m.jw, h: m.jh }, same = Math.abs(m.jw / m.jh / (m.w / m.h) - 1) < .04; let r = same ? attempt(m, j) : { err: 1 };
    if (r.err > .03) { // turned or cropped by other software (Capture NX 2 rewrites the JPEG inside the NEF)
      const f = Match.locate(m.half, m.w, m.h, j.d, j.w, j.h); if (f) { const q = attempt(m, f.jpg, f.at); q.turn = (4 - f.turn) % 4; q.found = f.at; if (q.err < r.err) r = q; }
    }
    postMessage({ id: m.id, ...r });
  } catch (e) { postMessage({ id: m.id, error: String(e) }); }
};
