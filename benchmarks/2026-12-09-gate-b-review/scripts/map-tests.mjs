// Maps each changed non-zone file in the range to the zones whose files it imports.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { zones } from './zones.mjs';
const repo = process.argv[2];
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });
const changed = git('diff', '--name-only', 'f4020cf', '398c9bf', '--', 'src', 'sandbox', 'scripts', 'tests', 'package.json', 'knip.jsonc').trim().split('\n');
const owner = new Map();
for (const [z, fs] of Object.entries(zones)) for (const f of fs) owner.set(f.replace(/\.(ts|mjs|js)$/, ''), z);
for (const f of fs()) {}
function fs() { return []; }
const rows = [];
for (const f of changed) {
  if ([...owner.keys()].some((k) => f.startsWith(k + '.') && !/\.test\.|\.spec\./.test(f))) continue;
  let src = '';
  try { src = git('show', `398c9bf:${f}`); } catch { rows.push([f, 'deleted']); continue; }
  const hit = new Set();
  for (const m of src.matchAll(/(?:from\s+|import\(\s*|require\(\s*)['"]([^'"]+)['"]/g)) {
    let s = m[1];
    if (s.startsWith('@/')) s = 'src/' + s.slice(2);
    else if (s.startsWith('.')) s = path.posix.join(path.posix.dirname(f), s);
    else continue;
    s = s.replace(/\.(ts|mjs|js)$/, '');
    if (owner.has(s)) hit.add(owner.get(s));
  }
  // Text references to zone files (fixtures spawned by path, e.g. fake-claude.mjs, proxy.mjs).
  for (const [k, z] of owner) if (src.includes(path.posix.basename(k) + '.mjs') || src.includes(path.posix.basename(k) + '.txt')) hit.add(z);
  rows.push([f, [...hit].sort().join(',') || '-']);
}
for (const r of rows) console.log(r.join('\t'));
