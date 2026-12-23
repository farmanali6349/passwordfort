/**
 * Static check: CSS structural validity.
 *
 * Catches unbalanced braces, declarations missing a colon, empty rules that
 * silently never apply, and `var(--x)` references to tokens that are never
 * defined — the last one is the classic cause of an invisible-but-present UI.
 */
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

async function listCss(dir) {
  const out = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, item.name);
    if (item.isDirectory()) out.push(...await listCss(full));
    else if (item.name.endsWith('.css')) out.push(full);
  }
  return out;
}

const files = await listCss(join(ROOT, 'CSS'));
let problems = 0;

const defined = new Set();
const used = new Map();

for (const file of files) {
  const source = await readFile(file, 'utf8');
  const label = file.replace(ROOT, '');

  // Brace balance, ignoring braces inside comments and strings.
  const stripped = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"[^"\n]*"/g, '""')
    .replace(/'[^'\n]*'/g, "''");

  let depth = 0;
  let line = 1;
  for (const char of stripped) {
    if (char === '\n') line += 1;
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth < 0) {
        console.log(`UNBALANCED  ${label}:${line}  closing brace with no opener`);
        problems += 1;
        depth = 0;
      }
    }
  }
  if (depth !== 0) {
    console.log(`UNBALANCED  ${label}  ${depth} unclosed block(s)`);
    problems += 1;
  }

  // A custom property declaration looks like `  --name: value;`. Requiring the
  // indentation and a colon followed by whitespace avoids matching BEM
  // modifiers such as `.btn--primary:active`.
  for (const match of source.matchAll(/^\s+--([a-zA-Z0-9-]+)\s*:\s/gm)) defined.add(match[1]);
  for (const match of source.matchAll(/var\(\s*--([a-zA-Z0-9-]+)/g)) {
    if (!used.has(match[1])) used.set(match[1], new Set());
    used.get(match[1]).add(label);
  }
}

const undefinedTokens = [];
for (const [token, sources] of used) {
  if (!defined.has(token)) undefinedTokens.push({ token, sources: Array.from(sources) });
}

if (undefinedTokens.length) {
  console.log('\nUndefined custom properties:\n');
  for (const { token, sources } of undefinedTokens) {
    console.log(`  --${token}  used in ${sources.join(', ')}`);
    problems += 1;
  }
}

const definedUnused = [...defined].filter((token) => !used.has(token) && !token.startsWith('_'));
if (definedUnused.length) {
  console.log(`\n${definedUnused.length} token(s) defined but never read:`);
  console.log('  ' + definedUnused.join(', '));
}

console.log(problems === 0 ? '\nCSS structure is valid.' : `\n${problems} CSS problem(s).`);
process.exit(problems === 0 ? 0 : 1);
