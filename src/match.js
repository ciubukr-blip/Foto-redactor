// Camera colour match: learns, for one photo, how the camera turned sensor data into its own JPEG.
//   colour matrix -> tone curve (1-D, log2 domain) -> residual 3-D LUT, plus a radial vignette gain.
// The result is applied to the full-range RAW data, so exposure / white balance stay editable.
(function (root) {
  const N = 17, OUT = 33, K = 96, LO = -13, HI = 3; // curve knots spanning 2^LO .. 2^HI
  const H = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) { const e = (i >> 10) & 31, m = i & 1023; H[i] = (i & 32768 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -24 * m); }
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  const pos = v => clamp((Math.log2(Math.max(v, 1e-9)) - LO) / (HI - LO) * (K - 1), 0, K - 1);
  const evalCurve = (c, v) => { const p = pos(v), i = Math.min(p | 0, K - 2), f = p - i; return c[i] * (1 - f) + c[i + 1] * f; };
  const inv = (c, y) => { let i = 0; while (i < K - 2 && c[i + 1] < y) i++; const d = c[i + 1] - c[i]; const f = d > 1e-6 ? clamp((y - c[i]) / d, 0, 1) : 0; return 2 ** (LO + (i + f) / (K - 1) * (HI - LO)); };

  // Conjugate gradient for symmetric positive definite operator
  function cg(apply, b, x, it) {
    const n = b.length, r = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n);
    apply(x, q); let rr = 0; for (let i = 0; i < n; i++) { r[i] = p[i] = b[i] - q[i]; rr += r[i] * r[i]; }
    const stop = rr * 1e-8;
    for (let k = 0; k < it && rr > stop && rr > 1e-20; k++) {
      apply(p, q); let pq = 0; for (let i = 0; i < n; i++) pq += p[i] * q[i];
      const a = rr / pq; let r2 = 0; for (let i = 0; i < n; i++) { x[i] += a * p[i]; r[i] -= a * q[i]; r2 += r[i] * r[i]; }
      const be = r2 / rr; rr = r2; for (let i = 0; i < n; i++) p[i] = r[i] + be * p[i];
    }
    return x;
  }

  function sampleGrid(raw, w, h, jpg, jw, jh, cells = 320, at = null) { // at: {x,y,s} = where the JPEG lies in the RAW, when known
    // Camera previews can carry thin black bars; trim them
    let y0 = 0, y1 = jh, x0 = 0, x1 = jw;
    const dark = (x, y) => { const i = (y * jw + x) * 4; return Math.max(jpg[i], jpg[i + 1], jpg[i + 2]) < 10; };
    const rowDark = y => { for (let x = 0; x < jw; x += 7) if (!dark(x, y)) return false; return true; };
    const colDark = x => { for (let y = 0; y < jh; y += 7) if (!dark(x, y)) return false; return true; };
    const lim = at ? 0 : 0.14; while (y0 < jh * lim && rowDark(y0)) y0++; while (y1 > jh * (1 - lim) && rowDark(y1 - 1)) y1--;
    while (x0 < jw * lim && colDark(x0)) x0++; while (x1 > jw * (1 - lim) && colDark(x1 - 1)) x1--;
    if (at || y0 >= jh * lim - 1 || x0 >= jw * lim - 1) { y0 = x0 = 0; y1 = jh; x1 = jw; }
    let rx = 0, ry = 0, sx = w / (x1 - x0), sy = h / (y1 - y0);
    if (at) { rx = at.x; ry = at.y; sx = sy = at.s; }
    else if (Math.abs(sx - 1) < .02 && Math.abs(sy - 1) < .02) { rx = (w - jw) / 2 + x0; ry = (h - jh) / 2 + y0; sx = sy = 1; }
    else { const s = Math.min(sx, sy); rx = (w - (x1 - x0) * s) / 2; ry = (h - (y1 - y0) * s) / 2; sx = sy = s; }
    const cw = (x1 - x0) / cells, ny = Math.floor((y1 - y0) / cw), S = [], n = 6;
    for (let gy = 1; gy < ny - 1; gy++) for (let gx = 1; gx < cells - 1; gx++) {
      let a = 0, b = 0, c = 0, r = 0, g = 0, l = 0, v = 0, mx = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const X = (gx + (i + .5) / n) * cw, Y = (gy + (j + .5) / n) * cw;
        const q = (clamp(Math.round(Y * sy + ry), 0, h - 1) * w + clamp(Math.round(X * sx + rx), 0, w - 1)) * 3;
        const R = H[raw[q]], G = H[raw[q + 1]], B = H[raw[q + 2]]; a += R; b += G; c += B;
        const p = (Math.min(jh - 1, (Y + y0) | 0) * jw + Math.min(jw - 1, (X + x0) | 0)) * 4;
        r += jpg[p]; g += jpg[p + 1]; l += jpg[p + 2]; v += jpg[p + 1] * jpg[p + 1]; mx = Math.max(mx, R, G, B);
      }
      const m = n * n, sd = Math.sqrt(Math.max(0, v / m - (g / m) ** 2)) / 255;
      const U = ((gx + .5) * cw * sx + rx) / w - .5, V = (((gy + .5) * cw * sy + ry) / h - .5) * h / w;
      S.push({ u: U + .5, v: V * w / h + .5, c: [a / m, b / m, c / m], y: [r / m / 255, g / m / 255, l / m / 255], w: 1 / (1 + (sd / .03) ** 2), r2: (U * U + V * V) / (.25 + .25 * (h / w) ** 2) });
    }
    return S;
  }

  // Turn a picture by k quarter turns clockwise
  function turn(d, w, h, k) {
    k &= 3; if (!k) return { d, w, h }; const s = new Uint32Array(d.buffer, d.byteOffset, w * h), W = k % 2 ? h : w, Hh = k % 2 ? w : h, o = new Uint32Array(W * Hh);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[k === 1 ? x * W + (h - 1 - y) : k === 2 ? (h - 1 - y) * W + (w - 1 - x) : (w - 1 - x) * W + y] = s[y * w + x];
    return { d: new Uint8ClampedArray(o.buffer), w: W, h: Hh };
  }
  // Where does an edited JPEG (cropped and/or turned by other software) lie in the RAW? Correlates brightness, coarse to fine.
  function locate(raw, w, h, jpg, jw, jh) {
    const grey = (n, sw, sh, W, f) => { const k = sw / W, Hh = Math.max(1, Math.round(sh / k)), o = new Float32Array(W * Hh); for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { let v = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) v += f(Math.min(sw - 1, (x + (i + .5) / n) * k | 0), Math.min(sh - 1, (y + (j + .5) / n) * k | 0)); o[y * W + x] = v / n / n; } return { d: o, w: W, h: Hh }; };
    const R = W => grey(4, w, h, W, (x, y) => Math.max(0, H[raw[(y * w + x) * 3 + 1]]) ** .4);
    const ncc = (A, B, ox, oy, st) => { let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0; for (let y = 0; y < B.h; y += st) for (let x = 0, i = (y + oy) * A.w + ox, j = y * B.w; x < B.w; x += st) { const p = A.d[i + x], q = B.d[j + x]; n++; a += p; b += q; aa += p * p; bb += q * q; ab += p * q; } const v = (aa - a * a / n) * (bb - b * b / n); return v > 1e-9 ? (ab - a * b / n) / Math.sqrt(v) : 0; };
    let best = { c: 0 }; const L0 = 96, L1 = 384, L2 = 1536, A0 = R(L0), turned = [];
    for (let k = 0; k < 4; k++) {
      const J = turned[k] = turn(jpg, jw, jh, k), g = W => grey(4, J.w, J.h, W, (x, y) => J.d[(y * J.w + x) * 4 + 1] / 255);
      for (let tw = 18; tw <= L0; tw += tw > 48 ? 2 : 1) { const B = g(tw); if (B.h > A0.h + 1 || B.h < 12) continue; B.h = Math.min(B.h, A0.h);
        for (let y = 0; y <= A0.h - B.h; y++) for (let x = 0; x <= L0 - tw; x++) { const c = ncc(A0, B, x, y, tw > 40 ? 2 : 1); if (c > best.c) best = { c, k, tw, x, y }; } }
    }
    if (best.c < .6) return null; const J = turned[best.k]; let L = L0;
    for (const [N2, dw, dp, st] of [[L1, 8, 6, 3], [L2, 6, 5, 9]]) {
      const f = N2 / L, A = R(N2), b0 = { tw: Math.round(best.tw * f), x: Math.round(best.x * f), y: Math.round(best.y * f) }; let b2 = { c: -1 };
      for (let tw = b0.tw - dw; tw <= Math.min(N2, b0.tw + dw); tw += N2 === L1 ? 1 : 2) { if (tw < 40) continue; const B = grey(2, J.w, J.h, tw, (x, y) => J.d[(y * J.w + x) * 4 + 1] / 255); if (B.h > A.h) { if (B.h > A.h + 6) continue; B.h = A.h; }
        for (let y = Math.max(0, b0.y - dp); y <= Math.min(A.h - B.h, b0.y + dp); y++) for (let x = Math.max(0, b0.x - dp); x <= Math.min(N2 - tw, b0.x + dp); x++) { const c = ncc(A, B, x, y, st); if (c > b2.c) b2 = { c, tw, x, y }; } }
      if (b2.c < 0) return null; best = { ...b2, k: best.k }; L = N2;
    }
    const q = w / L; return { c: best.c, turn: best.k, jpg: J, at: { x: best.x * q, y: best.y * q, s: best.tw * q / J.w } };
  }
  // Guided filter on log2 luminance of a small linear picture {w,h,d:RGBA}: base = a * log2(lum) + b, returned as RGBA floats (a, b, 0, 0)
  const lum2 = (r, g, b) => Math.log2(Math.max(g * .6 + r * .3 + b * .1, 6e-5));
  function areas({ w, h, d }) {
    const n = w * h, I = new Float64Array(n), r = Math.max(3, Math.round(Math.max(w, h) / 22)), eps = .55; for (let i = 0; i < n; i++) I[i] = lum2(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    const box = q => { const S = new Float64Array((w + 1) * (h + 1)), o = new Float64Array(n); for (let y = 0; y < h; y++) for (let x = 0, a = 0; x < w; x++) { a += q[y * w + x]; S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + a; } for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1), W = w + 1; o[y * w + x] = (S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0]) / (x1 - x0) / (y1 - y0); } return o; };
    const m = box(I), v = box(I.map(x => x * x)), a = v.map((x, i) => { const k = Math.max(0, x - m[i] * m[i]); return k / (k + eps); }), b = a.map((x, i) => m[i] * (1 - x)), A = box(a), B = box(b), out = new Float32Array(n * 4); for (let i = 0; i < n; i++) { out[i * 4] = A[i]; out[i * 4 + 1] = B[i]; }
    return out;
  }
  // Same formula as the "develop" shader: gain in stops for shadow / highlight protection. b: area level, d: detail, both relative to mid-tone
  const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  function areaGain(b, d, hi, sh) { d = clamp(d, -2, 2); const up = Math.max(b - .9, 0), dn = Math.max(-b - .25, 0); return -hi * .42 * up * up / (up + .5) + hi * .55 * d * smooth(.6, 2.2, b) + sh * .62 * Math.min(dn * dn / (dn + .7), 3.6) + sh * .18 * d * (1 - smooth(-3, -.5, b)); }
  // Highlight protection as Capture NX 2 doses it: very little at low values, full strength at 100
  const hiAmount = v => clamp(v, 0, 1) ** 1.6;
  // sensor level (log2) that a camera curve turns into a mid-tone
  function midStop(c) { const n = c.length; let i = 0; while (i < n - 2 && c[i + 1] < .47) i++; return LO + (i + clamp((.47 - c[i]) / Math.max(1e-4, c[i + 1] - c[i]), 0, 1)) / (n - 1) * (HI - LO); }
  // A maker's general look (learned from sample photos, in linear sRGB), for photos whose own JPEG can't be used
  function fromLook(L, rgbCam) {
    const M = []; for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) M.push(L.M[i * 3] * rgbCam[k] + L.M[i * 3 + 1] * rgbCam[3 + k] + L.M[i * 3 + 2] * rgbCam[6 + k]);
    return finish(M, L.curve, [0, 0], [0, 1, 2].map(k => L.res[k].map(v => v / 1000)));
  }

  function fitCurve(S, M, vg) {
    const A = new Float64Array(K), B = new Float64Array(K), b = new Float64Array(K);
    for (const s of S) { const g = 1 + vg[0] * s.r2 + vg[1] * s.r2 * s.r2;
      for (let k = 0; k < 3; k++) { const v = (M[k * 3] * s.c[0] + M[k * 3 + 1] * s.c[1] + M[k * 3 + 2] * s.c[2]) * g; if (v <= 0) continue;
        const p = pos(v), i = Math.min(p | 0, K - 2), f = p - i, w = s.w * s.rw * (k === 1 ? 2 : 1);
        A[i] += w * (1 - f) ** 2; A[i + 1] += w * f * f; B[i] += w * f * (1 - f); b[i] += w * (1 - f) * s.y[k]; b[i + 1] += w * f * s.y[k]; } }
    const lam = S.length * .4;
    const x = new Float64Array(K).map((_, i) => { const v = 2 ** (LO + i / (K - 1) * (HI - LO)); return Math.min(1, v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055); });
    const prior = x.slice(), mu = 1e-3; for (let i = 0; i < K; i++) { b[i] += mu * prior[i]; }
    cg((x, o) => {
      for (let i = 0; i < K; i++) o[i] = (A[i] + mu) * x[i] + (i ? B[i - 1] * x[i - 1] : 0) + (i < K - 1 ? B[i] * x[i + 1] : 0);
      for (let i = 1; i < K - 1; i++) { const d = lam * (x[i - 1] - 2 * x[i] + x[i + 1]); o[i - 1] += d; o[i] -= 2 * d; o[i + 1] += d; }
    }, b, x, 400);
    for (let i = 1; i < K; i++) x[i] = Math.max(x[i], x[i - 1]); // monotone
    // Past the brightest tones seen in this photo, roll smoothly to white
    let last = K - 1; while (last > 0 && A[last] < .5) last--;
    for (let i = last + 1; i < K; i++) x[i] = Math.max(x[i - 1], x[last] + (1 - x[last]) * (1 - Math.exp(-(i - last) / 7)));
    for (let i = 0; i < K; i++) x[i] = clamp(x[i], 0, 1);
    return x;
  }

  function solve3(A, b) { // Gaussian elimination
    const m = A.map((r, i) => [...r, b[i]]);
    for (let i = 0; i < 3; i++) { let p = i; for (let j = i + 1; j < 3; j++) if (Math.abs(m[j][i]) > Math.abs(m[p][i])) p = j; [m[i], m[p]] = [m[p], m[i]];
      for (let j = 0; j < 3; j++) if (j !== i) { const f = m[j][i] / m[i][i]; for (let k = i; k < 4; k++) m[j][k] -= f * m[i][k]; } }
    return m.map((r, i) => r[3] / r[i]);
  }
  const apply3 = (M, c, g) => [0, 1, 2].map(k => (M[k * 3] * c[0] + M[k * 3 + 1] * c[1] + M[k * 3 + 2] * c[2]) * g);

  function fit(S, rgbCam) {
    const M0 = rgbCam.slice(); let M = M0.slice(), vg = [0, 0], curve;
    for (const s of S) s.rw = 1;
    for (let it = 0; it < 5; it++) {
      curve = fitCurve(S, M, vg);
      // vignette correction the camera applied
      let a = 0, b = 0, d = 0, e = 0, f = 0;
      for (const s of S) { if (s.y[1] < .08 || s.y[1] > .93) continue; const g = apply3(M, s.c, 1)[1]; if (g <= 0) continue;
        const t = inv(curve, s.y[1]) / g - 1; if (Math.abs(t) > 1.5) continue; const w = s.w * s.rw, r = s.r2, q = r * r; a += w * r * r; b += w * r * q; d += w * q * q; e += w * r * t; f += w * q * t; }
      const reg = S.length * .02; a += reg; d += reg; const det = a * d - b * b; vg = [clamp((e * d - f * b) / det, -.5, 1.5), clamp((a * f - b * e) / det, -.5, 1.5)];
      // matrix, tied to the camera's own calibration
      if (it < 4) for (let k = 0; k < 3; k++) {
        const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [0, 0, 0]; let tot = 0;
        for (const s of S) { if (s.y[k] < .04 || s.y[k] > .95) continue; const g = 1 + vg[0] * s.r2 + vg[1] * s.r2 * s.r2, t = inv(curve, s.y[k]) / g, w = s.w * s.rw / (t * t + 1e-4); tot += w * t * t;
          for (let i = 0; i < 3; i++) { B[i] += w * s.c[i] * t; for (let j = 0; j < 3; j++) A[i][j] += w * s.c[i] * s.c[j]; } }
        const l = tot * .02 + 1e-6; for (let i = 0; i < 3; i++) { A[i][i] += l; B[i] += l * M0[k * 3 + i]; }
        const x = solve3(A, B); if (x.every(Number.isFinite)) for (let i = 0; i < 3; i++) M[k * 3 + i] = x[i];
      }
      for (const s of S) { const g = 1 + vg[0] * s.r2 + vg[1] * s.r2 * s.r2, v = apply3(M, s.c, g); let d = 0; for (let k = 0; k < 3; k++) d += Math.abs(evalCurve(curve, v[k]) - s.y[k]); s.rw = 1 / (1 + (d / .15) ** 2); }
    }
    // The camera's colour correction must follow a colour when it is made darker or brighter later on: carry each
    // measured correction over to the same colour at other exposures, as weak hints that real samples overrule.
    const toL = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, toE = v => v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055, lu = q => .2126 * q[0] + .7152 * q[1] + .0722 * q[2], real = S; S = S.slice();
    for (let i = 0; i < real.length; i += 5) {
      const s = real[i], g = 1 + vg[0] * s.r2 + vg[1] * s.r2 * s.r2, v = apply3(M, s.c, g), p = v.map(x => toL(evalCurve(curve, x))), t = s.y.map(toL), l = lu(p); if (l < .002 || Math.max(...s.y) > .985 || s.rw < .3) continue;
      for (const k of [.125, .25, .5, .71, 1.41, 2, 4]) { const q = v.map(x => toL(evalCurve(curve, x * k))), r = lu(q) / l; S.push({ c: s.c.map(x => x * k), r2: s.r2, y: q.map((x, j) => toE(clamp(x + (t[j] - p[j]) * r, 0, 1))), w: s.w * .12, rw: s.rw }); }
    }
    // residual LUT
    const n3 = N ** 3, idx = new Int32Array(S.length * 8), wt = new Float32Array(S.length * 8), ex = [];
    S.forEach((s, m) => {
      const e = apply3(M, s.c, 1 + vg[0] * s.r2 + vg[1] * s.r2 * s.r2).map(v => evalCurve(curve, v)); ex.push(e);
      const p = e.map(v => v * (N - 1)), i = p.map(v => Math.min(v | 0, N - 2)), f = p.map((v, k) => v - i[k]);
      for (let c = 0; c < 8; c++) { const a = c & 1, b = c >> 1 & 1, d = c >> 2; idx[m * 8 + c] = i[0] + a + N * (i[1] + b + N * (i[2] + d)); wt[m * 8 + c] = (a ? f[0] : 1 - f[0]) * (b ? f[1] : 1 - f[1]) * (d ? f[2] : 1 - f[2]); }
    });
    const res = [0, 1, 2].map(() => new Float64Array(n3)), lam = .6, mu = .01, st = [1, N, N * N];
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < 3; k++) {
        const b = new Float64Array(n3); S.forEach((s, m) => { const w = s.w * s.rw * (s.y[k] - ex[m][k]); for (let c = 0; c < 8; c++) b[idx[m * 8 + c]] += w * wt[m * 8 + c]; });
        cg((x, o) => {
          for (let i = 0; i < n3; i++) o[i] = mu * x[i];
          for (let m = 0; m < S.length; m++) { let v = 0; const q = m * 8; for (let c = 0; c < 8; c++) v += wt[q + c] * x[idx[q + c]]; v *= S[m].w * S[m].rw; for (let c = 0; c < 8; c++) o[idx[q + c]] += v * wt[q + c]; }
          for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let X = 0; X < N; X++, i++) { const co = [X, y, z]; for (let a = 0; a < 3; a++) if (co[a] < N - 1) { const d = lam * (x[i] - x[i + st[a]]); o[i] += d; o[i + st[a]] -= d; } }
        }, b, res[k], 60);
      }
      S.forEach((s, m) => { let d = 0; for (let k = 0; k < 3; k++) { let v = ex[m][k]; for (let c = 0; c < 8; c++) v += wt[m * 8 + c] * res[k][idx[m * 8 + c]]; d += Math.abs(v - s.y[k]); } s.rw = 1 / (1 + (d / .08) ** 2); });
    }
    // near-neutral white must stay white
    return finish(M, curve, vg, res);
  }

  function finish(M, curve, vg, res) {
    const lut = new Float32Array(OUT ** 3 * 4), sc = (N - 1) / (OUT - 1);
    const at = (r, x, y, z) => { const X = Math.min(x | 0, N - 2), Y = Math.min(y | 0, N - 2), Z = Math.min(z | 0, N - 2), a = x - X, b = y - Y, c = z - Z; let v = 0; for (let k = 0; k < 8; k++) { const i = k & 1, j = k >> 1 & 1, l = k >> 2; v += r[X + i + N * (Y + j + N * (Z + l))] * (i ? a : 1 - a) * (j ? b : 1 - b) * (l ? c : 1 - c); } return v; };
    let o = 0; for (let z = 0; z < OUT; z++) for (let y = 0; y < OUT; y++) for (let x = 0; x < OUT; x++) {
      const p = [x, y, z].map(v => v / (OUT - 1)); for (let k = 0; k < 3; k++) lut[o++] = clamp(p[k] + (res ? at(res[k], x * sc, y * sc, z * sc) : 0), 0, 1); lut[o++] = 1; }
    return { M: Array.from(M), curve: Float32Array.from(curve), vg, lut, size: OUT, res };
  }
  // Used when a photo has no usable preview, or for the "neutral" look
  function neutral(rgbCam, linear) {
    const c = new Float64Array(K).map((_, i) => { let v = 2 ** (LO + i / (K - 1) * (HI - LO)); if (!linear) v = v * 1.6 * (1 + v * 1.6 / 6) / (1 + v * 1.6 * .62) ; v = Math.min(1, v); return v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055; });
    return finish(rgbCam, c, [0, 0], null);
  }
  function applyOne(P, c, r2) {
    const e = apply3(P.M, c, 1 + P.vg[0] * r2 + P.vg[1] * r2 * r2).map(v => evalCurve(P.curve, v) * (OUT - 1)), i = e.map(v => Math.min(v | 0, OUT - 2)), f = e.map((v, k) => v - i[k]), o = [0, 0, 0];
    for (let q = 0; q < 8; q++) { const a = q & 1, b = q >> 1 & 1, d = q >> 2, w = (a ? f[0] : 1 - f[0]) * (b ? f[1] : 1 - f[1]) * (d ? f[2] : 1 - f[2]), p = (i[0] + a + OUT * (i[1] + b + OUT * (i[2] + d))) * 4; for (let k = 0; k < 3; k++) o[k] += w * P.lut[p + k]; }
    return o;
  }
  const api = { hiAmount, areas, areaGain, midStop, lum2, locate, turn, fromLook, sampleGrid, fit, neutral, applyOne, halfTable: H, CURVE: { K, LO, HI }, LUT: OUT };
  if (typeof module !== 'undefined') module.exports = api; else root.Match = api;
})(this);
