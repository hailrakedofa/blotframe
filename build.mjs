import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const code = ['core.js', 'ticket.js', 'editor.js'].map(file => read('src/' + file)).join('\n');
if (/<\/script/i.test(code)) throw new Error('An embedded script closes early.');
const hash = createHash('sha256').update(code).digest('base64');
const html = read('src/shell.html')
  .replace('SCRIPT-HASH', () => hash)
  .replace('/* CSS */', () => read('src/workspace.css'))
  .replace('/* CODE */', () => code);
const filename = 'Blotframe.html';
if (process.argv.includes('--check')) {
  if (read(filename) !== html) throw new Error('Run npm run build to update ' + filename);
} else {
  writeFileSync(new URL(filename, import.meta.url), html);
}
console.log(filename + '   sha256:' + createHash('sha256').update(html).digest('hex'));
