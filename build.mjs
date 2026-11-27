/**
 * build.mjs — inline the patched HALOFLUX page into the client bundle.
 *
 * Why inline instead of serving the file: a client plugin bundle has no static
 * route of its own, and the blob URL keeps the iframe same-origin, so the panel
 * can write `contentWindow.__HF_DATA__` and the page can read it every frame.
 *
 *   node build.mjs
 */
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const htmlPath = join(here, 'haloflux', 'lab.html');
const tplPath = join(here, 'client.template.js');
const outPath = join(here, 'client.js');

const html = readFileSync(htmlPath, 'utf8');
const tpl = readFileSync(tplPath, 'utf8');

const hits = tpl.split('__LAB_HTML__').length - 1;
if (hits !== 1) {
  throw new Error('client.template.js must contain exactly one __LAB_HTML__ placeholder, found ' + hits);
}

// JSON.stringify gives a valid JS string literal, escaping quotes, newlines and
// any `</script>` sequence the HTML happens to contain.
const encoded = JSON.stringify(html);
// A function replacer, not a string: the page is full of `$` sequences from its
// own template literals, and String.replace would read `$&`, `$'`, `` $` ``
// and `$$` as replacement patterns and silently corrupt the bundle.
const out = tpl.replace('__LAB_HTML__', () => encoded);

writeFileSync(outPath, out, 'utf8');
const kb = (n) => (n / 1024).toFixed(1) + ' KB';
console.log('haloflux/lab.html  ', kb(html.length));
console.log('client.template.js ', kb(tpl.length));
console.log('client.js          ', kb(out.length), '→', outPath);
