#!/usr/bin/env node
// Score blind pairwise human evaluation votes with BOTH Wilson intervals and
// cluster-robust bootstrap confidence intervals (clustering by prompt ID and rater)
// so repeated judgments from the same rater or prompt do not understate variance.
//
//   node bench/tally.js bench/runs/<run>/blind-key.json votes-*.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32 } from '../lyrics/compose.js';

export function wilson(p, n, z = 1.96) {
    if (!n) return [0, 1];
    const d = 1 + (z * z) / n;
    const c = (p + (z * z) / (2 * n)) / d;
    const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
    return [Math.max(0, c - h), Math.min(1, c + h)];
}

/** Cluster-bootstrap 95% CI resampling prompt clusters (accounts for within-prompt & multi-rater correlation). */
export function clusterBootstrapCI(observations, { iters = 1000, seed = 42 } = {}) {
    if (!observations.length) return [0, 1];
    const byCluster = new Map();
    for (const obs of observations) {
        const cid = obs.cluster;
        if (!byCluster.has(cid)) byCluster.set(cid, []);
        byCluster.get(cid).push(obs.value);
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [keyPath, ...votePaths] = process.argv.slice(2);
    if (!keyPath || !votePaths.length) {
        console.error('usage: node bench/tally.js <blind-key.json> <votes.json> [...]');
        process.exit(1);
    }

    const key = new Map(JSON.parse(fs.readFileSync(keyPath, 'utf8')).pairs.map((p) => [p.pair, p]));
    const head = new Map();
    const overall = new Map();
    const unsing = new Map();
    let raters = 0;
    let total = 0;

    for (const vp of votePaths) {
        const { votes } = JSON.parse(fs.readFileSync(vp, 'utf8'));
        raters++;
        for (const v of votes) {
            const k = key.get(v.pair);
            if (!k || !v.choice) continue;
            total++;
            const [a, b] = [k.A, k.B].sort();
            const h = head.get(`${a}|${b}`) || { a, b, aWins: 0, bWins: 0, ties: 0, obs: [] };
            const winner = v.choice === 'tie' ? null : k[v.choice];
            const valA = !winner ? 0.5 : winner === a ? 1 : 0;
            if (!winner) h.ties++;
            else if (winner === a) h.aWins++;
            else h.bWins++;
            h.obs.push({ cluster: k.id || v.pair, rater: raters, value: valA });
            head.set(`${a}|${b}`, h);

            for (const s of [k.A, k.B]) {
                const o = overall.get(s) || { score: 0, n: 0, obs: [] };
                const val = winner === s ? 1 : winner === null ? 0.5 : 0;
                o.n++;
                o.score += val;
                o.obs.push({ cluster: k.id || v.pair, rater: raters, value: val });
                overall.set(s, o);
                const u = unsing.get(s) || { marked: 0, n: 0 };
                u.n++;
                unsing.set(s, u);
            }
            for (const side of v.unsingable || []) {
                const s = k[side];
                if (s) unsing.get(s).marked++;
            }
        }
    }

    const pct = (x) => `${(x * 100).toFixed(0)}%`;
    console.log(`${total} votes from ${raters} rater${raters === 1 ? '' : 's'}\n`);
    console.log('Head to head (win rate of first system, ties = 1/2; cluster-robust 95% CI):');
    for (const h of head.values()) {
        const n = h.aWins + h.bWins + h.ties;
        const p = (h.aWins + h.ties / 2) / n;
        const [lo, hi] = clusterBootstrapCI(h.obs);
        const verdict = lo > 0.5 ? `${h.a} better` : hi < 0.5 ? `${h.b} better` : 'no clear difference';
        console.log(`  ${h.a} vs ${h.b}: ${h.aWins}-${h.ties}-${h.bWins}  ${pct(p)} [${pct(lo)}, ${pct(hi)}]  ${verdict}`);
    }
    console.log('\nOverall win rate against all opponents:');
    for (const [s, o] of [...overall.entries()].sort((x, y) => y[1].score / y[1].n - x[1].score / x[1].n)) {
        const p = o.score / o.n;
        const [lo, hi] = clusterBootstrapCI(o.obs);
        const u = unsing.get(s);
        console.log(`  ${s.padEnd(16)} ${pct(p)} [${pct(lo)}, ${pct(hi)}] over ${o.n} comparisons · hard to sing ${pct(u.marked / u.n)}`);
    }
}
