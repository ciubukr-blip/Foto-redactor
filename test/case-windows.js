// CI check: decode a real NEF, compare it with the camera's JPEG, edit it and export it
const fs = require('fs'), path = require('path');
module.exports = async ({ js, log, shot, wait, P }) => {
  await js(`await openFile(${JSON.stringify(path.join(P, 'NikonD4.NEF'))})`); await wait(1500);
  const size = await js('const m = D().im.meta; return [m.w, m.h]'); log('size', size.join('x'));
  if (!(size[0] > 4000)) throw Error('photo not decoded');
  log('gpu', await js(`const g = new OffscreenCanvas(1, 1).getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)`));
  const med = await js(`const d = D().im, b = await api.decode(D().path), n = new DataView(b.buffer, b.byteOffset).getUint32(0, true), j = await jpegPixels(b.slice(4 + n, 4 + n + d.meta.thumbLen)), M = eng.measure(d, newEdit(0));
    const mean = (D, W, H, sx, sy, ox, oy, u, v) => { const a = [0, 0, 0]; for (let y = 0; y < 14; y++) for (let x = 0; x < 14; x++) { const X = ((u + x / 420) * sx + ox) * W | 0, Y = ((v + y / 280) * sy + oy) * H | 0, i = (Y * W + X) * 4; for (let k = 0; k < 3; k++) a[k] += D[i + k]; } return a.map(v => v / 196 / 255); };
    const m = d.meta, sx = j.width / m.w, sy = j.height / m.h, e = [];
    for (let y = 0; y < 20; y++) for (let x = 0; x < 30; x++) { const A = jsLab(mean(M.d, M.w, M.h, sx, sy, (1 - sx) / 2, (1 - sy) / 2, x / 30, y / 20)), B = jsLab(mean(j.data, j.width, j.height, 1, 1, 0, 0, x / 30, y / 20)); e.push(100 * Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2])); }
    return e.sort((a, b) => a - b)[300]`);
  log('median colour difference', med.toFixed(2)); if (!(med < 3)) throw Error('colours do not match the camera');
  await shot('photo');
  const out = path.join(P, 'export.jpg');
  await js(`await api.write(${JSON.stringify(out)}, await produce(D().im, D().edit, { fmt: 'jpg', q: 92 }))`);
  const n = fs.statSync(out).size; log('export', n); if (n < 100000) throw Error('export too small');
  log('ALL OK');
};
