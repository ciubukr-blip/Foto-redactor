importScripts('match.js');
onmessage = ({ data: m }) => {
  try {
    const S = Match.sampleGrid(m.half, m.w, m.h, m.jpg, m.jw, m.jh);
    if (m.adobe) for (const s of S) { // camera JPEG was Adobe RGB -> bring it to sRGB
      const l = s.y.map(v => v ** 2.19921875), r = [1.39836 * l[0] - .39836 * l[1], l[1], -.04293 * l[1] + 1.04293 * l[2]];
      s.y = r.map(v => { v = Math.min(1, Math.max(0, v)); return v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055; });
    }
    const P = Match.fit(S, m.rgbCam); let e = 0, n = 0; for (const s of S) if (s.w > .3) { const a = Match.applyOne(P, s.c, s.r2); e += Math.abs(a[0] - s.y[0]) + Math.abs(a[1] - s.y[1]) + Math.abs(a[2] - s.y[2]); n += 3; }
    postMessage({ id: m.id, P, err: n ? e / n : 1 });
  } catch (e) { postMessage({ id: m.id, error: String(e) }); }
};
