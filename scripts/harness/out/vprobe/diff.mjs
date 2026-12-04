import { PNG } from 'pngjs'; import pixelmatch from 'pixelmatch'; import { readFileSync, writeFileSync } from 'node:fs';
const [x, y, o] = process.argv.slice(2);
const A = PNG.sync.read(readFileSync(x)), B = PNG.sync.read(readFileSync(y));
const D = new PNG({ width: A.width, height: A.height });
const n = pixelmatch(A.data, B.data, D.data, A.width, A.height, { threshold: 0 });
let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, raw = 0;
for (let yy = 0; yy < A.height; yy++) for (let xx = 0; xx < A.width; xx++) { const i = (yy * A.width + xx) * 4; if (A.data[i] !== B.data[i] || A.data[i+1] !== B.data[i+1] || A.data[i+2] !== B.data[i+2]) { raw++; x0 = Math.min(x0, xx); y0 = Math.min(y0, yy); x1 = Math.max(x1, xx); y1 = Math.max(y1, yy); } }
console.log(x, y, 'pixelmatch', n, 'raw', raw, 'bbox', x0, y0, x1, y1);
if (o) writeFileSync(o, PNG.sync.write(D));
