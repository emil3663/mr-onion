// D66 stage 1 driver: one fresh headless Claude Code session per build.
// Usage: node drive-build.mjs <off|full> <runNumber>
// Reads the blind mapping itself, so the console and run log never name the label.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const D66 = '<home>/d66';
const [mode, run] = process.argv.slice(2);
if (!['off', 'full'].includes(mode) || !run) throw new Error('usage: <off|full> <run>');

const mapping = fs.readFileSync(`${D66}/mapping-tfp-296.txt`, 'utf8');
const label = mapping.match(new RegExp(`^${mode}=(\\w)$`, 'm'))[1];
const cwd = path.normalize(`${D66}/tfp-296-${label}`);
const brief = fs.readFileSync(`${D66}/brief-tfp-296.md`, 'utf8');
const log = fs.createWriteStream(`${D66}/run-${run}.log`);
const resultsFile = `${D66}/results-${label}.json`;

const claudeDir = path.join(os.homedir(), '.claude');
const projectFlag = path.join(claudeDir, 'ponytail-modes',
  createHash('sha256').update(cwd).digest('hex'));
const readFlag = () => { try { return fs.readFileSync(projectFlag, 'utf8').trim() || 'off'; } catch { return 'off'; } };

const messages = mode === 'full'
  ? ['/ponytail:ponytail full', brief, '/ponytail:ponytail off']
  : [brief];

const env = Object.fromEntries(Object.entries(process.env)
  .filter(([k]) => !/^CLAUDE/.test(k)));

const note = (s) => { const line = `[driver ${new Date().toISOString()}] ${s}`; log.write(line + '\n'); console.log(line); };

note(`run ${run} starting; ponytail flag before start: ${readFlag()}`);
const started = new Date().toISOString();
const child = spawn('claude', [
  '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
  '--include-hook-events', '--model', 'claude-opus-5-5', '--permission-mode', 'auto',
  '--max-budget-usd', '50',
], { cwd, env, shell: true });
note(`claude pid ${child.pid}`);

// A message is finished only when the session has given a result, has no
// background tasks of its own (it may end a turn to wait for one and resume on
// the notification), and the log has been quiet for QUIET_MS. Stdin stays open
// until then, so the session can carry on exactly as it would interactively.
const QUIET_MS = 60_000;
const results = [];
let i = 0;
let sawResult = false;
let bgTasks = 0;
let lastEvent = Date.now();
const send = () => {
  const text = messages[i];
  sawResult = false;
  note(`sending message ${i + 1} of ${messages.length}${i === 1 || mode === 'off' ? ' (the brief)' : `: ${text}`}`);
  child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n');
};

let buf = '';
child.stdout.on('data', (d) => {
  log.write(d);
  lastEvent = Date.now();
  buf += d;
  let nl;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
    let ev; try { ev = JSON.parse(line); } catch { continue; }
    if (ev.subtype === 'background_tasks_changed') bgTasks = (ev.tasks || []).length;
    if (ev.type === 'result') {
      sawResult = true;
      results.push({ message: i + 1, at: new Date().toISOString(), ...ev });
      note(`result in message ${i + 1}: ${ev.subtype}, ${ev.num_turns} turns, cost so far $${ev.total_cost_usd}, background tasks ${bgTasks}`);
    }
  }
});

const idle = setInterval(() => {
  if (!sawResult || bgTasks > 0 || Date.now() - lastEvent < QUIET_MS) return;
  sawResult = false;
  note(`message ${i + 1} finished (idle ${QUIET_MS / 1000}s, no background tasks); ponytail flag now: ${readFlag()}`);
  if (mode === 'full' && i === 0 && readFlag() !== 'full') {
    note('ABORT: ponytail did not switch to full; brief not sent');
    clearInterval(idle); child.stdin.end(); return;
  }
  i += 1;
  if (i < messages.length) send(); else { clearInterval(idle); child.stdin.end(); }
}, 5_000);
child.stderr.on('data', (d) => log.write(`[stderr] ${d}`));
child.on('exit', (code) => {
  clearInterval(idle);
  const finished = new Date().toISOString();
  fs.writeFileSync(resultsFile, JSON.stringify({ started, finished, exitCode: code, flagAfter: readFlag(), results }, null, 2));
  note(`claude exited ${code}; ponytail flag after: ${readFlag()}`);
  log.end();
});
send();
