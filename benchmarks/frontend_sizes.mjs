// Summarize built frontend files by compressed size.
// Usage: node benchmarks/frontend_sizes.mjs > benchmarks/frontend-sizes.txt
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = fileURLToPath(new URL('../dist/assets/', import.meta.url));
const rows = readdirSync(directory)
  .filter((name) => /\.(js|css)$/.test(name))
  .map((name) => {
    const path = join(directory, name);
    const bytes = readFileSync(path);
    return {
      name,
      raw: statSync(path).size,
      gzip: gzipSync(bytes, { level: 9 }).length,
    };
  })
  .sort((a, b) => b.gzip - a.gzip);

const kb = (bytes) => (bytes / 1024).toFixed(2);
console.log(`| asset | raw KB | gzip KB |`);
console.log(`| --- | ---: | ---: |`);
for (const row of rows) console.log(`| ${row.name} | ${kb(row.raw)} | ${kb(row.gzip)} |`);

const entry = rows.find((row) => row.name.startsWith('index-') && row.name.endsWith('.js'));
const entryCss = rows.find((row) => row.name.startsWith('index-') && row.name.endsWith('.css'));
const editor = rows.find((row) => row.name.startsWith('EditorPane-') && row.name.endsWith('.js'));
console.log(`\nentry JS gzip: ${entry ? kb(entry.gzip) : 'missing'} KB`);
console.log(`entry CSS gzip: ${entryCss ? kb(entryCss.gzip) : 'missing'} KB`);
console.log(`editor chunk gzip: ${editor ? kb(editor.gzip) : 'missing'} KB`);
