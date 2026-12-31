// Finds how much a camera sharpened its own JPEG: compares fine detail in the JPEG with the same places in the RAW picture.
'use strict';
const Sharp = (() => {
  const N = 160, BANDS = [.6, 1.2, 2.4, 4.8], RADII = [.6, .8, 1.1, 1.5, 2, 2.7], luma = (r, g, b) => .299 * r + .587 * g + .114 * b;
  function blur(d, s) {
    const r = Math.ceil(3 * s), k = []; let q = 0; for (let i = -r; i <= r; i++) q += k[i + r] = Math.exp(-i * i / 2 / s / s);
    const go = (d, A, B) => { const o = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let a = 0; for (let i = -r; i <= r; i++) a += k[i + r] * d[Math.min(N - 1, Math.max(0, y + i * B)) * N + Math.min(N - 1, Math.max(0, x + i * A))]; o[y * N + x] = a / q; } return o; };
    return go(go(d, 1, 0), 0, 1);
  }
  const split = d => { let p = d; return BANDS.map(s => { const q = blur(d, s), o = new Float32Array(N * N); for (let i = 0; i < o.length; i++) o[i] = p[i] - q[i]; p = q; return o; }); };
  const dot = (a, b) => { let v = 0; for (let y = 12; y < N - 12; y++) for (let x = 12; x < N - 12; x++) v += a[y * N + x] * b[y * N + x]; return v; };
  // raw: half floats RGB w x h; j: {d RGBA, w, h}; at: where the JPEG lies in the RAW; look(rgb, r2) -> finished colour
  function measure(raw, w, h, j, at, look, H) {
    const s = at ? at.s : 1, x0 = at ? at.x : (w - j.w) / 2, y0 = at ? at.y : (h - j.h) / 2; if (Math.abs(s - 1) > .03 || !at && (Math.abs(j.w / w - 1) > .03 || Math.abs(j.h / h - 1) > .03)) return null;
    const C = [], Y = (x, y) => { const i = (y * j.w + x) * 4; return luma(j.d[i], j.d[i + 1], j.d[i + 2]) / 255; };
    for (let y = 24; y < j.h - N - 24; y += N) for (let x = 24; x < j.w - N - 24; x += N) { let e = 0, hot = 0, n = 0; for (let b = 4; b < N - 8; b += 6) for (let a = 4; a < N - 8; a += 6) { const v = Y(x + a, y + b); if (v > .97 || v < .03) hot++; n++; e += Math.min(.3, Math.abs(v - Y(x + a + 3, y + b))) ** 2 + Math.min(.3, Math.abs(v - Y(x + a, y + b + 3))) ** 2; } if (hot < n * .25) C.push([e / n, x, y]); }
    if (C.length < 4) return null; C.sort((a, b) => b[0] - a[0]); const J = [0, 0, 0, 0], R = [0, 0, 0, 0], X = RADII.map(() => [0, 0, 0, 0]), D = RADII.map(() => [0, 0, 0, 0]), as = (h / w) ** 2;
    const pair = (x, y) => { const A = new Float32Array(N * N), B = new Float32Array(N * N); for (let b = 0; b < N; b++) for (let a = 0; a < N; a++) { B[b * N + a] = Y(x + a, y + b); const X = Math.min(w - 1, Math.max(0, Math.round(x0 + (x + a) * s))), Z = Math.min(h - 1, Math.max(0, Math.round(y0 + (y + b) * s))), i = (Z * w + X) * 3, U = X / w - .5, V = (Z / h - .5) * h / w; A[b * N + a] = luma(...look([H[raw[i]], H[raw[i + 1]], H[raw[i + 2]]], (U * U + V * V) / (.25 + .25 * as))); } return [A, B]; };
    for (const [, x, y] of C.slice(0, 6)) {
      const [A, B] = pair(x, y);
      const a = split(A), b = split(B); BANDS.forEach((_, i) => { R[i] += dot(a[i], a[i]); J[i] += dot(b[i], b[i]); });
      RADII.forEach((r, q) => { const c = blur(A, r), u = new Float32Array(N * N); for (let i = 0; i < u.length; i++) u[i] = A[i] - c[i]; split(u).forEach((v, i) => { X[q][i] += dot(v, a[i]); D[q][i] += dot(v, v); }); });
    }
    let best = [1e9, 0, 1]; const W = [.5, 1, 1, .5]; // amount and radius whose detail energy is closest to the JPEG
    RADII.forEach((r, q) => { for (let k = 0; k <= 3; k += .05) { let e = 0; for (let i = 0; i < 4; i++) e += W[i] * Math.log((R[i] + 2 * k * X[q][i] + k * k * D[q][i]) / J[i]) ** 2; if (e < best[0]) best = [e, k, r]; } });
    // smooth places: how much of the noise did the camera sharpen along? Differences below "thr" are left alone.
    let thr = .002; if (best[1] > 0) { const F = C.slice(-Math.max(8, C.length >> 2)).filter((_, i, a) => i % Math.ceil(a.length / 4) === 0).map(c => pair(c[1], c[2])), fine = d => { const q = blur(d, 1.2), o = new Float32Array(N * N); for (let i = 0; i < o.length; i++) o[i] = d[i] - q[i]; return dot(o, o); }; let goal = 0, own = 0; const U = F.map(([A, B]) => { goal += fine(B); own += fine(A); const c = blur(A, best[2]); const d = c.map((v, i) => A[i] - v); return [A, d, d.map((_, i) => { const x = Math.min(N - 2, Math.max(1, i % N)), y = Math.min(N - 2, Math.max(1, i / N | 0)); let a = 0; for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) a += Math.abs(d[(y + q) * N + x + p]); return a / 9; })]; });
      const sd = Math.sqrt(U.reduce((v, u) => v + dot(u[1], u[1]), 0) / U.length / (N - 24) ** 2); let near = 1e9; for (const k of [0, .5, .7, .9, 1.1, 1.4, 2, 2.8]) { const t = Math.max(.002, k * sd), e = Math.abs(Math.log(U.reduce((v, [A, d, a]) => v + fine(A.map((x, i) => { const z = Math.min(1, Math.max(0, (a[i] - t / 2) / (t / 2))); return x + best[1] * d[i] * z * z * (3 - 2 * z); })), 0) / goal)); if (e < near - .02) { near = e; thr = t; } } }
    return { thr: Math.min(.05, thr), amt: best[1], r: best[2], err: Math.sqrt(best[0]), ratio: J.map((v, i) => Math.sqrt(v / R[i])) };
  }
  return { measure };
})();
if (typeof module !== 'undefined') module.exports = Sharp;
