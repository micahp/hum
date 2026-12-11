#!/usr/bin/env node
// Score blind pairwise human-evaluation votes from bench/blind.js.
//
//   node bench/tally.js <blind-key.json> votes-*.json [--unblind]
//
// Per dimension (meaning, coherence, originality, wordplay, cadence, overall):
//  * head-to-head win rate per system pair, ties = 1/2;
//  * each system's win rate against all opponents.
// Intervals: Wilson (naive, every vote independent) AND a cluster bootstrap that resamples
// prompts, so repeated judgments of one prompt by several raters do not shrink the interval.
// Flipped repeats (same pair shown twice, sides swapped) give each rater's consistency and are
// EXCLUDED from the preference estimates. Ballots must match the key's round_id, and raters and
// ballot ids must be unique.
// Systems print as their opaque blind codes unless --unblind is passed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32 } from '../lyrics/compose.js';

export const DIMENSIONS = ['meaning', 'coherence', 'originality', 'wordplay', 'cadence', 'overall'];

export function wilson(p, n, z = 1.96) {
    if (!n) return [0, 1];
    const d = 1 + (z * z) / n;
    const c = (p + (z * z) / (2 * n)) / d;
    const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
    return [Math.max(0, c - h), Math.min(1, c + h)];
}

/** Cluster-bootstrap 95% CI resampling clusters (prompt ids) with replacement. */
export function clusterBootstrapCI(observations, { iters = 2000, seed = 42 } = {}) {
    if (!observations.length) return [0, 1];
    const byCluster = new Map();
    for (const obs of observations) {
        if (!byCluster.has(obs.cluster)) byCluster.set(obs.cluster, []);
        byCluster.get(obs.cluster).push(obs.value);
    }
    const clusters = [...byCluster.values()];
    if (clusters.length < 2) {
        const m = observations.reduce((a, b) => a + b.value, 0) / observations.length;
        return wilson(m, observations.length);
    }
    const rand = mulberry32(seed);
    const boot = [];
    for (let b = 0; b < iters; b++) {
        let sum = 0;
        let count = 0;
        for (let i = 0; i < clusters.length; i++) {
            const cl = clusters[Math.floor(rand() * clusters.length)];
            for (const v of cl) { sum += v; count++; }
        }
        boot.push(count ? sum / count : 0.5);
    }
    boot.sort((a, b) => a - b);
    return [boot[Math.floor(0.025 * iters)], boot[Math.floor(0.975 * iters)]];
}

/**
 * @param {object} key    parsed blind-key.json
 * @param {Array<{rater?: string, votes: object[]}>} ballots  parsed votes files
 * @returns per-dimension head-to-head and overall tables, plus consistency per rater
 */
export function validateBallots(key, ballots) {
    const errors = [];
    const raters = new Map();
    const ballotIds = new Set();
    ballots.forEach((b, i) => {
        const where = `ballot ${i + 1}${b.rater ? ` (${b.rater})` : ''}`;
        if (key.round_id && b.round_id !== key.round_id) errors.push(`${where}: round_id ${b.round_id ?? '<missing>'} != key ${key.round_id}`);
        if (key.round_id && !b.ballot_id) errors.push(`${where}: missing ballot_id`);
        if (b.ballot_id) {
            if (ballotIds.has(b.ballot_id)) errors.push(`${where}: duplicate ballot_id ${b.ballot_id} (same ballot submitted twice)`);
            ballotIds.add(b.ballot_id);
        }
        const r = String(b.rater || '').trim().toLowerCase();
        if (key.round_id && !r) errors.push(`${where}: missing rater`);
        if (r) {
            if (raters.has(r)) errors.push(`${where}: rater "${b.rater}" already submitted ballot ${raters.get(r)}`);
            else raters.set(r, i + 1);
        }
        const seen = new Set();
        for (const v of b.votes || []) {
            if (seen.has(v.pair)) errors.push(`${where}: pair ${v.pair} answered twice`);
            seen.add(v.pair);
        }
    });
    return errors;
}

/**
 * @param {object} key    parsed blind-key.json
 * @param {Array<{round_id?: string, ballot_id?: string, rater?: string, votes: object[]}>} ballots  parsed votes files
 * Primary preference estimates use ORIGINAL pairs only. Flipped repeats are used only for consistency.
 * Throws when a ballot is from another round, is a duplicate, or repeats a rater (keys with round_id).
 */
export function tally(key, ballots, { unblind = false } = {}) {
    const errors = validateBallots(key, ballots);
    if (errors.length) throw new Error(`invalid ballots:\n  ${errors.join('\n  ')}`);
    const pairs = new Map(key.pairs.map((p) => [p.pair, p]));
    const isRepeat = (k) => Boolean(k.repeat_of || k.repeat_of_flipped);
    const dims = key.dimensions || DIMENSIONS;
    const label = (code) => (unblind && key.unblind ? key.unblind[code] || code : code);
    const out = { raters: ballots.length, votes: 0, repeat_votes: 0, skipped: 0, dimensions: {}, consistency: [] };
    for (const d of dims) out.dimensions[d] = { head: new Map(), overall: new Map() };
    const unsing = new Map();

    ballots.forEach((ballot, ri) => {
        const rater = ballot.rater || `rater${ri + 1}`;
        const winnersByPair = new Map();
        const repeatsSeen = [];
        for (const v of ballot.votes || []) {
            const k = pairs.get(v.pair);
            // Legacy single-question votes ({ choice }) count as the overall dimension only.
            const choices = v.choices || (v.choice ? { overall: v.choice } : null);
            if (!k || !choices) { out.skipped++; continue; }
            const winners = {};
            for (const d of dims) {
                const c = choices[d];
                if (!c) continue;
                if (!['A', 'B', 'tie'].includes(c)) throw new Error(`${rater} ${v.pair}: bad choice "${c}" for ${d}`);
                winners[d] = c === 'tie' ? null : k[c];
            }
            winnersByPair.set(v.pair, winners);
            if (isRepeat(k)) { out.repeat_votes++; repeatsSeen.push(k); continue; }
            out.votes++;
            for (const d of Object.keys(winners)) {
                const winner = winners[d];
                const [a, b] = [k.A, k.B].sort();
                const T = out.dimensions[d];
                const h = T.head.get(`${a}|${b}`) || { a, b, aWins: 0, bWins: 0, ties: 0, obs: [] };
                if (!winner) h.ties++; else if (winner === a) h.aWins++; else h.bWins++;
                h.obs.push({ cluster: k.id, value: !winner ? 0.5 : winner === a ? 1 : 0 });
                T.head.set(`${a}|${b}`, h);
                for (const s of [k.A, k.B]) {
                    const o = T.overall.get(s) || { score: 0, n: 0, obs: [] };
                    const val = winner === s ? 1 : winner === null ? 0.5 : 0;
                    o.n++; o.score += val; o.obs.push({ cluster: k.id, value: val });
                    T.overall.set(s, o);
                }
            }
            for (const s of [k.A, k.B]) { const u = unsing.get(s) || { marked: 0, n: 0 }; u.n++; unsing.set(s, u); }
            for (const side of v.unsingable || []) if (k[side]) unsing.get(k[side]).marked++;
        }
        // Consistency: each repeat against its original (new keys: repeat_of = original pair id;
        // legacy keys: the earlier showing of the same prompt and system pair).
        let agree = 0;
        let compared = 0;
        for (const k of repeatsSeen) {
            let orig = k.repeat_of;
            if (!orig) orig = key.pairs.find((x) => !isRepeat(x) && x.id === k.id && [x.A, x.B].sort().join() === [k.A, k.B].sort().join())?.pair;
            const prev = winnersByPair.get(orig);
            const now = winnersByPair.get(k.pair);
            if (!prev || !now) continue;
            for (const d of dims) if (d in prev && d in now) { compared++; if (prev[d] === now[d]) agree++; }
        }
        out.consistency.push({ rater, compared, agree, rate: compared ? agree / compared : null });
    });

    const fmt = {};
    for (const d of dims) {
        const T = out.dimensions[d];
        fmt[d] = {
            head: [...T.head.values()].map((h) => {
                const n = h.aWins + h.bWins + h.ties;
                const p = (h.aWins + h.ties / 2) / n;
                const ci = clusterBootstrapCI(h.obs);
                return { a: label(h.a), b: label(h.b), aWins: h.aWins, ties: h.ties, bWins: h.bWins, n, p, wilson: wilson(p, n), cluster_ci: ci,
                    verdict: ci[0] > 0.5 ? `${label(h.a)} better` : ci[1] < 0.5 ? `${label(h.b)} better` : 'no clear difference' };
            }),
            overall: [...T.overall.entries()].map(([s, o]) => {
                const u = unsing.get(s);
                return { system: label(s), n: o.n, p: o.score / o.n, cluster_ci: clusterBootstrapCI(o.obs), hard_to_sing: u ? u.marked / u.n : null };
            }).sort((x, y) => y.p - x.p),
        };
    }
    return { round_id: key.round_id || null, raters: out.raters, votes: out.votes, repeat_votes: out.repeat_votes, skipped: out.skipped, dimensions: fmt, consistency: out.consistency, unblinded: Boolean(unblind && key.unblind) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const argv = process.argv.slice(2);
    const unblind = argv.includes('--unblind');
    const [keyPath, ...votePaths] = argv.filter((a) => a !== '--unblind');
    if (!keyPath || !votePaths.length) {
        console.error('usage: node bench/tally.js <blind-key.json> <votes.json> [...] [--unblind]');
        process.exit(1);
    }
    const key = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
    const r = tally(key, votePaths.map((p) => JSON.parse(fs.readFileSync(p, 'utf8'))), { unblind });
    const pct = (x) => `${(x * 100).toFixed(0)}%`;
    console.log(`round ${r.round_id || '<none>'}: ${r.votes} primary pair judgments (+${r.repeat_votes} consistency repeats, not in estimates) from ${r.raters} rater${r.raters === 1 ? '' : 's'}${r.skipped ? ` (${r.skipped} skipped: unknown pair or no answer)` : ''}`);
    console.log(r.unblinded ? 'UNBLINDED: system names shown.' : 'Blind: systems shown as codes. Pass --unblind after the analysis plan is fixed.');
    for (const c of r.consistency) console.log(`  consistency ${c.rater}: ${c.compared ? `${c.agree}/${c.compared} = ${pct(c.rate)}` : 'no flipped repeats answered'}`);
    for (const [d, T] of Object.entries(r.dimensions)) {
        console.log(`\n== ${d} ==`);
        for (const h of T.head) console.log(`  ${h.a} vs ${h.b}: ${h.aWins}-${h.ties}-${h.bWins}  ${pct(h.p)} prompt-cluster CI [${pct(h.cluster_ci[0])}, ${pct(h.cluster_ci[1])}] (naive Wilson [${pct(h.wilson[0])}, ${pct(h.wilson[1])}])  ${h.verdict}`);
        for (const o of T.overall) console.log(`  ${String(o.system).padEnd(24)} ${pct(o.p)} [${pct(o.cluster_ci[0])}, ${pct(o.cluster_ci[1])}] over ${o.n}${d === 'overall' && o.hard_to_sing !== null ? ` · hard to sing ${pct(o.hard_to_sing)}` : ''}`);
    }
}
