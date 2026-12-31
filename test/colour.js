// Measures how close the reconstructed colours are to the camera's own JPEG, on cells NOT used for fitting.
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), M = require('../src/match.js');
const f = process.argv[2], b = execFileSync(path.join(__dirname, '../bin/rawdec'), ['decode', f], { maxBuffer: 2 ** 30 });
const n = b.readUInt32LE(0), j = JSON.parse(b.subarray(4, 4 + n)), t = b.subarray(4 + n, 4 + n + j.thumbLen);
const px = new Uint16Array(b.buffer.slice(b.byteOffset + 4 + n + j.thumbLen, b.byteOffset + 4 + n + j.thumbLen + j.w * j.h * 6));
const tmp = path.join(require('os').tmpdir(), 'rd' + process.pid); fs.writeFileSync(tmp + '.jpg', t);
execFileSync('python3', ['-I', '-c', `from PIL import Image;Image.open('${tmp}.jpg').convert('RGBA').tobytes and open('${tmp}.rgba','wb').write(Image.open('${tmp}.jpg').convert('RGBA').tobytes())`]);
const jpg = fs.readFileSync(tmp + '.rgba'); fs.unlinkSync(tmp + '.jpg'); fs.unlinkSync(tmp + '.rgba');
const lab = c => { const l = c.map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), F = v => v > .008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
  const x = F((.4124 * l[0] + .3576 * l[1] + .1805 * l[2]) / .9505), y = F(.2126 * l[0] + .7152 * l[1] + .0722 * l[2]), z = F((.0193 * l[0] + .1192 * l[1] + .9505 * l[2]) / 1.089); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
const S = M.sampleGrid(px, j.w, j.h, jpg, j.thumbW, j.thumbH), tr = [], te = [];
S.forEach((s, i) => (((i / 318 | 0) >> 2) + ((i % 318) >> 2)) % 4 ? tr.push(s) : te.push(s)); // held-out 4x4 blocks
const t0 = Date.now(), P = M.fit(tr, j.rgbCam), ms = Date.now() - t0, P0 = M.neutral(j.rgbCam);
const de = Q => { const d = te.filter(s => s.w > .3).map(s => { const a = lab(M.applyOne(Q, s.c, s.r2)), c = lab(s.y); return Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]); }).sort((a, b) => a - b); return [d[d.length >> 1], d[d.length * .9 | 0]].map(v => v.toFixed(2)).join(' / '); };
console.log(`${(j.make + ' ' + j.model).padEnd(20)} dE76 median/p90  generic ${de(P0).padEnd(14)} matched ${de(P)}  fit ${ms}ms vg ${P.vg.map(v => v.toFixed(2))}`);
