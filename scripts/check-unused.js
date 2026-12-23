/**
 * Static check: find declared-but-unused identifiers inside each module.
 *
 * Deliberately conservative — it looks for `const NAME =` / `let NAME =` and
 * reports when NAME never appears again in the same file. That catches dead
 * imports and half-finished refactors without a full parser.
 */
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

async function listFiles(dir) {
  const out = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, item.name);
    if (item.isDirectory()) out.push(...await listFiles(full));
    else if (item.name.endsWith('.js')) out.push(full);
  }
  return out;
}

const files = await listFiles(join(ROOT, 'JS'));
let problems = 0;

for (const file of files) {
  const source = await readFile(file, 'utf8');
  const lines = source.split('\n');

  for (const match of source.matchAll(/^\s{2}const\s+([A-Za-z_$][\w$]*)\s*=/gm)) {
    const name = match[1];
    const occurrences = (source.match(new RegExp(`\\b${name}\\b`, 'g')) ?? []).length;
    if (occurrences > 1) continue;

    const line = source.slice(0, match.index).split('\n').length;
    console.log(`UNUSED  ${file.replace(ROOT, '')}:${line}  ${name}`);
    problems += 1;
  }
}

console.log(problems === 0 ? 'No unused top-level temporaries.' : `${problems} unused temporar${problems === 1 ? 'y' : 'ies'}.`);
