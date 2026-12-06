#!/usr/bin/env node
// Score blind pairwise votes.
//
//   node bench/tally.js bench/runs/<run>/blind-key.json votes-*.json
//
// Prints, for each pair of systems, wins/ties/losses and the win rate (ties
// count half) with a 95% Wilson interval, then each system's overall win rate
// and how often raters marked it hard to sing.
import fs from 'node:fs';

const [keyPath, ...votePaths] = process.argv.slice(2);
if (!keyPath || !votePaths.length) {
    console.error('usage: node bench/tally.js <blind-key.json> <votes.json> [...]');
    process.exit(1);
}

export function wilson(p, n, z = 1.96) {
    if (!n) return [0, 1];
    const d = 1 + (z * z) / n;
    const c = (p + (z * z) / (2 * n)) / d;
    const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
    return [Math.max(0, c - h), Math.min(1, c + h)];
}

const key = new Map(JSON.parse(fs.readFileSync(keyPath, 'utf8')).pairs.map((p) => [p.pair, p]));
const head = new Map(); // "a|b" with a < b → { a, b, aWins, bWins, ties }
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
        const h = head.get(`${a}|${b}`) || { a, b, aWins: 0, bWins: 0, ties: 0 };
        const winner = v.choice === 'tie' ? null : k[v.choice];
        if (!winner) h.ties++;
        else if (winner === a) h.aWins++;
        else h.bWins++;
        head.set(`${a}|${b}`, h);
        for (const s of [k.A, k.B]) {
            const o = overall.get(s) || { score: 0, n: 0 };
            o.n++;
            o.score += winner === s ? 1 : winner === null ? 0.5 : 0;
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
console.log('Head to head (win rate of the first system, ties = ½):');
for (const h of head.values()) {
    const n = h.aWins + h.bWins + h.ties;
    const p = (h.aWins + h.ties / 2) / n;
    const [lo, hi] = wilson(p, n);
    const verdict = lo > 0.5 ? `${h.a} better` : hi < 0.5 ? `${h.b} better` : 'no clear difference';
    console.log(`  ${h.a} vs ${h.b}: ${h.aWins}–${h.ties}–${h.bWins}  ${pct(p)} [${pct(lo)}, ${pct(hi)}]  ${verdict}`);
}
console.log('\nOverall win rate against all opponents:');
for (const [s, o] of [...overall.entries()].sort((x, y) => y[1].score / y[1].n - x[1].score / x[1].n)) {
    const p = o.score / o.n;
    const [lo, hi] = wilson(p, o.n);
    const u = unsing.get(s);
    console.log(`  ${s.padEnd(12)} ${pct(p)} [${pct(lo)}, ${pct(hi)}] over ${o.n} comparisons · hard to sing ${pct(u.marked / u.n)}`);
}
