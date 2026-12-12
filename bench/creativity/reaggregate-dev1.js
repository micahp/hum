#!/usr/bin/env node
// Re-aggregate the PRESERVED dev1 rows with the v2 aggregation (read-only on dev1). Shows which dev1
// numbers change when joint operand presence is a per-row conjunction and when rates are reported
// unconditional and conditional. Writes bench/creativity/results/dev2/dev1-reaggregated.json.
import fs from 'node:fs';
import path from 'node:path';
import { aggregate, dev1OperandAggregate, EVAL_VERSION } from './metrics-v2.js';
import { root, fileEntry } from './manifest.js';

const src = path.join(root, 'bench/creativity/results/dev1/results.jsonl');
const rows = fs.readFileSync(src, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((r) => ({ ...r, status: r.produced ? 'produced' : 'no_output' }));
const groups = {};
for (const r of rows) (groups[`${r.task} ${r.system} [${r.frame}]`] ??= []).push(r);
const out = {};
for (const [k, rs] of Object.entries(groups).sort()) {
    const a = aggregate(rs);
    out[k] = { assigned: a.assigned, produced: a.produced, both_constraints: a.unconditional.both_constraints, both_constraints_conditional: a.conditional.both_constraints,
        operands_dev1_min_aggregate: +dev1OperandAggregate(rs).toFixed(2), operands_per_row_conjunction: a.unconditional.literal_operands_both_diag,
        changed: +dev1OperandAggregate(rs).toFixed(2) !== a.unconditional.literal_operands_both_diag };
}
const file = path.join(root, 'bench/creativity/results/dev2/dev1-reaggregated.json');
fs.writeFileSync(file, `${JSON.stringify({ eval_version: EVAL_VERSION, source: fileEntry(src), conditions: out }, null, 2)}\n`);
for (const [k, v] of Object.entries(out)) if (v.changed) console.log('changed', k, v.operands_dev1_min_aggregate, '->', v.operands_per_row_conjunction);
