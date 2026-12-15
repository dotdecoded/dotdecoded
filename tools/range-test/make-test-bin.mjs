// Writes test.bin (5 MiB, 5,242,880 bytes) next to this script.
// The bytes look random (so no host can usefully compress them) but follow a fixed formula,
// so range.html can recompute any byte and check that the host returned exactly the right ones.
// Usage: node make-test-bin.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SIZE = 5 * 1024 * 1024;
// Same function as in range.html: byte i of the file.
export function byteAt(i) {
  let x = (Math.floor(i / 4) + 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  x = (x ^ (x >>> 16)) >>> 0;
  return (x >>> (8 * (i % 4))) & 255;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const buf = Buffer.alloc(SIZE);
  for (let i = 0; i < SIZE; i++) buf[i] = byteAt(i);
  const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'test.bin');
  fs.writeFileSync(out, buf);
  console.log(`wrote ${out} (${SIZE} bytes)`);
}
