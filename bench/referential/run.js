#!/usr/bin/env node
// Independent benchmark of lyrics/referential.js. Nothing here composes lyrics.
//
//   node bench/referential/run.js [--data data/referential] [--runs bench/runs] [--out bench/referential/results.json]
//
// Parts:
//   A. Hand gold (bench/referential/gold.json, 50 briefs, ONE author: a claim, not ground truth):
//      precision / recall / F1 with TP/FP/FN counts per component, dev (30 form briefs) and test (20 meaning briefs),
//      for each lexicon (hand lists; external WordNet-supersense + abstractness files when present).
//      Reference row: the composer's current extractKeywords (lyrics/compose.js, imported, not edited).
//   B. External metaphor gold written by others (only when the files are under --data; see fetch-data.sh):
//      Tsvetkov et al. 2014 AN and SVO test sets, Mohammad et al. 2016 (MOH), LCC Metaphor Datasets (en_small).
//   C. R0 measurement: referential coverage of the frozen systems' existing outputs (bench/runs/E*/results.jsonl),
//      plus the corpus ceiling (share of gold themes that occur anywhere in the corpus lines).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
    analyzeReferential, HAND_LEXICON, buildExternalLexicon, parseSupersenses, parseAbstractness,
    selectionalViolation, pairViolation, detectFigurative, referentialCoverage, textLemmas, lemmatize, SOURCE_CONCEPT,
} from '../../lyrics/referential.js';
import { extractKeywords } from '../../lyrics/compose.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const { values: args } = parseArgs({
    options: {
        data: { type: 'string', default: path.join(root, 'data/referential') },
        runs: { type: 'string', default: path.join(root, 'bench/runs') },
        mcflow: { type: 'string', default: path.join(root, 'data/mcflow/Humdrum') },
        out: { type: 'string', default: path.join(here, 'results.json') },
        split: { type: 'string', default: 'all' }, // dev | test | all
    },
});

const r3 = (x) => (x == null || Number.isNaN(x) ? null : Math.round(x * 1000) / 1000);
const prf = ({ tp, fp, fn }) => {
    const p = tp + fp ? tp / (tp + fp) : null;
    const r = tp + fn ? tp / (tp + fn) : null;
    const f = p != null && r != null && p + r > 0 ? (2 * p * r) / (p + r) : (p === 0 || r === 0 ? 0 : null);
    return { p: r3(p), r: r3(r), f1: r3(f), tp, fp, fn };
};
const addCounts = (acc, gold, pred) => {
    const g = new Set(gold);
    const s = new Set(pred);
    for (const x of s) (g.has(x) ? acc.tp++ : acc.fp++);
    for (const x of g) if (!s.has(x)) acc.fn++;
};
const zero = () => ({ tp: 0, fp: 0, fn: 0 });
const results = { created_at: new Date().toISOString(), note: 'gold.json is hand-made by one annotator; external sets are by their publishers.' };

// ---------------------------------------------------------------------------------------------
// Lexicons
// ---------------------------------------------------------------------------------------------
const lexicons = [HAND_LEXICON];
const ssDir = path.join(args.data, 'tsvetkov2014/supersenses');
const absFile = path.join(args.data, 'tsvetkov2014/abstractness.predictions');
if (fs.existsSync(ssDir) && fs.existsSync(absFile)) {
    const rd = (f) => fs.readFileSync(path.join(ssDir, f), 'utf8');
    lexicons.push(buildExternalLexicon({
        nouns: parseSupersenses(rd('wn_noun.supersenses')),
        verbs: parseSupersenses(rd('wn_verb.supersenses')),
        adjs: parseSupersenses(rd('wn_adj.supersenses')),
        abstractness: parseAbstractness(fs.readFileSync(absFile, 'utf8')),
    }));
} else {
    console.log(`(external lexicon files not found under ${args.data}; run bench/referential/fetch-data.sh. Hand lexicon only.)`);
}

// ---------------------------------------------------------------------------------------------
// A. Hand gold
// ---------------------------------------------------------------------------------------------
const gold = JSON.parse(fs.readFileSync(path.join(here, 'gold.json'), 'utf8'));
const briefs = new Map([
    ...JSON.parse(fs.readFileSync(path.join(root, 'bench/prompts.json'), 'utf8')),
    ...JSON.parse(fs.readFileSync(path.join(root, 'bench/prompts-semantic.json'), 'utf8')),
].map((p) => [p.id, p.prompt]));
for (const it of gold.items) if (!briefs.has(it.id)) throw new Error(`gold item ${it.id} has no brief in bench/prompts*.json`);

const COMPONENTS = ['themes', 'named', 'named_typed', 'referents', 'referents_typed', 'attributes', 'relations', 'relations_loose', 'figurative', 'figurative_kind'];
function goldKeys(it) {
    return {
        themes: it.themes,
        named: it.named_entities.map(([t]) => t.toLowerCase()),
        named_typed: it.named_entities.map(([t, ty]) => `${t.toLowerCase()}|${ty}`),
        referents: it.referents.map(([h]) => h),
        referents_typed: it.referents.map(([h, ty]) => `${h}|${ty}`),
        attributes: it.attributes.map(([e, a]) => `${e}|${a}`),
        relations: it.relations.map(([h, p, a]) => `${h}|${p}|${a}`),
        relations_loose: it.relations.map(([, p, a]) => `${p}|${a}`),
        figurative: it.figurative.map(([a]) => a),
        figurative_kind: it.figurative.map(([a, k]) => `${a}|${k}`),
    };
}
function predKeys(r) {
    return {
        themes: r.themes.map((t) => t.lemma),
        named: r.named.map((n) => n.text.toLowerCase()),
        named_typed: r.named.map((n) => `${n.text.toLowerCase()}|${n.type}`),
        referents: r.referents.map((x) => x.head),
        referents_typed: r.referents.map((x) => `${x.head}|${x.type}`),
        attributes: r.attributes.map((a) => `${a.entity}|${a.attribute}`),
        relations: r.relations.map((x) => `${x.head}|${x.pred}|${x.arg}`),
        relations_loose: r.relations.map((x) => `${x.pred}|${x.arg}`),
        figurative: r.figurative.map((f) => f.anchor),
        figurative_kind: r.figurative.map((f) => `${f.anchor}|${f.kind}`),
    };
}

const splits = ['dev', 'test', 'all'];
results.gold = { items: gold.items.length, counts: {} };
for (const s of ['dev', 'test']) {
    const its = gold.items.filter((i) => i.split === s);
    results.gold.counts[s] = Object.fromEntries(COMPONENTS.map((c) => [c, its.reduce((n, i) => n + goldKeys(i)[c].length, 0)]));
}
results.hand_gold = {};
const errors = {};
for (const lex of lexicons) {
    const acc = Object.fromEntries(splits.map((s) => [s, Object.fromEntries(COMPONENTS.map((c) => [c, zero()]))]));
    errors[lex.name] = [];
    for (const it of gold.items) {
        const r = analyzeReferential(briefs.get(it.id), { lexicon: lex });
        const g = goldKeys(it);
        const p = predKeys(r);
        for (const c of COMPONENTS) for (const s of [it.split, 'all']) addCounts(acc[s][c], g[c], p[c]);
        const miss = {};
        for (const c of ['themes', 'referents', 'attributes', 'relations', 'figurative']) {
            const fn = g[c].filter((x) => !p[c].includes(x));
            const fp = p[c].filter((x) => !g[c].includes(x));
            if (fn.length || fp.length) miss[c] = { fn, fp };
        }
        errors[lex.name].push({ id: it.id, split: it.split, ...miss });
    }
    results.hand_gold[lex.name] = Object.fromEntries(splits.map((s) => [s, Object.fromEntries(COMPONENTS.map((c) => [c, prf(acc[s][c])]))]));
}
// Reference: the composer's current keyword extractor, surface forms and after lemmatizing.
{
    const acc = Object.fromEntries(splits.map((s) => [s, { surface: zero(), lemmatized: zero() }]));
    for (const it of gold.items) {
        const kw = [...extractKeywords(briefs.get(it.id))];
        for (const s of [it.split, 'all']) {
            addCounts(acc[s].surface, it.themes, kw);
            addCounts(acc[s].lemmatized, it.themes, kw.map((w) => lemmatize(w)));
        }
    }
    results.hand_gold.compose_extractKeywords = Object.fromEntries(splits.map((s) => [s, { themes: prf(acc[s].surface), themes_lemmatized: prf(acc[s].lemmatized) }]));
}

// ---------------------------------------------------------------------------------------------
// B. External metaphor gold
// ---------------------------------------------------------------------------------------------
results.external = {};
const binary = (rows, predict) => {
    const c = zero();
    let tn = 0;
    for (const { y, x } of rows) {
        const yhat = Boolean(predict(x));
        if (yhat && y) c.tp++; else if (yhat && !y) c.fp++; else if (!yhat && y) c.fn++; else tn++;
    }
    const pos = rows.filter((r) => r.y).length;
    return { ...prf(c), tn, n: rows.length, positives: pos, always_metaphor_f1: r3((2 * pos / rows.length) / (1 + pos / rows.length)), accuracy: r3((c.tp + tn) / rows.length) };
};
const tsv = path.join(args.data, 'tsvetkov2014');
if (fs.existsSync(path.join(tsv, 'an_mets.txt'))) {
    const read = (f) => fs.readFileSync(path.join(tsv, f), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
    const an = [...read('an_mets.txt').map((l) => ({ y: 1, x: l.split(/\s+/) })), ...read('an_nonmets.txt').map((l) => ({ y: 0, x: l.split(/\s+/) }))];
    const arg = (w) => (w === '*none' ? null : w === '*person' ? 'person' : w);
    const svo = [...read('svo_mets.txt').map((l) => ({ y: 1, x: l.split(/\s+/) })), ...read('svo_nonmets.txt').map((l) => ({ y: 0, x: l.split(/\s+/) }))];
    results.external.tsvetkov2014_an = Object.fromEntries(lexicons.map((lex) => [lex.name, binary(an, ([a, n]) => selectionalViolation({ adj: a, noun: n }, { lexicon: lex }))]));
    results.external.tsvetkov2014_svo = Object.fromEntries(lexicons.map((lex) => [lex.name, binary(svo, ([s, v, o]) => selectionalViolation({ verb: v, subj: arg(s), obj: arg(o) }, { lexicon: lex }))]));
}
const mohFile = path.join(args.data, 'moh2016/Metaphor-Emotion-Data-Files/Data-metaphoric-or-literal.txt');
if (fs.existsSync(mohFile)) {
    const rows = fs.readFileSync(mohFile, 'utf8').split('\n').slice(1).map((l) => l.split('\t')).filter((c) => c.length >= 4)
        .map(([term, , sentence, cls]) => ({ y: cls.trim() === 'metaphorical' ? 1 : 0, x: { term: term.trim(), sentence: sentence.replace(/<\/?b>/g, '') } }));
    // End to end: the detector runs on the whole sentence; a hit is any candidate anchored on the target verb.
    results.external.moh2016 = Object.fromEntries(lexicons.map((lex) => [lex.name, binary(rows, ({ term, sentence }) =>
        detectFigurative(sentence, { lexicon: lex }).some((f) => f.anchor === term))]));
}
const lccFile = path.join(args.data, 'lcc/small/en_small.xml');
if (fs.existsSync(lccFile)) {
    const xml = fs.readFileSync(lccFile, 'utf8');
    const rows = [];
    const srcCov = Object.fromEntries(lexicons.map((l) => [l.name, { covered: 0, correct: 0 }]));
    const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    for (const m of xml.matchAll(/<LmInstance [^>]*>([\s\S]*?)<\/LmInstance>/g)) {
        const body = m[1];
        const cur = body.match(/<Current>([\s\S]*?)<\/Current>/)?.[1] || '';
        const src = strip(cur.match(/<LmSource>([\s\S]*?)<\/LmSource>/)?.[1] || '').trim().toLowerCase();
        const tgt = strip(cur.match(/<LmTarget>([\s\S]*?)<\/LmTarget>/)?.[1] || '').trim().toLowerCase();
        const scores = [...body.matchAll(/<MetaphoricityAnnotation [^>]*score="([-\d.]+)"/g)].map((x) => Number(x[1]));
        if (!scores.length || scores.some((s) => s < 0) || !src || !tgt) continue;
        const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
        if (mean >= 0.5 && mean < 1.5) continue; // weak/unclear middle band dropped; stated in the spec
        const cms = [...body.matchAll(/<CMSourceAnnotation [^>]*sourceConcept="([A-Z_]+)" score="([\d.]+)"/g)].map((x) => [x[1], Number(x[2])]);
        const bestCM = cms.sort((a, b) => b[1] - a[1])[0];
        const srcWords = src.split(/\s+/);
        rows.push({ y: mean >= 1.5 ? 1 : 0, x: { src, srcHead: lemmatize(srcWords[0]), tgt: lemmatize(tgt.split(/\s+/).at(-1), 'NOUN'), sentence: strip(cur), cm: bestCM && bestCM[1] >= 2 ? bestCM[0] : null } });
    }
    results.external.lcc_en_small = {};
    for (const lex of lexicons) {
        results.external.lcc_en_small[lex.name] = {
            pair: binary(rows, ({ srcHead, tgt }) => pairViolation({ source: srcHead, target: tgt }, { lexicon: lex })),
            end_to_end: binary(rows, ({ sentence, srcHead }) => detectFigurative(sentence, { lexicon: lex }).some((f) => f.anchor === srcHead)),
        };
    }
    // Source-concept labels: only where the hand SOURCE_CONCEPT table covers the source lemma.
    for (const r of rows) {
        if (!r.y || !r.x.cm) continue;
        const guess = SOURCE_CONCEPT[r.x.srcHead];
        if (!guess) continue;
        for (const l of lexicons) { srcCov[l.name].covered++; if (guess === r.x.cm) srcCov[l.name].correct++; }
    }
    const metaWithCM = rows.filter((r) => r.y && r.x.cm).length;
    results.external.lcc_en_small.source_concept = { metaphors_with_cm_label: metaWithCM, covered_by_table: srcCov.hand.covered, correct: srcCov.hand.correct, accuracy_when_covered: r3(srcCov.hand.correct / srcCov.hand.covered), coverage: r3(srcCov.hand.covered / metaWithCM) };
}

// ---------------------------------------------------------------------------------------------
// C. R0: coverage of the frozen systems' existing outputs
// ---------------------------------------------------------------------------------------------
results.r0 = {};
const goldById = new Map(gold.items.map((i) => [i.id, i]));
if (fs.existsSync(args.runs)) {
    for (const dir of fs.readdirSync(args.runs).filter((d) => /^E\d/.test(d)).sort()) {
        const f = path.join(args.runs, dir, 'results.jsonl');
        if (!fs.existsSync(f)) continue;
        const rows = fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
        const by = {};
        for (const row of rows) {
            const it = goldById.get(row.id);
            if (!it) continue;
            const cov = referentialCoverage(row.lyrics, {
                themes: it.themes, named: it.named_entities.map(([t]) => t.toLowerCase()), referents: it.referents.map(([h]) => h),
            });
            const key = `${row.system}|${it.split}`;
            by[key] ||= { n: 0, themes: [], named: [], referents: [] };
            by[key].n++;
            for (const k of ['themes', 'named', 'referents']) if (cov[k] != null) by[key][k].push(cov[k]);
        }
        const mean = (xs) => (xs.length ? r3(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
        results.r0[dir] = Object.fromEntries(Object.entries(by).map(([k, v]) => [k, { runs: v.n, themes: mean(v.themes), named: mean(v.named), named_n: v.named.length, referents: mean(v.referents) }]));
    }
}
// Corpus ceiling: can the corpus mention it at all?
try {
    const { loadCorpus } = await import('../../lyrics/corpus.js');
    const corpus = loadCorpus('mcflow-train', { mcflowDir: args.mcflow });
    const vocab = textLemmas(corpus.rawLines.join('\n'));
    const low = corpus.rawLines.join('\n').toLowerCase();
    const ceil = {};
    for (const s of ['dev', 'test']) {
        const its = gold.items.filter((i) => i.split === s);
        const th = its.flatMap((i) => i.themes);
        const ne = its.flatMap((i) => i.named_entities.map(([t]) => t.toLowerCase()));
        const rf = its.flatMap((i) => i.referents.map(([h]) => h));
        ceil[s] = {
            themes: `${th.filter((x) => vocab.has(x)).length}/${th.length}`,
            named: `${ne.filter((x) => new RegExp(`\\b${x}\\b`).test(low)).length}/${ne.length}`,
            referents: `${rf.filter((x) => vocab.has(x)).length}/${rf.length}`,
            absent_themes: [...new Set(th.filter((x) => !vocab.has(x)))],
        };
    }
    results.corpus_ceiling = { corpus: 'mcflow-train', lines: corpus.rawLines.length, ...ceil };
    // Reachability under the frozen sampler: subline draws slotK = round(sqrt(64)) = 8 random phrases per slot.
    // f = share of pool phrases holding >= 1 gold theme lemma; P(hit) = 1 - (1 - f)^8 for one slot's sample.
    const { buildCompositionPool } = await import('../../lyrics/compose.js');
    const pool = buildCompositionPool(corpus.rawLines);
    const phraseLemmas = pool.phrases.map((p) => textLemmas(p.text));
    const reach = {};
    for (const s of ['dev', 'test']) {
        const fs_ = gold.items.filter((i) => i.split === s).map((i) => {
            const th = new Set(i.themes);
            return phraseLemmas.filter((ls) => [...th].some((x) => ls.has(x))).length / phraseLemmas.length;
        });
        const mean = fs_.reduce((a, b) => a + b, 0) / fs_.length;
        reach[s] = { mean_share_of_phrases_with_a_theme: r3(mean), mean_p_hit_in_8: r3(fs_.reduce((a, f) => a + (1 - (1 - f) ** 8), 0) / fs_.length) };
    }
    results.pool_reachability = { pool_phrases: pool.phrases.length, slotK: 8, ...reach };
} catch (e) {
    results.corpus_ceiling = { error: String(e.message || e) };
}

// ---------------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------------
fs.writeFileSync(args.out, `${JSON.stringify({ ...results, errors }, null, 1)}\n`);
const lines = [];
const row = (name, m) => `| ${name} | ${m.p ?? '-'} | ${m.r ?? '-'} | ${m.f1 ?? '-'} | ${m.tp} | ${m.fp} | ${m.fn} |`;
for (const s of args.split === 'all' ? splits : [args.split]) {
    lines.push('', `### Hand gold, split ${s} (one annotator; a claim)`, '', '| lexicon / component | P | R | F1 | TP | FP | FN |', '|---|---:|---:|---:|---:|---:|---:|');
    for (const lex of lexicons) for (const c of COMPONENTS) lines.push(row(`${lex.name} / ${c}`, results.hand_gold[lex.name][s][c]));
    lines.push(row('compose.extractKeywords / themes', results.hand_gold.compose_extractKeywords[s].themes));
    lines.push(row('compose.extractKeywords / themes (lemmatized)', results.hand_gold.compose_extractKeywords[s].themes_lemmatized));
}
for (const [set, byLex] of Object.entries(results.external)) {
    if (set === 'lcc_en_small') {
        lines.push('', `### ${set}`, '', '| lexicon / mode | P | R | F1 | TP | FP | FN | TN | n | always-metaphor F1 |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
        for (const lex of lexicons) for (const mode of ['pair', 'end_to_end']) { const m = byLex[lex.name][mode]; lines.push(`| ${lex.name} / ${mode} | ${m.p} | ${m.r} | ${m.f1} | ${m.tp} | ${m.fp} | ${m.fn} | ${m.tn} | ${m.n} | ${m.always_metaphor_f1} |`); }
        lines.push('', `source concept: ${JSON.stringify(byLex.source_concept)}`);
        continue;
    }
    lines.push('', `### ${set}`, '', '| lexicon | P | R | F1 | TP | FP | FN | TN | n | always-metaphor F1 |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
    for (const lex of lexicons) { const m = byLex[lex.name]; lines.push(`| ${lex.name} | ${m.p} | ${m.r} | ${m.f1} | ${m.tp} | ${m.fp} | ${m.fn} | ${m.tn} | ${m.n} | ${m.always_metaphor_f1} |`); }
}
lines.push('', '### R0 coverage of existing outputs (lexical, after lemmatizing; mean over prompt x seed)', '', '| run | system | split | runs | themes | named | referents |', '|---|---|---|---:|---:|---:|---:|');
for (const [run, by] of Object.entries(results.r0)) for (const [k, v] of Object.entries(by).sort()) { const [sys, sp] = k.split('|'); lines.push(`| ${run} | ${sys} | ${sp} | ${v.runs} | ${v.themes} | ${v.named ?? '-'} | ${v.referents} |`); }
lines.push("", `corpus ceiling: ${JSON.stringify(results.corpus_ceiling)}`, "", `pool reachability: ${JSON.stringify(results.pool_reachability)}`);
console.log(lines.join('\n'));
console.log(`\nwrote ${path.relative(process.cwd(), args.out)}`);
