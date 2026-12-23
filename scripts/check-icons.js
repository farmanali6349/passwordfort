/**
 * Static check: every `icon('name')` call refers to a key that exists in the
 * icon map. A typo here renders a fallback dot and looks like a design bug.
 */
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

async function listJs(dir) {
  const out = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, item.name);
    if (item.isDirectory()) out.push(...await listJs(full));
    else if (item.name.endsWith('.js')) out.push(full);
  }
  return out;
}

const iconSource = await readFile(join(ROOT, 'JS/ui/icons.js'), 'utf8');
const block = iconSource.slice(iconSource.indexOf('const PATHS'), iconSource.indexOf('export function icon'));
const available = new Set();
for (const match of block.matchAll(/^\s{2}(?:'([^']+)'|([\w-]+)):/gm)) {
  available.add(match[1] ?? match[2]);
}

const files = (await listJs(join(ROOT, 'JS'))).filter((file) => !file.endsWith('icons.js'));
let problems = 0;
let checked = 0;

for (const file of files) {
  const source = await readFile(file, 'utf8');
  for (const match of source.matchAll(/icon\(\s*'([^']+)'/g)) {
    checked += 1;
    if (!available.has(match[1])) {
      const line = source.slice(0, match.index).split('\n').length;
      console.log(`UNKNOWN ICON  ${file.replace(ROOT, '')}:${line}  "${match[1]}"`);
      problems += 1;
    }
  }
}

console.log(`Checked ${checked} icon references against ${available.size} definitions.`);
console.log(problems === 0 ? 'All icon names resolve.' : `${problems} unknown icon name(s).`);
process.exit(problems === 0 ? 0 : 1);
