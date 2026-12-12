#!/usr/bin/env node
// Blind rating round r2 for C03/C08 (dev split, T3), built on evaluation v2 (audit A3). Round r1 and its
// files stay as they were; r1 ballots are never valid for r2 (the round id is a hash of the key content).
//
//   node bench/creativity/rate-v2.js [--seed 7] [--repeat 8] [--out bench/creativity/rating-r2]
//
// Every (family, system) is ASSIGNED and recorded with a status: produced, no_output, error, abstained
// or pending (a reference that has not been collected). Only produced text is shown to raters; nothing is
// fabricated for a missing output. Identical texts from different systems in one family are rated once
// and the rating is credited to each system (the morph / licensed ablation differs on few families).
// Success, the all-assigned-family outcome, is defined BEFORE any vote (key.outcome_rule).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { mulberry32 } from '../../lyrics/compose.js';
import { measureLine, EVAL_VERSION } from './metrics-v2.js';
import { root, fileEntry, sha256 } from './manifest.js';

export const RATING_DIMS = ['grammar', 'fidelity', 'aptness', 'originality', 'flow'];
export const HUM_SYSTEMS = ['realize:legacy[oracle]', 'realize:compat[oracle]', 'realize:morph[oracle]', 'realize:licensed[oracle]', 'ngram[none]', 'concept-map:constrained[inventory]'];
export const REFS = { 'ref:claude-opus-5-5': 'claude-opus-5-5.answers.jsonl', 'ref:gpt-6.2-high': 'gpt-6.2-high.answers.jsonl' };
export const OUTCOME_RULE = {
    success: 'produced AND rhyme_ok AND syllables_in_window AND median human grammar >= 3 AND median human fidelity >= 3',
    thresholds: { grammar: 3, fidelity: 3 },
    failure: ['no_output', 'error', 'abstained', 'constraint missed', 'below a threshold'],
    excluded: ['pending (system not collected): reported, not counted in any denominator'],
    ties: 'paired family outcomes are win / tie / loss; ties are reported, never split',
    ratings_conditional: 'dimension means use produced, rated items only, with the number of families rated and assigned',
};
const readJsonl = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const ABSTAIN = /^\s*(i can(no|')t|i won't|sorry|n\/a|none)\b/i;

export function buildRound({ fams, results, refs, seed = 7, repeat = 8, label = 'r2' }) {
    const assigned = [];
    const texts = new Map(); // `${family}\t${text}` -> { family, text, systems: [] }
    for (const f of fams) {
        for (const s of [...HUM_SYSTEMS, ...Object.keys(REFS)]) {
            let text = null; let status; let auto = null;
            if (s.startsWith('ref:')) {
                if (!refs[s]) { assigned.push({ family: f.id, system: s, status: 'pending' }); continue; }
                text = refs[s][`${f.id}-T3`] ?? null;
                status = text == null || !String(text).trim() ? 'no_output' : ABSTAIN.test(text) ? 'abstained' : 'produced';
            } else {
                const [sys, frame] = s.replace(']', '').split('[');
                const r = results.find((x) => x.family === f.id && x.system === sys && x.frame === frame && x.task === 'T3' && x.seed === 1);
                if (!r) throw new Error(`no dev2 row for ${f.id} ${s}`);
                status = r.status; text = r.text;
            }
            if (status === 'produced') {
                const m = measureLine(text, f, 'T3');
                auto = { rhyme_ok: m.rhyme_ok, syllables_in_window: m.syllables_in_window, both_constraints: m.both_constraints, literal_operands_both: m.literal_operands_both };
                const k = `${f.id}\t${text}`;
                if (!texts.has(k)) texts.set(k, { family: f.id, text, systems: [], context: { tenor: f.tenor, vehicle: f.vehicle, ground: f.relations[0].ground, rhyme_anchor: f.constraints.rhyme_anchor } });
                texts.get(k).systems.push(s);
            }
            assigned.push({ family: f.id, system: s, status, auto });
        }
    }
    const pool = [...texts.values()].sort((a, b) => a.family.localeCompare(b.family) || a.text.localeCompare(b.text));
    const rand = mulberry32(seed);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const blind = pool.map((x, i) => ({ item: `i${String(i + 1).padStart(3, '0')}`, ...x }));
    const nrep = Math.min(repeat, blind.length);
    const reps = blind.filter((_, i) => i % Math.max(1, Math.floor(blind.length / nrep)) === 0).slice(0, nrep).map((x, i) => ({ ...x, item: `r${String(i + 1).padStart(3, '0')}`, repeat_of: x.item }));
    const all = [...blind, ...reps];
    for (const a of assigned) a.item = blind.find((b) => b.family === a.family && b.systems.includes(a.system))?.item ?? null;
    const body = {
        split: 'dev', task: 'T3', eval_version: EVAL_VERSION, dims: RATING_DIMS, systems: [...HUM_SYSTEMS, ...Object.keys(REFS)],
        pending: Object.keys(REFS).filter((r) => !refs[r]), outcome_rule: OUTCOME_RULE, min_raters_for_claims: 3, rater_kinds_for_claims: ['human'],
        assigned, items: Object.fromEntries(all.map((x) => [x.item, { family: x.family, systems: x.systems, repeat_of: x.repeat_of ?? null }])),
        texts: Object.fromEntries(all.map((x) => [x.item, x.text])),
    };
    const round_id = `c03c08-${label}-${sha256(JSON.stringify(body)).slice(0, 10)}`;
    return { key: { round_id, ...body }, pub: all.map((x) => ({ item: x.item, text: x.text, context: x.context })) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const { values: args } = parseArgs({ options: { seed: { type: 'string', default: '7' }, repeat: { type: 'string', default: '8' }, label: { type: 'string', default: 'r2' }, out: { type: 'string', default: path.join(root, 'bench/creativity/rating-r2') } } });
    const famFile = path.join(root, 'bench/creativity/dev-families.jsonl');
    const resFile = path.join(root, 'bench/creativity/results/dev2/results.jsonl');
    const refs = {};
    const inputs = { dev_families: fileEntry(famFile), dev2_results: fileEntry(resFile) };
    for (const [code, file] of Object.entries(REFS)) {
        const p = path.join(root, 'bench/creativity/references', file);
        if (fs.existsSync(p)) { refs[code] = Object.fromEntries(readJsonl(p).map((a) => [a.id, a.answer?.bar ?? null])); inputs[code] = fileEntry(p); }
    }
    const { key, pub } = buildRound({ fams: readJsonl(famFile), results: readJsonl(resFile), refs, seed: Number(args.seed), repeat: Number(args.repeat), label: args.label });
    key.inputs = inputs;
    key.created_at = new Date().toISOString();
    fs.mkdirSync(args.out, { recursive: true });
    fs.writeFileSync(path.join(args.out, 'key.json'), `${JSON.stringify(key, null, 2)}\n`);
    fs.writeFileSync(path.join(args.out, 'judge-items.jsonl'), pub.map((x) => JSON.stringify(x)).join('\n') + '\n'); // repeats included, as raters see them
    const html = fs.readFileSync(path.join(root, 'bench/creativity/rate.template.html'), 'utf8')
        .replace('__ROUND__', key.round_id).replace('__DIMS__', JSON.stringify(RATING_DIMS)).replace('__ITEMS__', JSON.stringify(pub).replace(/</g, '\\u003c'))
        .replace('round_id:ROUND,ballot_id', "round_id:ROUND,rater_kind:'human',ballot_id");
    fs.writeFileSync(path.join(args.out, 'rate.html'), html);
    const st = {};
    for (const a of key.assigned) st[a.status] = (st[a.status] || 0) + 1;
    console.log(`${key.round_id}: ${pub.filter((x) => x.item.startsWith('i')).length} items + ${pub.filter((x) => x.item.startsWith('r')).length} repeats; assigned ${key.assigned.length} ${JSON.stringify(st)}; pending ${key.pending.join(',') || 'none'}`);
}
