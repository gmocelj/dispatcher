// Makes a screenshot smaller without changing a pixel, and drops everything that is not needed to show it. The browser
// predicts every row from the one above, which suits photographs; flat areas and text pack better as they are.
import fs from 'node:fs';
import zlib from 'node:zlib';

export function squeeze(file) {
  const b = fs.readFileSync(file), data = []; for (let i = 8; i < b.length;) { const n = b.readUInt32BE(i); if (b.toString('latin1', i + 4, i + 8) === 'IDAT') data.push(b.subarray(i + 8, i + 8 + n)); i += 12 + n; }
  const head = b.subarray(16, 29), size = { 2: 3, 6: 4 }[head[9]]; if (head[8] !== 8 || !size || head[12]) return; // only plain RGB and RGBA
  const W = head.readUInt32BE(0) * size + 1, raw = zlib.inflateSync(Buffer.concat(data));
  for (let y = 0; y < raw.length; y += W) {
    const f = raw[y]; raw[y] = 0; if (!f) continue;
    for (let x = 1; x < W; x++) {
      const left = x > size ? raw[y + x - size] : 0, up = y ? raw[y - W + x] : 0, corner = y && x > size ? raw[y - W + x - size] : 0, p = left + up - corner, a = Math.abs(p - left), c = Math.abs(p - up), d = Math.abs(p - corner);
      raw[y + x] += f === 1 ? left : f === 2 ? up : f === 3 ? (left + up) >> 1 : a <= c && a <= d ? left : c <= d ? up : corner;
    }
  }
  const chunk = (type, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(type, 4, 'latin1'); d.copy(o, 8); o.writeUInt32BE(zlib.crc32(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
  const out = Buffer.concat([b.subarray(0, 8), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0))]); if (out.length < b.length) fs.writeFileSync(file, out);
}
