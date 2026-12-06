#!/usr/bin/env node
// Benchmark: run lyric systems over the prompt set and measure them.
//
//   node bench/run.js --systems v0,v1,v2,v3 --limit 20 --concurrency 4
//   node bench/run.js --mock                      # offline dry run, no credentials
//   node bench/run.js --reference suno.jsonl      # add outputs from another product
//                                                 # ({ id, title, lyrics } per line)
//
// Writes <out>/results.jsonl (resumable: finished id/system pairs are skipped),
// then <out>/summary.json and <out>/summary.md. Build a blind human comparison
// from the results with `node bench/blind.js <out>`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createLLM, Meter, pool, DEFAULT_MODEL } from '../lyrics/llm.js';
import { mockClient } from '../lyrics/mock.js';
import { write, genreOf, SYSTEMS } from '../lyrics/systems.js';
import { analyze } from '../lyrics/analyze.js';
import { critique, critiqueScore } from '../lyrics/critic.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const { values: args } = parseArgs({
    options: {
        systems: { type: 'string', default: SYSTEMS.join(',') },
        prompts: { type: 'string', default: path.join(here, 'prompts.json') },
        limit: { type: 'string' },
        genre: { type: 'string' },
        concurrency: { type: 'string', default: '4' },
        out: { type: 'string' },
        reference: { type: 'string', multiple: true, default: [] },
        model: { type: 'string', default: DEFAULT_MODEL },
        k: { type: 'string' },
        rounds: { type: 'string' },
        'no-critic': { type: 'boolean', default: false },
        mock: { type: 'boolean', default: false },
        'summary-only': { type: 'boolean', default: false },
    },
});

const outDir = path.resolve(args.out || path.join(here, 'runs', args.mock ? 'mock' : new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')));
fs.mkdirSync(outDir, { recursive: true });
const resultsPath = path.join(outDir, 'results.jsonl');

let prompts = JSON.parse(fs.readFileSync(args.prompts, 'utf8'));
if (args.genre) prompts = prompts.filter((p) => p.genre === args.genre);
if (args.limit) prompts = stratified(prompts, Number(args.limit));

const llm = createLLM({ model: args.model, client: args.mock ? mockClient() : undefined });
const judge = createLLM({ model: args.model, client: args.mock ? mockClient({ seed: 99 }) : undefined });
const systems = args.systems.split(',').map((s) => s.trim()).filter(Boolean);

const done = new Set();
if (fs.existsSync(resultsPath)) {
    for (const line of fs.readFileSync(resultsPath, 'utf8').split('\n').filter(Boolean)) {
        const r = JSON.parse(line);
        if (!r.error) done.add(`${r.id}|${r.system}`);
    }
}

const jobs = [];
if (!args['summary-only']) {
    for (const p of prompts) for (const s of systems) if (!done.has(`${p.id}|${s}`)) jobs.push({ p, s });
    // References: outputs from other products for the same prompt ids.
    for (const ref of args.reference) {
        const name = path.basename(ref).replace(/\.jsonl?$/, '');
        const rows = fs.readFileSync(ref, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
        for (const row of rows) {
            const p = prompts.find((x) => x.id === row.id);
            if (p && !done.has(`${p.id}|ref:${name}`)) jobs.push({ p, s: `ref:${name}`, row });
        }
    }
}

console.log(`${jobs.length} runs (${prompts.length} prompts × ${systems.join(', ')}${args.reference.length ? ' + references' : ''}) → ${path.relative(process.cwd(), outDir)}`);
let finished = 0;
await pool(jobs, Number(args.concurrency), async ({ p, s, row }) => {
    const brief = { prompt: p.prompt, genre: p.genre, title: p.title, targets: p.targets };
    const rec = { id: p.id, genre: p.genre, system: s, targeted: Boolean(p.targets) };
    try {
        let result;
        if (row) {
            const analysis = analyze(row.lyrics, { genre: genreOf(brief), title: row.title, targets: p.targets });
            result = { title: row.title || '', lyrics: row.lyrics, analysis, meta: { usage: { cost_usd: row.cost_usd ?? null, calls: 0 }, ms: row.ms ?? null } };
        } else {
            const opts = {};
            if (args.k) opts.k = Number(args.k);
            if (args.rounds) opts.rounds = Number(args.rounds);
            result = await write(s, llm, brief, opts);
        }
        // Same judge for every system, scored separately from generation cost.
        // (V3 also optimizes against this critic, so its critic score is optimistic:
        // treat blind human preference as the headline.)
        let critic = null;
        if (!args['no-critic']) {
            try {
                const c = await critique(judge, result.analysis, { brief: p.prompt, genre: genreOf(brief), meter: new Meter() });
                critic = { score: critiqueScore(c), scores: c.scores, theme: c.theme, weakest_lines: c.weakest_lines };
            } catch (err) {
                critic = { error: err.message };
            }
        }
        const a = result.analysis;
        Object.assign(rec, {
            title: result.title, lyrics: result.lyrics,
            score: a.score.total, subscores: a.score.subscores,
            pattern: a.pattern ? { total: a.pattern.total, scheme: a.pattern.scheme, syllables: a.pattern.syllables } : null,
            stats: pick(a.summary, ['lines', 'syllables_per_line', 'end_rhyme_rate', 'rhyme_density', 'internal_rhymes_per_line', 'multisyllabic_per_line', 'cliche_count', 'lines_in_syllable_band']),
            critic,
            cost_usd: result.meta.usage?.cost_usd ?? null, calls: result.meta.usage?.calls ?? null, ms: result.meta.ms ?? null,
            meta: { candidates: result.meta.candidates, revisions: result.meta.revisions },
        });
    } catch (err) {
        rec.error = err.message;
    }
    fs.appendFileSync(resultsPath, `${JSON.stringify(rec)}\n`);
    finished++;
    console.log(`[${finished}/${jobs.length}] ${p.id} ${s}: ${rec.error ? `ERROR ${rec.error}` : `score ${rec.score}${rec.critic?.score != null ? ` critic ${rec.critic.score}` : ''}`}`);
});

const summary = summarize(fs.readFileSync(resultsPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
fs.writeFileSync(path.join(outDir, 'summary.md'), markdown(summary, { mock: args.mock, model: args.model }));
console.log(`\n${markdown(summary, { mock: args.mock, model: args.model })}`);

// ---------- helpers ----------

/** Take n prompts spread evenly across genres. */
function stratified(list, n) {
    const by = new Map();
    for (const p of list) (by.get(p.genre) || by.set(p.genre, []).get(p.genre)).push(p);
    const out = [];
    for (let i = 0; out.length < n && out.length < list.length; i++) {
        for (const g of by.values()) if (g[i] && out.length < n) out.push(g[i]);
    }
    return out;
}

function pick(o, keys) { return Object.fromEntries(keys.map((k) => [k, o[k]])); }

function mean(xs) { return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; }
function median(xs) { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }
function r1(x, d = 1) { return x == null ? null : Math.round(x * 10 ** d) / 10 ** d; }

function summarize(rows) {
    // Keep the last successful record per id/system.
    const latest = new Map();
    for (const r of rows) if (!r.error || !latest.has(`${r.id}|${r.system}`)) latest.set(`${r.id}|${r.system}`, r);
    const all = [...latest.values()];
    const systemsSeen = [...new Set(all.map((r) => r.system))];
    const out = { systems: {}, genres: {} };
    for (const s of systemsSeen) {
        const rs = all.filter((r) => r.system === s);
        const ok = rs.filter((r) => !r.error);
        const tgt = ok.filter((r) => r.pattern);
        out.systems[s] = {
            n: rs.length, failures: rs.length - ok.length,
            symbolic: r1(mean(ok.map((r) => r.score))),
            critic: r1(mean(ok.map((r) => r.critic?.score).filter((x) => x != null))),
            pattern_accuracy: r1(mean(tgt.map((r) => r.pattern.total)), 3),
            scheme_accuracy: r1(mean(tgt.map((r) => r.pattern.scheme).filter((x) => x != null)), 3),
            syllable_accuracy: r1(mean(tgt.map((r) => r.pattern.syllables).filter((x) => x != null)), 3),
            end_rhyme_rate: r1(mean(ok.map((r) => r.stats.end_rhyme_rate)), 3),
            rhyme_density: r1(mean(ok.map((r) => r.stats.rhyme_density)), 3),
            cliches_per_song: r1(mean(ok.map((r) => r.stats.cliche_count)), 2),
            singability: r1(mean(ok.map((r) => r.critic?.scores?.singability).filter((x) => x != null)), 2),
            originality: r1(mean(ok.map((r) => r.critic?.scores?.originality).filter((x) => x != null)), 2),
            coherence: r1(mean(ok.map((r) => r.critic?.scores?.coherence).filter((x) => x != null)), 2),
            genre_fit: r1(mean(ok.map((r) => r.critic?.scores?.genre_fit).filter((x) => x != null)), 2),
            cost_usd: r1(mean(ok.map((r) => r.cost_usd).filter((x) => x != null)), 4),
            calls: r1(mean(ok.map((r) => r.calls).filter((x) => x != null)), 1),
            latency_s_p50: r1((median(ok.map((r) => r.ms).filter((x) => x != null)) ?? 0) / 1000),
        };
    }
    for (const g of [...new Set(all.map((r) => r.genre))]) {
        out.genres[g] = Object.fromEntries(systemsSeen.map((s) => [s, r1(mean(all.filter((r) => r.genre === g && r.system === s && !r.error).map((r) => r.score)))]));
    }
    return out;
}

function markdown(sum, { mock, model }) {
    const S = Object.keys(sum.systems);
    const row = (label, key, fmt = (x) => x ?? '–') => `| ${label} | ${S.map((s) => fmt(sum.systems[s][key])).join(' | ')} |`;
    const lines = [
        `# Lyrics benchmark${mock ? ' (MOCK: offline stand-in model, numbers are meaningless)' : ''}`,
        '',
        `Model: ${model}. Symbolic = analyzer score vs genre profile (0–100). Critic = LLM editor score (0–100); V3 optimizes against the same critic, so treat its critic number as optimistic. Blind human preference (bench/blind.js) is the headline metric.`,
        '',
        `| | ${S.join(' | ')} |`,
        `|---|${S.map(() => '---').join('|')}|`,
        row('songs (failures)', 'n', (x) => x),
        row('symbolic score', 'symbolic'),
        row('critic score', 'critic'),
        row('pattern accuracy (targeted prompts)', 'pattern_accuracy'),
        row('  rhyme scheme', 'scheme_accuracy'),
        row('  syllables', 'syllable_accuracy'),
        row('end-rhyme rate', 'end_rhyme_rate'),
        row('rhyme density', 'rhyme_density'),
        row('clichés per song', 'cliches_per_song'),
        row('singability (1–10)', 'singability'),
        row('originality (1–10)', 'originality'),
        row('coherence (1–10)', 'coherence'),
        row('genre fit (1–10)', 'genre_fit'),
        row('cost per song (USD)', 'cost_usd', (x) => (x == null ? '–' : `$${x.toFixed(4)}`)),
        row('model calls', 'calls'),
        row('latency p50 (s)', 'latency_s_p50'),
        '',
        '## Symbolic score by genre',
        '',
        `| genre | ${S.join(' | ')} |`,
        `|---|${S.map(() => '---').join('|')}|`,
        ...Object.entries(sum.genres).map(([g, v]) => `| ${g} | ${S.map((s) => v[s] ?? '–').join(' | ')} |`),
    ];
    return lines.join('\n').replace(/\| songs \(failures\) \|.*\|/, `| songs (failures) | ${S.map((s) => `${sum.systems[s].n}${sum.systems[s].failures ? ` (${sum.systems[s].failures})` : ''}`).join(' | ')} |`);
}
