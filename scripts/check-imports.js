/**
 * Static check: every named import actually exists as a named export in the
 * target module. Catches the class of error that only shows up at runtime.
 */
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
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

function parseExports(source) {
  const names = new Set();
  const patterns = [
    /export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g,
    /export\s+class\s+([A-Za-z_$][\w$]*)/g,
    /export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g,
    /export\s*\{([^}]+)\}/g
  ];

  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(source))) {
      if (pattern.source.startsWith('export\\s*\\{')) {
        for (const part of match[1].split(',')) {
          const cleaned = part.trim().split(/\s+as\s+/).pop().trim();
          if (cleaned) names.add(cleaned);
        }
      } else {
        names.add(match[1]);
      }
    }
  }

  if (/export\s+default/.test(source)) names.add('default');
  return names;
}

function parseImports(source) {
  const out = [];
  const pattern = /import\s+(?:([\w$]+)\s*,\s*)?(?:\{([^}]*)\}|\*\s+as\s+([\w$]+)|([\w$]+))?\s*from\s*['"]([^'"]+)['"]/g;
  let match;

  while ((match = pattern.exec(source))) {
    const [, leadingDefault, namedBlock, namespace, bareDefault, specifier] = match;
    const names = [];

    if (leadingDefault) names.push({ name: leadingDefault, type: 'default' });
    if (bareDefault) names.push({ name: bareDefault, type: 'default' });
    if (namespace) names.push({ name: namespace, type: 'namespace' });
    if (namedBlock) {
      for (const part of namedBlock.split(',')) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const [imported, local] = trimmed.split(/\s+as\s+/);
        names.push({ name: imported.trim(), local: (local ?? imported).trim(), type: 'named' });
      }
    }

    out.push({ specifier, names });
  }

  return out;
}

const files = await listJs(join(ROOT, 'JS'));
const exportMap = new Map();

for (const file of files) {
  const source = await readFile(file, 'utf8');
  exportMap.set(file, parseExports(source));
}

let problems = 0;

for (const file of files) {
  const source = await readFile(file, 'utf8');

  for (const { specifier, names } of parseImports(source)) {
    if (!specifier.startsWith('.')) continue;

    const target = resolve(dirname(file), specifier);
    const targetExports = exportMap.get(target);

    if (!targetExports) {
      console.log(`MISSING MODULE  ${file.replace(ROOT, '')}  ->  ${specifier}`);
      problems += 1;
      continue;
    }

    for (const { name, local, type } of names) {
      if (type === 'namespace') continue;
      if (type === 'default') {
        if (!targetExports.has('default')) {
          console.log(`MISSING DEFAULT  ${file.replace(ROOT, '')}  ->  ${specifier}`);
          problems += 1;
        }
        continue;
      }
      if (!targetExports.has(name)) {
        console.log(`MISSING EXPORT  ${file.replace(ROOT, '')}  imports "${name}" (as ${local}) from ${specifier}`);
        problems += 1;
      }
    }
  }
}

console.log(problems === 0 ? '\nAll imports resolve.' : `\n${problems} problem(s).`);
process.exit(problems === 0 ? 0 : 1);
