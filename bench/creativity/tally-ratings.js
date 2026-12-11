#!/usr/bin/env node
// Tally C03/C08 bar ratings. Validates every ballot before counting anything.
//   node bench/creativity/tally-ratings.js <key.json> votes-*.json
// Means per system per dimension (repeats excluded), family-cluster bootstrap 95% CIs, paired
// family-level differences between systems, and repeat consistency per rater. With fewer than
// key.min_raters_for_claims raters, claims_allowed is false.
import fs from 'node:fs';
import { mulberry32 } from '../../lyrics/compose.js';

export function validateRatingBallots(key, ballots) {
    const errors = [];
    const ids = new Set();
    const raters = new Set();
    const items = Object.keys(key.items);
    ballots.forEach((b, i) => {
        const w = `ballot ${i + 1}${b.rater ? ` (${b.rater})` : ''}`;
        if (b.round_id !== key.round_id) errors.push(`${w}: round ${b.round_id} is not ${key.round_id}`);
        if (!b.ballot_id) errors.push(`${w}: missing ballot_id`);
        else if (ids.has(b.ballot_id)) errors.push(`${w}: duplicate ballot_id`); else ids.add(b.ballot_id);
        const r = String(b.rater || '').trim().toLowerCase();
        if (!r) errors.push(`${w}: missing rater`); else if (raters.has(r)) errors.push(`${w}: rater already submitted`); else raters.add(r);
        const seen = new Set();
        for (const v of b.votes || []) {
            if (!key.items[v.item]) { errors.push(`${w}: unknown item ${v.item}`); continue; }
            if (seen.has(v.item)) errors.push(`${w}: item ${v.item} rated twice`);
            seen.add(v.item);
            for (const d of key.dims) if (!Number.isInteger(v[d]) || v[d] < 1 || v[d] > 5) errors.push(`${w}: ${v.item} ${d} must be an integer 1-5`);
        }
        const miss = items.filter((x) => !seen.has(x));
        if (miss.length) errors.push(`${w}: ${miss.length} items unrated`);
    });
    return errors;
}

function bootstrap(byFamily, iters = 2000, seed = 42) {
    const fams = Object.keys(byFamily);
    if (!fams.length) return null;
    const rand = mulberry32(seed);
    const stats = [];
    for (let k = 0; k < iters; k++) { let s = 0; let n = 0; for (let j = 0; j < fams.length; j++) { const v = byFamily[fams[Math.floor(rand() * fams.length)]]; s += v; n++; } stats.push(s / n); }
    stats.sort((a, b) => a - b);
    return [+stats[Math.floor(0.025 * iters)].toFixed(2), +stats[Math.floor(0.975 * iters)].toFixed(2)];
}

export function tallyRatings(key, ballots) {
    const errors = validateRatingBallots(key, ballots);
    if (errors.length) throw new Error(`invalid ballots:\n  ${errors.join('\n  ')}`);
    const out = { round_id: key.round_id, raters: ballots.length, claims_allowed: ballots.length >= key.min_raters_for_claims, pending: key.pending, systems: {}, paired: {}, consistency: [] };
    // cell[system][dim][family] = mean over raters
    const cell = {};
    for (const b of ballots) {
        const byItem = Object.fromEntries(b.votes.map((v) => [v.item, v]));
        let agree = 0; let total = 0;
        for (const [item, meta] of Object.entries(key.items)) {
            const v = byItem[item];
            if (meta.repeat_of) { for (const d of key.dims) { total++; if (Math.abs(v[d] - byItem[meta.repeat_of][d]) <= 1) agree++; } continue; }
            for (const d of key.dims) ((cell[meta.system] ??= {})[d] ??= {})[meta.family] = [...(cell[meta.system][d][meta.family] || []), v[d]];
        }
        out.consistency.push({ rater: b.rater, within_one_point: total ? +(agree / total).toFixed(2) : null });
    }
    const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
    for (const [s, dims] of Object.entries(cell)) {
        out.systems[s] = {};
        for (const [d, fams] of Object.entries(dims)) {
            const byFam = Object.fromEntries(Object.entries(fams).map(([f, v]) => [f, mean(v)]));
            out.systems[s][d] = { mean: +mean(Object.values(byFam)).toFixed(2), ci95: bootstrap(byFam), families: Object.keys(byFam).length };
        }
    }
    const sys = Object.keys(cell);
    for (let i = 0; i < sys.length; i++) for (let j = i + 1; j < sys.length; j++) {
        const [a, b] = [sys[i], sys[j]];
        const res = {};
        for (const d of key.dims) {
            const diff = {};
            for (const f of Object.keys(cell[a][d])) if (cell[b][d][f]) diff[f] = mean(cell[a][d][f]) - mean(cell[b][d][f]);
            res[d] = { mean_diff: Object.keys(diff).length ? +mean(Object.values(diff)).toFixed(2) : null, ci95: bootstrap(diff), families: Object.keys(diff).length };
        }
        out.paired[`${a} - ${b}`] = res;
    }
    return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [keyFile, ...files] = process.argv.slice(2);
    const key = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
    const res = tallyRatings(key, files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))));
    console.log(JSON.stringify(res, null, 2));
    if (!res.claims_allowed) console.error(`\nONLY ${res.raters} rater(s): fewer than ${key.min_raters_for_claims}. No architectural claim may be made from this tally.`);
}
