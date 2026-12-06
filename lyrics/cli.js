#!/usr/bin/env node
// Command line for the lyrics engine.
//
//   node lyrics/cli.js analyze song.txt [--genre country] [--title "Porch Light"] [--scheme ABAB] [--syllables 8] [--json]
//   node lyrics/cli.js rhymes decision [--syllables 3] [--limit 30]
//   node lyrics/cli.js write v3 "a song about selling the family farm" [--genre country] [--json] [--mock]
//   node lyrics/cli.js annotate corpus.jsonl annotations.jsonl [--deep] [--concurrency 4] [--mock]
//   node lyrics/cli.js profile annotations.jsonl            # p25–p75 bands per genre, for profiles.js
//   node lyrics/cli.js export-sft annotations.jsonl sft.jsonl
//   node lyrics/cli.js export-prefs bench/runs/<run>/results.jsonl prefs.jsonl [--key blind-key.json --votes v1.json,v2.json]
//
// Corpus lines are JSON: { "id"?, "title"?, "genre"?, "lyrics" }. Only annotate
// lyrics you have the rights to train on.
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { analyze } from './analyze.js';
import { suggestRhymes } from './rhyme.js';
import { createLLM, pool } from './llm.js';
import { mockClient } from './mock.js';
import { critique, mergeCritique } from './critic.js';
import { write, SYSTEMS } from './systems.js';
import { detectGenre, PROFILES } from './profiles.js';

const [cmd, ...rest] = process.argv.slice(2);
const { values: opt, positionals: pos } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
        genre: { type: 'string' }, title: { type: 'string' }, scheme: { type: 'string' }, syllables: { type: 'string' },
        json: { type: 'boolean', default: false }, limit: { type: 'string' }, deep: { type: 'boolean', default: false },
        mock: { type: 'boolean', default: false }, concurrency: { type: 'string', default: '4' },
        key: { type: 'string' }, votes: { type: 'string' }, 'min-margin': { type: 'string', default: '5' },
    },
});

const readJSONL = (p) => fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const writeJSONL = (p, rows) => fs.writeFileSync(p, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
const llm = () => createLLM({ client: opt.mock ? mockClient() : undefined });

const commands = {
    analyze() {
        const text = !pos[0] || pos[0] === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(pos[0], 'utf8');
        const targets = {};
        if (opt.scheme) targets.scheme = opt.scheme;
        if (opt.syllables) targets.syllables = opt.syllables.includes('-') ? opt.syllables.split('-').map(Number) : Number(opt.syllables);
        const a = analyze(text, { genre: opt.genre, title: opt.title, targets: Object.keys(targets).length ? targets : undefined });
        if (opt.json) return console.log(JSON.stringify(a, null, 2));
        printAnalysis(a);
    },

    rhymes() {
        if (!pos[0]) throw new Error('usage: rhymes <word>');
        const out = suggestRhymes(pos[0], { limit: Number(opt.limit || 30), syllables: opt.syllables ? Number(opt.syllables) : undefined });
        if (opt.json) return console.log(JSON.stringify(out, null, 2));
        for (const kind of ['perfect', 'near', 'slant']) {
            const ws = out.filter((r) => r.kind === kind).map((r) => r.word);
            if (ws.length) console.log(`${kind.padEnd(8)} ${ws.join(', ')}`);
        }
        if (!out.length) console.log('(no rhymes found)');
    },

    async write() {
        const [system, prompt] = pos;
        if (!SYSTEMS.includes(system) || !prompt) throw new Error(`usage: write <${SYSTEMS.join('|')}> "<prompt>" [--genre g]`);
        const targets = {};
        if (opt.scheme) targets.scheme = opt.scheme;
        if (opt.syllables) targets.syllables = Number(opt.syllables);
        const r = await write(system, llm(), { prompt, genre: opt.genre, title: opt.title, targets: Object.keys(targets).length ? targets : undefined }, { log: (m) => console.error(`  · ${m}`) });
        if (opt.json) return console.log(JSON.stringify(r, null, 2));
        console.log(`# ${r.title}\n\n${r.lyrics}\n`);
        const u = r.meta.usage;
        console.log(`score ${r.analysis.score.total}${r.analysis.critic_score != null ? ` · critic ${r.analysis.critic_score}` : ''} · ${u.calls} calls · $${u.cost_usd.toFixed(4)} · ${(r.meta.ms / 1000).toFixed(1)}s`);
    },

    async annotate() {
        const [inp, out] = pos;
        if (!inp || !out) throw new Error('usage: annotate <in.jsonl> <out.jsonl> [--deep]');
        const rows = readJSONL(inp);
        const model = opt.deep ? llm() : null;
        let n = 0;
        const results = await pool(rows, Number(opt.concurrency), async (row, i) => {
            const genre = PROFILES[row.genre] ? row.genre : detectGenre(row.genre || '');
            const a = analyze(row.lyrics, { genre, title: row.title });
            if (model) {
                try { mergeCritique(a, await critique(model, a, { genre })); } catch (err) { a.semantics = { error: err.message }; }
            }
            if (++n % 50 === 0) console.error(`${n}/${rows.length}`);
            return { id: row.id ?? i, title: row.title ?? null, genre, lyrics: row.lyrics, analysis: a };
        });
        writeJSONL(out, results);
        console.error(`annotated ${results.length} songs → ${out}`);
    },

    profile() {
        if (!pos[0]) throw new Error('usage: profile <annotations.jsonl>');
        const rows = readJSONL(pos[0]);
        const by = new Map();
        for (const r of rows) (by.get(r.genre) || by.set(r.genre, []).get(r.genre)).push(r.analysis.summary);
        const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
        const band = (xs, d = 2) => [q(xs, 0.25), q(xs, 0.75)].map((x) => Math.round(x * 10 ** d) / 10 ** d);
        const out = {};
        for (const [g, ss] of by) {
            out[g] = {
                songs: ss.length,
                syllables: band(ss.map((s) => s.syllables_per_line), 0),
                density: band(ss.map((s) => s.rhyme_density)),
                internal: band(ss.map((s) => s.internal_rhymes_per_line)),
                multi: band(ss.map((s) => s.multisyllabic_per_line)),
                endRhyme: Math.round(q(ss.map((s) => s.end_rhyme_rate), 0.25) * 100) / 100,
                lines: band(ss.map((s) => s.lines), 0),
            };
        }
        console.log(JSON.stringify(out, null, 2));
        console.error('Paste the bands into lyrics/profiles.js (endRhyme is the 25th percentile, used as a floor).');
    },

    'export-sft'() {
        const [inp, out] = pos;
        if (!inp || !out) throw new Error('usage: export-sft <annotations.jsonl> <out.jsonl>');
        const rows = readJSONL(inp).map((r) => sftExample(r));
        writeJSONL(out, rows);
        console.error(`${rows.length} SFT examples → ${out}`);
    },

    'export-prefs'() {
        const [inp, out] = pos;
        if (!inp || !out) throw new Error('usage: export-prefs <results.jsonl> <out.jsonl> [--key k.json --votes a.json,b.json]');
        const rows = readJSONL(inp).filter((r) => !r.error);
        const prompts = new Map(JSON.parse(fs.readFileSync(new URL('../bench/prompts.json', import.meta.url), 'utf8')).map((p) => [p.id, p]));
        const pairs = opt.key && opt.votes ? humanPairs(rows, prompts) : scorePairs(rows, prompts, Number(opt['min-margin']));
        writeJSONL(out, pairs);
        console.error(`${pairs.length} preference pairs (${opt.key ? 'human votes' : 'combined score'}) → ${out}`);
    },
};

// ---------- training data ----------

/**
 * Control codes (after PoeLM) describe the form so the model learns to follow
 * it: genre, title, theme and, per section, line count, rhyme scheme and
 * syllables. At inference the planner (or the user) supplies the same codes.
 */
export function controlCodes(a, { title } = {}) {
    const codes = [`<genre=${a.genre}>`];
    if (title) codes.push(`<title=${title}>`);
    if (a.semantics?.theme) codes.push(`<theme=${a.semantics.theme}>`);
    if (a.semantics?.perspective) codes.push(`<pov=${a.semantics.perspective}>`);
    for (const s of a.composition.sections) codes.push(`<section=${s.name}|lines=${s.lines}|scheme=${s.rhyme_scheme}|syl=${Math.round(s.syllables_mean)}>`);
    const d = a.summary.rhyme_density;
    codes.push(`<density=${d < 0.8 ? 'low' : d < 1.1 ? 'medium' : 'high'}>`);
    return codes.join(' ');
}

const SFT_SYSTEM = 'You write original song lyrics that follow the requested form exactly.';

function sftExample(r) {
    return {
        id: r.id,
        messages: [
            { role: 'system', content: SFT_SYSTEM },
            { role: 'user', content: `${controlCodes(r.analysis, { title: r.title })}\nWrite the song.` },
            { role: 'assistant', content: r.lyrics.trim() },
        ],
    };
}

function briefText(p) {
    return [p.prompt, `Genre: ${p.genre}`, p.targets && `Form: ${JSON.stringify(p.targets)}`].filter(Boolean).join('\n');
}

/** Pairs from the analyzer + critic: best vs worst system per prompt, if the gap is real. */
function scorePairs(rows, prompts, minMargin) {
    const by = new Map();
    for (const r of rows) (by.get(r.id) || by.set(r.id, []).get(r.id)).push(r);
    const out = [];
    for (const [id, rs] of by) {
        const s = (r) => (r.critic?.score != null ? 0.5 * r.score + 0.5 * r.critic.score : r.score);
        rs.sort((a, b) => s(b) - s(a));
        if (rs.length < 2) continue;
        const [best, worst] = [rs[0], rs.at(-1)];
        const margin = s(best) - s(worst);
        if (margin < minMargin) continue;
        out.push({ id, prompt: briefText(prompts.get(id) || { prompt: id, genre: best.genre }), chosen: best.lyrics, rejected: worst.lyrics, margin: Math.round(margin * 10) / 10, source: 'score', chosen_system: best.system, rejected_system: worst.system });
    }
    return out;
}

/** Pairs from blind human votes (majority per pair; ties dropped). */
function humanPairs(rows, prompts) {
    const key = new Map(JSON.parse(fs.readFileSync(opt.key, 'utf8')).pairs.map((p) => [p.pair, p]));
    const tally = new Map();
    for (const vp of opt.votes.split(',')) {
        for (const v of JSON.parse(fs.readFileSync(vp, 'utf8')).votes) {
            if (!key.has(v.pair) || v.choice === 'tie') continue;
            const t = tally.get(v.pair) || { A: 0, B: 0 };
            t[v.choice]++;
            tally.set(v.pair, t);
        }
    }
    const find = (id, system) => rows.find((r) => r.id === id && r.system === system);
    const out = [];
    for (const [pair, t] of tally) {
        if (t.A === t.B) continue;
        const k = key.get(pair);
        const [win, lose] = t.A > t.B ? [k.A, k.B] : [k.B, k.A];
        const w = find(k.id, win);
        const l = find(k.id, lose);
        if (!w || !l) continue;
        out.push({ id: k.id, prompt: briefText(prompts.get(k.id) || { prompt: k.id, genre: k.genre }), chosen: w.lyrics, rejected: l.lyrics, votes: t, source: 'human', chosen_system: win, rejected_system: lose });
    }
    return out;
}

// ---------- pretty print ----------

function printAnalysis(a) {
    const s = a.summary;
    for (const sec of a.sections) {
        console.log(`\n[${sec.name}]  scheme ${sec.rhyme_scheme}`);
        for (const l of sec.lines) {
            let text = l.text;
            // Mark rhyme-family words like word⁽ᴬ⁾ (right to left so offsets stay valid).
            for (const t of [...l.tokens].reverse()) if (t.family) text = `${text.slice(0, t.end)}·${t.family}${text.slice(t.end)}`;
            const dev = l.devices.length ? `  {${l.devices.join(', ')}}` : '';
            console.log(`  ${l.end_rhyme} ${String(l.syllables).padStart(2)}  ${text}${dev}${l.cliches.length ? `  !cliché: ${l.cliches.join(', ')}` : ''}`);
        }
    }
    console.log(`\nRhyme families: ${Object.entries(a.rhyme_families).map(([k, f]) => `${k} ${f.words.join('/')}`).join(' · ') || 'none'}`);
    if (a.multisyllabic.length) console.log(`Multisyllabic: ${a.multisyllabic.slice(0, 6).map((m) => `"${m.a.text}" ~ "${m.b.text}"`).join(' · ')}`);
    console.log(`\n${a.genre} profile · ${s.lines} lines · ${s.syllables_per_line} syl/line · end rhyme ${pctf(s.end_rhyme_rate)} · density ${s.rhyme_density} · internal ${s.internal_rhymes_per_line}/line · multi ${s.multisyllabic_per_line}/line · clichés ${s.cliche_count}`);
    if (a.pattern) console.log(`Pattern accuracy ${pctf(a.pattern.total)} (scheme ${a.pattern.scheme == null ? '–' : pctf(a.pattern.scheme)}, syllables ${a.pattern.syllables == null ? '–' : pctf(a.pattern.syllables)})`);
    if (s.guessed_pronunciations.length) console.log(`Guessed pronunciations: ${s.guessed_pronunciations.join(', ')}`);
    console.log(`Score ${a.score.total}/100  ${Object.entries(a.score.subscores).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
}
const pctf = (x) => `${Math.round(x * 100)}%`;

try {
    if (!commands[cmd]) {
        console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 13).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
        process.exit(cmd ? 1 : 0);
    }
    await commands[cmd]();
} catch (err) {
    console.error(err.message);
    process.exit(1);
}
