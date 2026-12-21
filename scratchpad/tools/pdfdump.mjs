// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Minimal PDF dumper: extracts DCTDecode images as .jpg and inflates FlateDecode streams, printing text operators (Tj/TJ).
// usage: node pdfdump.mjs file.pdf outDir
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [file, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const buf = fs.readFileSync(file);
const bin = buf.toString('latin1');
let idx = 0;
let n = 0;
const texts = [];
while ((idx = bin.indexOf('stream', idx)) !== -1) {
  const dictStart = bin.lastIndexOf('<<', idx);
  const dict = bin.slice(dictStart, idx);
  let start = idx + 6;
  if (bin[start] === '\r') start++;
  if (bin[start] === '\n') start++;
  const end = bin.indexOf('endstream', start);
  if (end === -1) break;
  const raw = buf.subarray(start, end);
  n++;
  if (/DCTDecode/.test(dict)) {
    const w = dict.match(/\/Width\s+(\d+)/)?.[1];
    const h = dict.match(/\/Height\s+(\d+)/)?.[1];
    const f = path.join(outDir, `img${n}_${w}x${h}.jpg`);
    fs.writeFileSync(f, raw);
    console.log('image', f);
  } else if (/FlateDecode/.test(dict) && !/\/Subtype\s*\/Image/.test(dict)) {
    try {
      const s = zlib.inflateSync(raw).toString('latin1');
      const parts = [];
      for (const m of s.matchAll(/\((?:\\.|[^\\)])*\)\s*Tj|\[(?:[^\]])*\]\s*TJ|<[0-9A-Fa-f\s]+>\s*Tj/g)) parts.push(m[0]);
      if (parts.length) texts.push(`--- stream ${n} (${parts.length} ops)\n` + parts.join(' ').slice(0, 6000));
    } catch {
      /* not inflatable */
    }
  }
  idx = end + 9;
}
fs.writeFileSync(path.join(outDir, 'text.txt'), texts.join('\n'));
console.log('streams', n, 'text streams', texts.length);
