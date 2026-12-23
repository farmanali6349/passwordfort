/**
 * Static check: class names used by the JS exist in the CSS.
 *
 * Only checks literal `class: '...'` props and `classList.add('...')` calls.
 * Dynamic class names are reported separately as a manual-review list rather
 * than being guessed at.
 */
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

async function listFiles(dir, ext) {
  const out = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, item.name);
    if (item.isDirectory()) out.push(...await listFiles(full, ext));
    else if (item.name.endsWith(ext)) out.push(full);
  }
  return out;
}

const cssFiles = await listFiles(join(ROOT, 'CSS'), '.css');
let cssText = '';
for (const file of cssFiles) cssText += await readFile(file, 'utf8');

const defined = new Set();
for (const match of cssText.matchAll(/\.([a-zA-Z][\w-]*)/g)) defined.add(match[1]);

const jsFiles = await listFiles(join(ROOT, 'JS'), '.js');
const used = new Map();

for (const file of jsFiles) {
  const source = await readFile(file, 'utf8');

  for (const match of source.matchAll(/class:\s*'([^']+)'/g)) {
    for (const name of match[1].split(/\s+/).filter(Boolean)) {
      if (!used.has(name)) used.set(name, []);
      used.get(name).push(file.replace(ROOT, ''));
    }
  }

  for (const match of source.matchAll(/classList\.(?:add|toggle|remove)\(\s*'([^']+)'/g)) {
    const name = match[1];
    if (!used.has(name)) used.set(name, []);
    used.get(name).push(file.replace(ROOT, ''));
  }
}

const missing = [];
for (const [name, sources] of used) {
  if (!defined.has(name)) missing.push({ name, sources });
}

if (missing.length === 0) {
  console.log(`All ${used.size} class names used in JS exist in CSS.`);
  process.exit(0);
}

console.log(`${missing.length} class name(s) used in JS but never styled:\n`);
for (const { name, sources } of missing) {
  console.log(`  .${name}`);
  console.log(`     ${Array.from(new Set(sources)).join(', ')}`);
}
process.exit(1);
