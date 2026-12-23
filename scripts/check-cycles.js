/**
 * Static check: detect import cycles.
 *
 * A cycle in ES modules does not always fail loudly — it can produce undefined
 * bindings at module-evaluation time, which surfaces as a mysterious runtime
 * error much later. Catching it here is cheaper than debugging it in a browser.
 */
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve, dirname, relative } from 'node:path';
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

const files = await listJs(join(ROOT, 'JS'));
const graph = new Map();

for (const file of files) {
  const source = await readFile(file, 'utf8');
  const deps = [];
  for (const match of source.matchAll(/^\s*(?:import|export)[^'"]*from\s*['"](\.[^'"]+)['"]/gm)) {
    deps.push(resolve(dirname(file), match[1]));
  }
  graph.set(file, deps);
}

const IN_PROGRESS = 1;
const DONE = 2;
const state = new Map();
const cycles = [];

function visit(node, stack) {
  const status = state.get(node);
  if (status === DONE) return;
  if (status === IN_PROGRESS) {
    const start = stack.indexOf(node);
    cycles.push(stack.slice(start).concat(node));
    return;
  }

  state.set(node, IN_PROGRESS);
  stack.push(node);

  for (const dep of graph.get(node) ?? []) {
    if (graph.has(dep)) visit(dep, stack);
  }

  stack.pop();
  state.set(node, DONE);
}

for (const file of files) visit(file, []);

if (cycles.length === 0) {
  console.log('No import cycles.');
  process.exit(0);
}

console.log(`${cycles.length} import cycle(s):\n`);
for (const cycle of cycles) {
  console.log('  ' + cycle.map((file) => relative(ROOT, file)).join('\n    -> '));
}
process.exit(1);
