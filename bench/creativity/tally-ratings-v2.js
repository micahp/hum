#!/usr/bin/env node
// Tally round r2 (audit A3). Validates every ballot first (same rules as r1). Reports, per system:
//   conditional ratings   dimension means over produced, rated families (family = mean over raters),
//                         family-cluster bootstrap 95% CI, families rated / assigned
//   outcome               all assigned families: success per key.outcome_rule; no_output, error,
//                         abstained, constraint misses and below-threshold lines are failures; pending
//                         systems are reported and excluded from every denominator
//   paired                conditional dimension differences on families both systems produced (with n),
//                         and the unconditional win / tie / loss of the outcome over all assigned families
// Ballots are split by rater_kind; only human ballots count toward claims.
//   node bench/creativity/tally-ratings-v2.js <key.json> votes-*.json
import fs from 'node:fs';
import { mulberry32 } from '../../lyrics/compose.js';
import { validateRatingBallots } from './tally-ratings.js';

function bootstrap(byFamily, iters = 2000, seed = 42) {
    const fams = Object.keys(byFamily);
    if (!fams.length) return null;
    const rand = mulberry32(seed);
    const stats = [];
    for (let k = 0; k < iters; k++) { let s = 0; for (let j = 0; j < fams.length; j++) s += byFamily[fams[Math.floor(rand() * fams.length)]]; stats.push(s / fams.length); }
    stats.sort((a, b) => a - b);
    return [+stats[Math.floor(0.025 * iters)].toFixed(2), +stats[Math.floor(0.975 * iters)].toFixed(2)];
}
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function validateBallotsV2(key, ballots) {
    // r1 validation expects key.items[x].system; it only reads round_id, dims and item ids
    const errors = validateRatingBallots(key, ballots);
    ballots.forEach((b, i) => { if (!b.rater_kind || !(b.rater_kind === 'human' || /^ai:/.test(b.rater_kind))) errors.push(`ballot ${i + 1}: rater_kind must be "human" or "ai:<model>"`); });
    return errors;
}

export function tallyV2(key, ballots, { raterKind = 'human' } = {}) {
    const errors = validateBallotsV2(key, ballots);
    if (errors.length) throw new Error(`invalid ballots:\n  ${errors.join('\n  ')}`);
    const used = ballots.filter((b) => (raterKind === 'human' ? b.rater_kind === 'human' : b.rater_kind !== 'human'));
    const humans = ballots.filter((b) => b.rater_kind === 'human').length;
    const out = {
        round_id: key.round_id, rater_kind: raterKind, raters: used.length, human_raters: humans,
        claims_allowed: raterKind === 'human' && humans >= key.min_raters_for_claims,
        pending: key.pending, outcome_rule: key.outcome_rule, systems: {}, paired: {}, consistency: [],
    };
    // per item, per dim: list of rater scores
    const scores = {};
    for (const b of used) {
        const by = Object.fromEntries(b.votes.map((v) => [v.item, v]));
        let agree = 0; let total = 0;
        for (const [item, meta] of Object.entries(key.items)) {
            const v = by[item];
            if (meta.repeat_of) { for (const d of key.dims) { total++; if (Math.abs(v[d] - by[meta.repeat_of][d]) <= 1) agree++; } continue; }
            for (const d of key.dims) ((scores[item] ??= {})[d] ??= []).push(v[d]);
        }
        out.consistency.push({ rater: b.rater, within_one_point: total ? +(agree / total).toFixed(2) : null });
    }
    const systems = key.systems.filter((s) => !key.pending.includes(s));
    const outcome = {}; // system -> family -> 1 | 0
    for (const s of systems) {
        const rows = key.assigned.filter((a) => a.system === s);
        const st = { assigned: rows.length, produced: 0, rated: 0, no_output: 0, error: 0, abstained: 0, constraint_missed: 0, below_threshold: 0, unrated: 0, success: 0 };
        const dims = {};
        outcome[s] = {};
        for (const a of rows) {
            let ok = 0;
            if (a.status !== 'produced') st[a.status] = (st[a.status] || 0) + 1;
            else {
                st.produced++;
                const sc = scores[a.item];
                if (!sc) st.unrated++;
                else {
                    st.rated++;
                    for (const d of key.dims) (dims[d] ??= {})[a.family] = mean(sc[d]);
                    const meets = Object.entries(key.outcome_rule.thresholds).every(([d, t]) => median(sc[d]) >= t);
                    if (!a.auto.both_constraints) st.constraint_missed++;
                    else if (!meets) st.below_threshold++;
                    else ok = 1;
                }
            }
            st.success += ok;
            outcome[s][a.family] = sc_ok(a, scores) ? ok : null; // null: produced but unrated (cannot decide)
        }
        out.systems[s] = {
            outcome: { ...st, success_rate_all_assigned: st.unrated ? null : +(st.success / st.assigned).toFixed(2), coverage: +(st.produced / st.assigned).toFixed(2) },
            conditional: Object.fromEntries(Object.entries(dims).map(([d, byFam]) => [d, { mean: +mean(Object.values(byFam)).toFixed(2), ci95: bootstrap(byFam), families_rated: Object.keys(byFam).length, families_assigned: st.assigned }])),
        };
    }
    for (let i = 0; i < systems.length; i++) for (let j = i + 1; j < systems.length; j++) {
        const [a, b] = [systems[i], systems[j]];
        const res = { conditional: {}, outcome: { win: 0, tie: 0, loss: 0, undecided: 0, families: 0 } };
        for (const d of key.dims) {
            const A = out.systems[a].conditional[d] ? Object.fromEntries(key.assigned.filter((x) => x.system === a && scores[x.item]).map((x) => [x.family, mean(scores[x.item][d])])) : {};
            const B = out.systems[b].conditional[d] ? Object.fromEntries(key.assigned.filter((x) => x.system === b && scores[x.item]).map((x) => [x.family, mean(scores[x.item][d])])) : {};
            const diff = {};
            for (const f of Object.keys(A)) if (f in B) diff[f] = A[f] - B[f];
            res.conditional[d] = { mean_diff: Object.keys(diff).length ? +mean(Object.values(diff)).toFixed(2) : null, ci95: bootstrap(diff), families_both_produced: Object.keys(diff).length };
        }
        for (const f of Object.keys(outcome[a])) {
            res.outcome.families++;
            const x = outcome[a][f]; const y = outcome[b][f];
            if (x == null || y == null) res.outcome.undecided++; else if (x > y) res.outcome.win++; else if (x < y) res.outcome.loss++; else res.outcome.tie++;
        }
        out.paired[`${a} vs ${b}`] = res;
    }
    return out;
}
/** A family's outcome is decided when the system did not produce (failure) or its item was rated. */
function sc_ok(a, scores) { return a.status !== 'produced' || Boolean(scores[a.item]); }

if (import.meta.url === `file://${process.argv[1]}`) {
    const [keyFile, ...files] = process.argv.slice(2);
    const key = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
    const ballots = files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
    const res = { human: tallyV2(key, ballots), ai: ballots.some((b) => b.rater_kind !== 'human') ? tallyV2(key, ballots, { raterKind: 'ai' }) : null };
    console.log(JSON.stringify(res, null, 2));
    if (!res.human.claims_allowed) console.error(`\n${res.human.human_raters} human rater(s); ${key.min_raters_for_claims} is the pilot minimum. No quality claim may be made from this tally. AI ratings are diagnostics, not human evidence.`);
}
