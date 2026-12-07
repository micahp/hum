#!/usr/bin/env node
// Command line for the computational linguistics lyric engine (zero LLM dependency).
//
//   node lyrics/cli.js analyze song.txt [--genre hip-hop] [--title "Title"] [--scheme ABAB] [--syllables 10] [--exact-syllables] [--json]
//   node lyrics/cli.js graph song.txt [--genre hip-hop] [--json]
//   node lyrics/cli.js skeleton song.txt [--genre hip-hop] [--json]
//   node lyrics/cli.js rhymes decision [--syllables 3] [--limit 30] [--rhyme-model learned|heuristic]
//   node lyrics/cli.js compose <line-random|deepbeat|subline> "growing up in Houston" [--genre hip-hop] [--scheme AABB] [--syllables 12]
//   node lyrics/cli.js transfer source_verse.txt [--prompt "coastal storm"] [--genre hip-hop] [--json]
//   node lyrics/cli.js eval-mcflow [data/mcflow/Humdrum] [--json]
//   node lyrics/cli.js fit-phonemes [data/mcflow/Humdrum] [lyrics/phoneme_model.json]
//   node lyrics/cli.js annotate corpus.jsonl annotations.jsonl
//   node lyrics/cli.js profile annotations.jsonl
//   node lyrics/cli.js export-sft annotations.jsonl sft.jsonl
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { analyze } from './analyze.js';
import { extractStructuralSkeleton } from './graph.js';
import { suggestRhymes, unitScore, syllableLogOdds } from './rhyme.js';
import { compose, transferStructure, SYSTEMS } from './compose.js';
import { detectGenre, PROFILES } from './profiles.js';
import { loadMCFlowCorpus } from './mcflow.js';
import {
    fitMCFlowPhonemeModel, splitArtists, projectCMUSyllables,
    buildEvaluationPairs, binaryClassificationMetrics,
} from './fit_phonemes.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const [cmd, ...rest] = process.argv.slice(2);
const { values: opt, positionals: pos } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
        genre: { type: 'string' },
        title: { type: 'string' },
        scheme: { type: 'string' },
        syllables: { type: 'string' },
        'exact-syllables': { type: 'boolean', default: false },
        'rhyme-model': { type: 'string', default: 'learned' },
        prompt: { type: 'string', default: '' },
        k: { type: 'string', default: '24' },
        json: { type: 'boolean', default: false },
        limit: { type: 'string' },
    },
});

const readInput = (p) => (!p || p === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(p, 'utf8'));
const readJSONL = (p) => fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const writeJSONL = (p, rows) => fs.writeFileSync(p, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));

function buildTargets() {
    const targets = {};
    if (opt.scheme) targets.scheme = opt.scheme;
    if (opt.syllables) {
        targets.syllables = opt.syllables.includes('-') ? opt.syllables.split('-').map(Number) : Number(opt.syllables);
    }
    if (opt['exact-syllables']) targets.exactSyllables = true;
    return Object.keys(targets).length ? targets : undefined;
}

const commands = {
    analyze() {
        const text = readInput(pos[0]);
        const a = analyze(text, {
            genre: opt.genre,
            title: opt.title,
            targets: buildTargets(),
            rhymeModel: opt['rhyme-model'],
        });
        if (opt.json) return console.log(JSON.stringify(a, null, 2));
        printAnalysis(a);
    },

    graph() {
        const text = readInput(pos[0]);
        const a = analyze(text, { genre: opt.genre, rhymeModel: opt['rhyme-model'] });
        if (opt.json) return console.log(JSON.stringify(a.graph, null, 2));
        const m = a.graph.metrics;
        console.log(`6-Scale Lyrical Graph (${a.genre})`);
        console.log(`  Nodes : ${a.graph.nodes.sections.length} sections · ${a.graph.nodes.lines.length} lines · ${m.phrase_count} sub-line phrases · ${m.word_count} words · ${m.syllable_count} syllables · ${m.phoneme_count} phonemes`);
        console.log(`  Edges : ${m.phonetic_rhyme_edges} phonetic rhymes (${m.caesura_rhyme_edges} at sub-line caesurae) · ${m.compound_rhyme_edges} compound (${m.mosaic_crossword_rhymes} cross-word mosaic) · ${m.metrical_parallel_edges} metrical parallels`);
    },

    skeleton() {
        const text = readInput(pos[0]);
        const a = analyze(text, { genre: opt.genre, rhymeModel: opt['rhyme-model'] });
        const sk = extractStructuralSkeleton(a.graph);
        console.log(JSON.stringify(sk, null, 2));
    },

    rhymes() {
        if (!pos[0]) throw new Error('usage: rhymes <word>');
        const out = suggestRhymes(pos[0], {
            limit: Number(opt.limit || 30),
            syllables: opt.syllables ? Number(opt.syllables) : undefined,
            model: opt['rhyme-model'],
        });
        if (opt.json) return console.log(JSON.stringify(out, null, 2));
        for (const kind of ['perfect', 'near', 'slant']) {
            const ws = out.filter((r) => r.kind === kind).map((r) => r.word);
            if (ws.length) console.log(`${kind.padEnd(8)} ${ws.join(', ')}`);
        }
        if (!out.length) console.log('(no rhymes found)');
    },

    compose() {
        const [system, prompt] = pos;
        const valid = SYSTEMS.filter((s) => s !== 'structural-transfer');
        if (!valid.includes(system) || !prompt) {
            throw new Error(`usage: compose <${valid.join('|')}> "<prompt>" [--genre g] [--scheme s] [--syllables n]`);
        }
        const r = compose(system, {
            prompt,
            genre: opt.genre,
            title: opt.title,
            targets: buildTargets(),
        }, { k: Number(opt.k) });
        if (opt.json) return console.log(JSON.stringify(r, null, 2));
        console.log(`# ${r.title}\n\n${r.lyrics}\n`);
        console.log(`system ${system} · conformance ${r.analysis.score.total}/100 · ${r.meta.candidates_evaluated} candidates evaluated · ${r.meta.ms}ms`);
    },

    transfer() {
        const source = readInput(pos[0]);
        const r = transferStructure(source, { prompt: opt.prompt, genre: opt.genre || 'hip-hop' });
        if (opt.json) return console.log(JSON.stringify(r, null, 2));
        console.log(`# Transferred Sub-Line Verse\n\n${r.lyrics}\n`);
        const f = r.fidelity;
        console.log(`Fidelity: slots ${f.slots} · within-1-syl ${pctf(f.within_1_syllable_rate)} (MAE ${f.mean_syllable_mae}) · stress sim ${pctf(f.stress_contour_similarity)} · rhyme topology F1 ${f.rhyme_topology_f1} · content-word overlap ${pctf(f.content_word_overlap)}`);
    },

    'eval-mcflow'() {
        const dir = pos[0] || path.resolve(here, '../data/mcflow/Humdrum');
        const { songs, manifest } = loadMCFlowCorpus(dir);
        const { testSongs, testArtists } = splitArtists(songs, { folds: 5, testFold: 0 });
        const report = {
            manifest,
            held_out_split: { test_artists: testArtists, test_songs: testSongs.length },
            evaluations: {},
        };
        for (const [space, getSyl] of [['cmudict', projectCMUSyllables], ['performed', (s) => s.syllables]]) {
            const pairs = buildEvaluationPairs(testSongs, getSyl);
            const imperfect = pairs.filter((p) => !(p.a.vowel === p.b.vowel && p.a.coda.join(',') === p.b.coda.join(',')));
            report.evaluations[space] = {};
            for (const [cohort, subset] of [['all_pairs', pairs], ['imperfect_slant_cohort', imperfect]]) {
                report.evaluations[space][cohort] = {
                    heuristic: binaryClassificationMetrics(subset.map((p) => ({ label: p.label, score: unitScore(p.a, p.b, { model: 'heuristic', space, useCoda: true }) }))),
                    learned_similarity: binaryClassificationMetrics(subset.map((p) => ({ label: p.label, score: unitScore(p.a, p.b, { model: 'learned', space, useCoda: true }) }))),
                    learned_log_odds: binaryClassificationMetrics(subset.map((p) => ({ label: p.label, score: syllableLogOdds(p.a, p.b, { space, useCoda: true }) }))),
                };
            }
        }
        if (opt.json) return console.log(JSON.stringify(report, null, 2));
        console.log(`MCFlow Reconciled: ${manifest.songs} songs · ${manifest.artists} artists · ${manifest.verses} verses · ${manifest.syllables} syllables · ${manifest.distinctWordRhymePairs} distinct-word rhyme pairs`);
        console.log(`Held-out test split: ${testSongs.length} songs across ${testArtists.length} unseen artists (${testArtists.join(', ')})\n`);
        for (const [space, cohorts] of Object.entries(report.evaluations)) {
            for (const [cohort, models] of Object.entries(cohorts)) {
                console.log(`[${space} :: ${cohort}] (P=${models.heuristic.positives}, N=${models.heuristic.negatives})`);
                for (const [mName, m] of Object.entries(models)) {
                    console.log(`  ${mName.padEnd(20)} ROC-AUC ${m.roc_auc.toFixed(4)} · PR-AUC ${m.pr_auc.toFixed(4)} · Best-F1 ${m.best_f1.toFixed(4)}`);
                }
            }
        }
    },

    'fit-phonemes'() {
        const dir = pos[0] || path.resolve(here, '../data/mcflow/Humdrum');
        const out = pos[1] || path.resolve(here, './phoneme_model.json');
        const model = fitMCFlowPhonemeModel(dir);
        fs.writeFileSync(out, `${JSON.stringify(model, null, 2)}\n`);
        console.error(`Fitted Hirjee-Brown log-odds model (${model.provenance.train_songs} train songs, ${model.provenance.test_songs} held-out songs) -> ${out}`);
    },

    annotate() {
        const [inp, out] = pos;
        if (!inp || !out) throw new Error('usage: annotate <in.jsonl> <out.jsonl>');
        const rows = readJSONL(inp);
        if (!rows.length) throw new Error(`annotate resolved 0 rows in ${inp}`);
        const results = rows.map((row, i) => {
            const genre = PROFILES[row.genre] ? row.genre : detectGenre(row.genre || '');
            const a = analyze(row.lyrics, { genre, title: row.title, rhymeModel: opt['rhyme-model'] });
            return { id: row.id ?? i, title: row.title ?? null, genre, lyrics: row.lyrics, analysis: a };
        });
        writeJSONL(out, results);
        console.error(`annotated ${results.length} songs -> ${out}`);
    },

    profile() {
        if (!pos[0]) throw new Error('usage: profile <annotations.jsonl>');
        const rows = readJSONL(pos[0]);
        if (!rows.length) throw new Error(`profile resolved 0 rows in ${pos[0]}`);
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
    },

    'export-sft'() {
        const [inp, out] = pos;
        if (!inp || !out) throw new Error('usage: export-sft <annotations.jsonl> <out.jsonl>');
        const rows = readJSONL(inp).map((r) => sftExample(r));
        if (!rows.length) throw new Error(`export-sft resolved 0 rows in ${inp}`);
        writeJSONL(out, rows);
        console.error(`${rows.length} SFT examples -> ${out}`);
    },
};

export function controlCodes(a, { title } = {}) {
    const codes = [`<genre=${a.genre}>`];
    if (title) codes.push(`<title=${title}>`);
    for (const s of a.composition.sections) {
        codes.push(`<section=${s.name}|lines=${s.lines}|scheme=${s.rhyme_scheme}|syl=${Math.round(s.syllables_mean)}>`);
    }
    const d = a.summary.rhyme_density;
    codes.push(`<density=${d < 0.25 ? 'low' : d < 0.5 ? 'medium' : 'high'}>`);
    codes.push(`<phrases_per_line=${a.summary.phrases_per_line}>`);
    return codes.join(' ');
}

const SFT_SYSTEM = 'You write original song lyrics that follow the requested multi-scale prosodic and rhyme form.';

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

function printAnalysis(a) {
    const s = a.summary;
    for (const sec of a.sections) {
        console.log(`\n[${sec.name}]  scheme ${sec.rhyme_scheme}`);
        for (const l of sec.lines) {
            let text = l.text;
            for (const t of [...l.tokens].reverse()) if (t.family) text = `${text.slice(0, t.end)}·${t.family}${text.slice(t.end)}`;
            const dev = l.devices.length ? `  {${l.devices.join(', ')}}` : '';
            console.log(`  ${l.end_rhyme} ${String(l.syllables).padStart(2)} [${l.phrases.length}p]  ${text}${dev}${l.cliches.length ? `  !cliché: ${l.cliches.join(', ')}` : ''}`);
        }
    }
    console.log(`\nRhyme families: ${Object.entries(a.rhyme_families).map(([k, f]) => `${k} ${f.words.join('/')}`).join(' · ') || 'none'}`);
    if (a.multisyllabic.length) console.log(`Multisyllabic: ${a.multisyllabic.slice(0, 6).map((m) => `"${m.a.text}" ~ "${m.b.text}"${m.cross_word ? ' [mosaic]' : ''}`).join(' · ')}`);
    console.log(`\n${a.genre} profile · ${s.lines} lines (${s.phrases} sub-line phrases) · ${s.syllables_per_line} syl/line · end rhyme ${pctf(s.end_rhyme_rate)} · Raplyzer density ${s.rhyme_density} · graded density ${s.graded_rhyme_density} · internal ${s.internal_rhymes_per_line}/line · multi ${s.multisyllabic_per_line}/line`);
    if (a.pattern) console.log(`Pattern accuracy ${pctf(a.pattern.total)} (scheme ${a.pattern.scheme == null ? '–' : pctf(a.pattern.scheme)}, syllables ±1 ${a.pattern.syllables == null ? '–' : pctf(a.pattern.syllables)}, exact ${a.pattern.syllables_exact == null ? '–' : pctf(a.pattern.syllables_exact)}${a.pattern.missing_sections.length ? `, missing: ${a.pattern.missing_sections.join(',')}` : ''})`);
    if (s.guessed_pronunciations.length) console.log(`Guessed pronunciations: ${s.guessed_pronunciations.join(', ')}`);
    console.log(`Structural conformance ${a.score.total}/100  ${Object.entries(a.score.subscores).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
}
const pctf = (x) => `${Math.round(x * 100)}%`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        if (!commands[cmd]) {
            console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 14).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
            process.exit(cmd ? 1 : 0);
        }
        await commands[cmd]();
    } catch (err) {
        console.error(err.message);
        process.exit(1);
    }
}
