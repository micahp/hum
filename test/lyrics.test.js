import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { wordInfo, syllabify } from '../lyrics/phonetics.js';
import { wordRhyme, suggestRhymes, consonantSim, syllableLogOdds } from '../lyrics/rhyme.js';
import { analyze, parseSections, replaceLyricLines, computeRaplyzerDensity, tokenize } from '../lyrics/analyze.js';
import { extractStructuralSkeleton } from '../lyrics/graph.js';
import { band, detectGenre } from '../lyrics/profiles.js';
import { parseHumdrumRap, ipaToSyllable, parseRecip } from '../lyrics/mcflow.js';
import { compose, transferStructure, SYSTEMS } from '../lyrics/compose.js';
import { clusterBootstrapCI } from '../bench/tally.js';

test('phonetics: dictionary, slang, morphology and letter-to-sound fallback', () => {
    assert.equal(wordInfo('celebration').syllables.length, 4);
    assert.equal(wordInfo('fire').source, 'cmu');
    assert.equal(wordInfo('finna').source, 'slang');
    assert.equal(wordInfo("runnin'").syllables.length, 2);
    const g = wordInfo('blorptastic');
    assert.equal(g.source, 'g2p');
    assert.ok(g.syllables.length >= 3);
    const s = syllabify(wordInfo('pressure').phones);
    assert.equal(s.length, 2);
    assert.equal(s[0].vowel, 'EH');
});

test('Hirjee-Brown empirical log-odds model captures rap phonology beyond hand-set heuristics', () => {
    const r = (a, b, opts) => wordRhyme(a, b, opts);
    assert.equal(r('vision', 'decision').kind, 'perfect');
    assert.equal(r('dark', 'spark').kind, 'perfect');
    assert.ok(['near', 'slant'].includes(r('pressure', 'treasure').kind));
    assert.ok(r('time', 'mine').score > r('time', 'dog').score);
    assert.equal(r('cat', 'dog').kind, 'none');
    assert.equal(r('leave', 'believe').kind, 'identity');
    assert.equal(r('home', 'home').kind, 'repetition');
    assert.ok(r('read', 'bed').score >= 0.95 && r('read', 'seed').score >= 0.95);

    // Empirical rap phonology findings learned from MCFlow (unseen by hand-set heuristics):
    // 1. Voiceless coda stops K ~ P neutralize in rap codas ("back" / "rap") much more than liquid L ~ R:
    assert.ok(consonantSim('K', 'P', { model: 'learned' }) > consonantSim('D', 'T', { model: 'learned' }));
    assert.ok(consonantSim('F', 'TH', { model: 'learned' }) > 0.65, 'TH-fronting F ~ TH learned from data');
    assert.ok(consonantSim('L', 'R', { model: 'learned' }) < 0.2, 'L ~ R rarely rhymes in empirical rap data');
    // Raw Hirjee-Brown log-odds exposed directly:
    const sA = wordInfo('vision').syllables[0];
    const sB = wordInfo('decision').syllables[1];
    assert.ok(syllableLogOdds(sA, sB) > 2.0);
});

test('rhyme suggestions are ranked perfect first, common words first, with zero LLM calls', () => {
    const s = suggestRhymes('decision', { limit: 10 });
    assert.equal(s[0].kind, 'perfect');
    assert.ok(s.slice(0, 3).some((x) => x.word === 'vision'));
    assert.ok(!s.some((x) => x.word === 'decisions'));
    const two = suggestRhymes('broken', { syllables: 2, limit: 10 });
    assert.ok(two.every((x) => x.syllables === 2));
    assert.ok(two.some((x) => x.word === 'spoken'));
});

test('multi-scale 6-layer lyrical graph preserves phonemes, syllables, sub-line phrases, and mosaic edges', () => {
    const text = 'Built a vision in the dark, made the spark my decision\nTurned the pressure into treasure, every scar a new revision';
    const a = analyze(text, { genre: 'hip-hop' });

    assert.equal(a.sections[0].rhyme_scheme, 'AA');
    assert.equal(a.score.kind, 'structural_conformance');

    // Token export preserves full phonological record and stable graph IDs
    const tok = a.sections[0].lines[0].tokens.find((t) => t.norm === 'vision');
    assert.ok(tok.id.startsWith('w:0:'));
    assert.deepEqual(tok.phones, ['V', 'IH1', 'ZH', 'AH0', 'N']);
    assert.equal(tok.syllable_ids.length, 2);

    // 6-scale graph node hierarchy
    const { nodes, edges, metrics } = a.graph;
    assert.equal(nodes.sections.length, 1);
    assert.equal(nodes.lines.length, 2);
    assert.equal(nodes.phrases.length, 4, 'each comma-caesura bar splits into 2 sub-line prosodic phrases');
    assert.ok(nodes.syllables.length >= 28);
    assert.ok(nodes.phonemes.length >= 60);

    // Cross-word mosaic compound rhyme ("a vision" ~ "decision") detected in graph
    assert.ok(edges.some((e) => e.type === 'compound_rhyme' && e.crossWord));
    assert.ok(metrics.caesura_rhyme_edges >= 1, 'internal caesura rhymes ("dark" / "treasure") recorded on phrase boundaries');
});

test('adversarial regression tests for requested-form scoring defects (P0)', () => {
    // 1. Identical repeated end-words must NOT satisfy a rhyme scheme
    const repeated = '[Verse]\nI walk alone to find my home\nI stand outside my quiet home';
    const repPat = analyze(repeated, { targets: { scheme: 'AA' } }).pattern;
    assert.equal(repPat.scheme, 0, 'repeating "home"/"home" scores 0 on requested rhyme scheme AA');

    // 2. Long-range rhyme schemes (>4 lines apart, e.g. 6-line ABCABC or 7-line ABACABA)
    const sixGood = `[Verse]
I left my lantern by the gate
The morning air was cold as stone
We crossed the river running deep
I could not leave it all to fate
We walked the canyon trail alone
While all the valley stayed asleep`;
    assert.equal(analyze(sixGood, { targets: { scheme: 'ABCABC' } }).pattern.scheme, 1, 'long-range ABCABC pairs evaluated accurately');

    const sixBroken = `[Verse]
I left my lantern by the gate
The morning air was cold as stone
We crossed the river running deep
I could not leave it on the porch
We walked the canyon trail today
While all the valley stayed awake`;
    assert.equal(analyze(sixBroken, { targets: { scheme: 'ABCABC' } }).pattern.scheme, 0, 'broken long-range ABCABC scores 0, not skipped');

    // 3. Omitted requested sections must be penalized directly, never silently dropped
    const missingBridge = '[Verse 1]\nThe night is cold\nThe story told\n\n[Chorus]\nHold my hand\nWe understand';
    const missPat = analyze(missingBridge, {
        structure: ['Verse 1', 'Chorus', 'Bridge'],
        targets: { scheme: { verse: 'AA', chorus: 'AA', bridge: 'AABB' } },
    }).pattern;
    assert.deepEqual(missPat.missing_sections, ['bridge']);
    assert.ok(missPat.scheme < 0.7, 'missing targeted bridge pulls scheme accuracy down with a 0');
    assert.ok(missPat.total < 0.8, 'missing structural section reduces overall pattern accuracy');

    // 4. Exact vs ±1 syllable targets (old ±2 forgave 10 syllables for target 8!)
    const tenSyl = '[Verse]\nI walked across the quiet wooden bridge\nWe stood beneath the silver autumn moon';
    const exact8 = analyze(tenSyl, { targets: { syllables: 8, exactSyllables: true } }).pattern;
    assert.equal(exact8.syllables, 0, '10-syllable lines fail exact 8-syllable target');
    const tight8 = analyze(tenSyl, { targets: { syllables: 8 } }).pattern;
    assert.equal(tight8.syllables, 0, '10-syllable lines also fail tight ±1 target around 8');
    const exact10 = analyze(tenSyl, { targets: { syllables: 10, exactSyllables: true } }).pattern;
    assert.equal(exact10.syllables_exact, 1);
});

test('Malmi et al. (2016) Raplyzer reproduction zeroes out single-vowel chance matches and deduplicates lines', () => {
    // Monosyllabic single-vowel rhyme ("cat" / "hat") has vowel match length l=1 -> Raplyzer zeroes l=1!
    const singleVowelLines = ['the black cat', 'a big hat'].map((t) => ({ text: t, tokens: tokenize(t) }));
    assert.equal(computeRaplyzerDensity(singleVowelLines), 0, 'l=1 vowel matches are zeroed per raplysaattori/lyrics.py:203-205');

    // Multisyllabic 3-vowel match ("a vision" / "decision") has l >= 2 -> positive Raplyzer density
    const multiLines = ['built a vision', 'my decision'].map((t) => ({ text: t, tokens: tokenize(t) }));
    assert.ok(computeRaplyzerDensity(multiLines) > 0.5);

    // Repeating a line verbatim does not inflate Raplyzer density
    const dupLines = ['built a vision', 'my decision', 'my decision', 'my decision'].map((t) => ({ text: t, tokens: tokenize(t) }));
    assert.equal(computeRaplyzerDensity(dupLines), computeRaplyzerDensity(multiLines));
});

test('MCFlow Humdrum parser handles rational pickup rests, ɜ vs ɜ˞, syllabic consonants, and fails loudly on errors', () => {
    // Verified against exact 8-spine MCFlow Humdrum format (`**recip **stress **tone **break **rhyme **ipa **lyrics **hype`)
    const sampleRap = [
        '!!!OTL:Synthetic Study',
        '!!!COC:TestMC',
        '**recip\t**stress\t**tone\t**break\t**rhyme\t**ipa\t**lyrics\t**hype',
        '*M4/4\t*M4/4\t*M4/4\t*M4/4\t*M4/4\t*M4/4\t*M4/4\t*M4/4',
        '*MM90\t*MM90\t*MM90\t*MM90\t*MM90\t*MM90\t*MM90\t*MM90',
        '*>Verse1\t*>Verse1\t*>Verse1\t*>Verse1\t*>Verse1\t*>Verse1\t*>Verse1\t*>Verse1',
        '=0\t=0\t=0\t=0\t=0\t=0\t=0\t=0',
        '16%13\t.\t.\t.\t.\tR\t.\t.',
        '16\t0\t.\t5\t.\tðə\tThe\t.',
        '8\t1\t.\t.\t(A\tstɜ\tstea-\t.',
        '=1\t=1\t=1\t=1\t=1\t=1\t=1\t=1',
        '8\t0\t.\t.\ta)\tɾi\t-dy\t.',
        '8\t1\t.\t1\tB\twɜ˞k\twork\t.',
        '8\t1\t.\t.\t(A\trɜ\trea-\t.',
        '8\t0\t.\t.\ta)\tdi\t-dy\t.',
        '8\t0\t.\t3\t.\tsIm\tsim-\t.',
        '8\t0\t.\t.\t.\tpl\t-ple\t.',
        '4\t1\t.\t-3\tB\tpɜ˞k\tperk.\t.',
        '*-\t*-\t*-\t*-\t*-\t*-\t*-\t*-',
    ].join('\n');

    assert.equal(parseRecip('16%13'), 13 / 16);
    assert.equal(ipaToSyllable('stɜ', 1).vowel, 'EH', 'MCFlow ɜ without rhotic hook maps to EH');
    assert.equal(ipaToSyllable('wɜ˞k', 1).vowel, 'ER', 'MCFlow ɜ˞ with rhotic hook maps to ER');
    assert.equal(ipaToSyllable('pl', 0).syllabic, 'L', 'syllabic consonant pl gets epenthetic AH + L');

    const parsed = parseHumdrumRap(sampleRap, 'TestMC_SyntheticStudy.rap');
    assert.equal(parsed.verses.length, 1);
    assert.equal(parsed.verses[0].durationWhole, 2, 'pickup bar (1) + bar 1 (1) = exact 2 whole notes');
    assert.equal(parsed.lines.length, 2, 'break 5 and break 3 split 2 prosodic lines');
    assert.equal(parsed.phrases.length, 3, 'break 1 splits line 1 into 2 sub-line phrases');
    assert.ok(parsed.rhymePairs.length >= 3);
    assert.equal(parsed.compoundSpans.length, 2, '(A a) compound spans captured');

    // Fail-loudly 1: unknown IPA symbol must throw
    assert.throws(() => ipaToSyllable('k☺t', 1, 'bad.rap:9'), /unmapped IPA symbol/);

    // Fail-loudly 2: non-integer verse measure sum must throw
    const brokenMeasure = sampleRap.replace('4\t1\t.\t-3\tB\tpɜ˞k\tperk.\t.', '8\t1\t.\t-3\tB\tpɜ˞k\tperk.\t.');
    assert.throws(() => parseHumdrumRap(brokenMeasure, 'broken.rap'), /measure conservation failed/);
});

test('sub-line composer outperforms random baseline and structural transfer enforces 0% content-word overlap', () => {
    const brief = {
        prompt: 'building a vision through midnight rain',
        genre: 'hip-hop',
        targets: { scheme: 'AABB', syllables: 13 },
    };
    for (const sys of ['line-random', 'deepbeat', 'subline']) {
        assert.ok(SYSTEMS.includes(sys));
        const out = compose(sys, brief, { k: 24, seed: 77 });
        assert.ok(out.lyrics.includes('[Verse 1]'));
        assert.ok(out.analysis.score.total > 0);
    }
    const randOut = compose('line-random', brief, { k: 24, seed: 77 });
    const subOut = compose('subline', brief, { k: 24, seed: 77 });
    assert.ok(subOut.analysis.pattern.total > randOut.analysis.pattern.total, 'sub-line graph composer beats compute-matched random on target form');

    // Structural transfer test: extract skeleton from a source verse and transfer with 0% lexical overlap
    const sourceVerse = [
        'Built a vision in the dark, made the spark my decision',
        'Turned the pressure into treasure, every scar a new revision',
    ].join('\n');
    const sk = extractStructuralSkeleton(analyze(sourceVerse, { genre: 'hip-hop' }).graph);
    assert.equal(sk.lineCount, 2);
    assert.equal(sk.phraseCount, 4);
    assert.ok(sk.rhymeClassCount >= 1);

    const transferred = transferStructure(sourceVerse, { prompt: 'highway storm', genre: 'hip-hop', seed: 101 });
    assert.equal(transferred.fidelity.content_word_overlap, 0, 'strict lexical firewall guarantees 0% shared content words');
    assert.deepEqual(transferred.fidelity.shared_content_words, []);
    assert.ok(transferred.fidelity.rhyme_topology_f1 >= 0.65, `transferred rhyme topology F1=${transferred.fidelity.rhyme_topology_f1}`);
    assert.ok(transferred.fidelity.within_1_syllable_rate >= 0.5);
});

test('cli & tally: analyze --json, graph, annotate, export-sft, and cluster-robust vote bootstrap', () => {
    const obs = [
        { cluster: 'p1', value: 1 }, { cluster: 'p1', value: 1 },
        { cluster: 'p2', value: 1 }, { cluster: 'p3', value: 0.5 },
        { cluster: 'p4', value: 1 },
    ];
    const [lo, hi] = clusterBootstrapCI(obs);
    assert.ok(lo >= 0.5 && hi <= 1);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyrics-cli-'));
    try {
        const corpus = path.join(dir, 'corpus.jsonl');
        fs.writeFileSync(corpus, `${JSON.stringify({ id: 'a', title: 'Night', genre: 'pop', lyrics: '[Verse]\nThe night is cold\nI hold your hand\nThe story told\nWe understand' })}\n`);
        const cli = (...args) => execFileSync(process.execPath, ['lyrics/cli.js', ...args], {
            cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'),
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        const json = JSON.parse(execFileSync(process.execPath, ['lyrics/cli.js', 'analyze', '-', '--json'], {
            cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'),
            input: 'I hold\nthe gold',
            encoding: 'utf8',
        }));
        assert.equal(json.sections[0].rhyme_scheme, 'AA');
        assert.ok(json.graph.nodes.phonemes.length >= 8);
        cli('annotate', corpus, path.join(dir, 'ann.jsonl'));
        cli('export-sft', path.join(dir, 'ann.jsonl'), path.join(dir, 'sft.jsonl'));
        const ex = JSON.parse(fs.readFileSync(path.join(dir, 'sft.jsonl'), 'utf8'));
        assert.match(ex.messages[1].content, /<genre=pop> <title=Night> <section=Verse\|lines=4\|scheme=ABAB\|syl=4>/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('parseSections and replaceLyricLines agree on line numbering and band decay holds', () => {
    const text = 'Verse 1:\nalpha\n\n(Chorus)\nbeta\ngamma';
    assert.deepEqual(parseSections(text).map((s) => [s.kind, s.lines]), [['verse', ['alpha']], ['chorus', ['beta', 'gamma']]]);
    assert.equal(replaceLyricLines(text, { 2: 'GAMMA' }), 'Verse 1:\nalpha\n\n(Chorus)\nbeta\nGAMMA');
    assert.equal(detectGenre('dreamy indie pop with trap drums'), 'pop');
    assert.equal(band(1.2, [1, 1.5]), 1);
    assert.ok(band(2.0, [1, 1.5]) < 1 && band(2.0, [1, 1.5]) > band(0.5, [1, 1.5]));
});
