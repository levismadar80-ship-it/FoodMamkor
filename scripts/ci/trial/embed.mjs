// Trial, removed after it ran (MEH-3080). node embed.mjs data.json model prefix out.bin
import { pipeline } from '@huggingface/transformers';
import fs from 'node:fs';
const [, , data, model, prefix, out] = process.argv;
const { texts } = JSON.parse(fs.readFileSync(data));
const pipe = await pipeline('feature-extraction', model, { dtype: 'q8' });
const order = texts.map((t, i) => i).sort((a, b) => texts[a].length - texts[b].length);
let all, n = 0;
for (let i = 0; i < order.length; i += 32) {
  const ids = order.slice(i, i + 32);
  const r = await pipe(ids.map((j) => (prefix === '-' ? '' : prefix) + texts[j]), { pooling: model.includes('bge') ? 'cls' : 'mean', normalize: true });
  const d = r.dims[1];
  all ??= new Float32Array(texts.length * d);
  ids.forEach((j, k) => all.set(r.data.subarray(k * d, k * d + d), j * d));
  n += ids.length;
}
fs.writeFileSync(out, Buffer.from(all.buffer));
console.log(model, n);
