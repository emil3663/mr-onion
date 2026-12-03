// Prints the same figures for X and Y: time, cost and turns of the brief's turns only.
import fs from 'node:fs';
const D66 = '<home>/d66';
for (const label of ['x', 'y']) {
  const r = JSON.parse(fs.readFileSync(`${D66}/results-${label}.json`, 'utf8'));
  const n = Math.max(...r.results.map(e => e.message));
  const briefMsg = n === 3 ? 2 : 1;
  const brief = r.results.filter(e => e.message === briefMsg);
  const before = r.results.filter(e => e.message < briefMsg);
  const base = before.length ? before[before.length - 1].total_cost_usd : 0;
  const first = brief[0], last = brief[brief.length - 1];
  const startMs = Date.parse(first.at) - first.duration_ms;
  const wallMin = (Date.parse(last.at) - startMs) / 60000;
  const cost = last.total_cost_usd - base;
  const turns = brief.reduce((s, e) => s + (e.num_turns || 0), 0);
  const apiMin = brief.reduce((s, e) => s + (e.duration_api_ms || 0), 0) / 60000;
  const usage = brief.reduce((s, e) => {
    const u = e.usage || {};
    s.in += u.input_tokens || 0; s.out += u.output_tokens || 0;
    s.cr += u.cache_read_input_tokens || 0; s.cw += u.cache_creation_input_tokens || 0; return s;
  }, { in: 0, out: 0, cr: 0, cw: 0 });
  console.log(`${label.toUpperCase()}: wall ${wallMin.toFixed(1)} min, API ${apiMin.toFixed(1)} min, cost $${cost.toFixed(2)}, turns ${turns}, `
    + `tokens out ${usage.out}, cache read ${usage.cr}, cache write ${usage.cw}, uncached in ${usage.in}, results ${brief.length}, final ${last.subtype}`);
  fs.writeFileSync(`${D66}/final-report-${label}.md`, String(brief.filter(e => (e.result || '').length > 200).pop()?.result || '').replace(/tfp-296-[xy]/g, `tfp-296-${label}`));
}
