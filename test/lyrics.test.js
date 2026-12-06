import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { wordInfo, syllabify } from '../lyrics/phonetics.js';
import { wordRhyme, suggestRhymes } from '../lyrics/rhyme.js';
import { analyze, parseSections, replaceLyricLines } from '../lyrics/analyze.js';
import { band, detectGenre } from '../lyrics/profiles.js';
import { createLLM, costOf, Meter } from '../lyrics/llm.js';
import { mockClient } from '../lyrics/mock.js';
import { write, weakLines, applyRevisions, SYSTEMS } from '../lyrics/systems.js';
import { critiqueScore } from '../lyrics/critic.js';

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

test('rhyme is graded: perfect > near > slant > none, identity is penalized', () => {
    const r = (a, b) => wordRhyme(a, b);
    assert.equal(r('vision', 'decision').kind, 'perfect');
    assert.equal(r('dark', 'spark').kind, 'perfect');
    assert.ok(['near', 'slant'].includes(r('pressure', 'treasure').kind));
    assert.ok(r('time', 'mine').score > r('time', 'grind').score - 0.2);
    assert.ok(r('time', 'mine').score > r('time', 'dog').score);
    assert.equal(r('cat', 'dog').kind, 'none');
    assert.equal(r('leave', 'believe').kind, 'identity');
    assert.equal(r('home', 'home').kind, 'repetition');
    // "read" has two pronunciations; either can rhyme.
    assert.ok(r('read', 'bed').score >= 0.95 && r('read', 'seed').score >= 0.95);
});

test('rhyme suggestions are ranked perfect first, common words first', () => {
    const s = suggestRhymes('decision', { limit: 10 });
    assert.equal(s[0].kind, 'perfect');
    assert.ok(s.slice(0, 3).some((x) => x.word === 'vision'));
    assert.ok(!s.some((x) => x.word === 'decisions'));
    const two = suggestRhymes('broken', { syllables: 2, limit: 10 });
    assert.ok(two.every((x) => x.syllables === 2));
    assert.ok(two.some((x) => x.word === 'spoken'));
});

test('analyze: the doc example yields the expected rhyme families and devices', () => {
    const a = analyze('Built a vision in the dark, made the spark my decision\nTurned the pressure into treasure, every scar a new revision', { genre: 'hip-hop' });
    const fams = Object.values(a.rhyme_families).map((f) => f.words.slice().sort().join('/'));
    assert.ok(fams.includes('decision/revision/vision'));
    assert.ok(fams.includes('pressure/treasure'));
    assert.ok(fams.some((f) => f.includes('dark') && f.includes('spark')));
    assert.equal(a.sections[0].rhyme_scheme, 'AA');
    assert.ok(a.summary.internal_rhymes >= 2);
    assert.ok(a.summary.multisyllabic_rhymes >= 2);
    assert.ok(a.sections[0].lines[0].devices.includes('internal_rhyme'));
    // Per-line schema from the research doc.
    const l = a.sections[0].lines[1];
    for (const k of ['text', 'syllables', 'end_rhyme', 'rhyme_families', 'devices', 'stress']) assert.ok(k in l, k);
});

test('analyze: sections, schemes, hooks, clichés, ad-libs and numbers', () => {
    const song = `[Verse 1]
I left the porch light on for you
The moths are dancing in the glow
I kept the coffee warm till two
In case you wanted me to know

[Chorus]
Porch light, porch light, burning low (oh)
I'm still waiting by the door
Porch light, porch light, don't you go
You set me free, I want you more

[Verse 2]
It's 24/7 on my mind
Your jacket's hanging on the chair
I tell them love is hard to find
And harder still to leave it there

[Chorus]
Porch light, porch light, burning low (oh)
I'm still waiting by the door
Porch light, porch light, don't you go
You set me free, I want you more`;
    const a = analyze(song, { genre: 'country', title: 'Porch Light' });
    assert.deepEqual(a.sections.map((s) => [s.kind, s.rhyme_scheme]), [['verse', 'ABAB'], ['chorus', 'ABAB'], ['verse', 'ABAB'], ['chorus', 'ABAB']]);
    assert.equal(a.composition.has_chorus, true);
    assert.equal(a.composition.title_in_chorus, true);
    assert.ok(a.composition.hooks.some((h) => h.text.startsWith('Porch light') && h.count === 2));
    assert.ok(a.summary.cliche_count >= 2, 'set you free / set me free');
    const chorusLine = a.sections[1].lines[0];
    assert.equal(chorusLine.end_word, 'low', 'ad-lib (oh) is not the end word');
    assert.equal(chorusLine.syllables, 7);
    assert.equal(a.sections[2].lines[0].syllables, 9, '"24/7" is sung as twenty-four seven');
    assert.ok(a.score.total > 70);
});

test('analyze: requested patterns are scored, and over-rhyming is not rewarded without bound', () => {
    const abab = '[Verse]\nThe night is cold\nI hold your hand\nThe story told\nWe understand';
    assert.equal(analyze(abab, { targets: { scheme: 'ABAB' } }).pattern.scheme, 1);
    assert.ok(analyze(abab, { targets: { scheme: 'AABB' } }).pattern.scheme < 0.5);
    assert.equal(analyze(abab, { targets: { syllables: 4 } }).pattern.syllables, 1);
    // A band rewards being inside, decays outside, and decays more gently above than below.
    assert.equal(band(1.2, [1, 1.5]), 1);
    assert.ok(band(2.0, [1, 1.5]) < 1);
    assert.ok(band(2.0, [1, 1.5]) > band(0.5, [1, 1.5]));
});

test('parseSections and replaceLyricLines agree on line numbering', () => {
    const text = 'Verse 1:\nalpha\n\n(Chorus)\nbeta\ngamma';
    assert.deepEqual(parseSections(text).map((s) => [s.kind, s.lines]), [['verse', ['alpha']], ['chorus', ['beta', 'gamma']]]);
    assert.equal(replaceLyricLines(text, { 2: 'GAMMA' }), 'Verse 1:\nalpha\n\n(Chorus)\nbeta\nGAMMA');
    assert.equal(detectGenre('dreamy indie pop with trap drums'), 'pop');
});

test('systems v0–v3 run end to end on the offline mock and report cost', async () => {
    const llm = createLLM({ client: mockClient() });
    const brief = { prompt: 'waiting for someone to come home', genre: 'country', targets: { scheme: 'ABAB' } };
    for (const s of SYSTEMS) {
        const r = await write(s, llm, brief);
        assert.ok(r.lyrics.includes('[Chorus]'), s);
        assert.ok(r.analysis.score.total > 0, s);
        assert.ok(r.analysis.pattern.scheme != null, s);
        assert.ok(r.meta.usage.calls >= 1 && r.meta.usage.cost_usd > 0, s);
    }
    const v2 = await write('v2', llm, brief, { k: 4 });
    assert.equal(v2.meta.usage.calls, 4);
    const scores = v2.meta.candidates.map((c) => c.score);
    assert.equal(v2.analysis.score.total, Math.max(...scores), 'v2 returns the best-scoring candidate');
    const v3 = await write('v3', llm, brief, { k: 2, rounds: 2 });
    assert.ok(v3.meta.plan.central_image);
    assert.equal(v3.meta.revisions[0].round, 0);
    assert.ok(v3.analysis.semantics?.theme, 'critic semantics merged into the analysis');
});

test('revision: weak lines come with rhyme options, and rewrites that lower the score are rejected', () => {
    const brief = { prompt: 'x', genre: 'pop', targets: { scheme: 'ABAB' } };
    const text = '[Verse]\nI walk along the empty street\nThe sky is turning grey\nI feel the rhythm of my feet\nThe sun is gone for now';
    const a = analyze(text, { genre: 'pop', targets: brief.targets });
    const weak = weakLines(a, brief);
    const w = weak.find((x) => x.line === 3);
    assert.ok(w, 'line 4 should rhyme with "grey"');
    assert.ok(w.rhymes.includes('day') || w.rhymes.includes('way'));
    const good = applyRevisions(text, [{ line: 3, text: 'The sun has gone away' }], weak, brief);
    assert.equal(good.accepted.length, 1);
    const bad = applyRevisions(text, [{ line: 0, text: 'Walking' }], [{ line: 0, issues: ['x'] }], brief);
    assert.equal(bad.accepted.length, 0);
});

test('cost accounting and critic scoring', () => {
    assert.equal(costOf('claude-opus-5-5', { input_tokens: 1e6, output_tokens: 1e6 }), 24);
    const m = new Meter();
    m.add('a', 'claude-opus-5-5', { input_tokens: 1000, output_tokens: 1000 }, 10);
    assert.equal(m.toJSON().calls, 1);
    const all = (n) => ({ scores: { imagery: n, coherence: n, originality: n, singability: n, hook: n, emotional_impact: n, genre_fit: n, clarity: n } });
    assert.equal(critiqueScore(all(10)), 100);
    assert.equal(critiqueScore(all(1)), 0);
});

test('cli: analyze --json, annotate, export-sft with control codes', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lyrics-cli-'));
    try {
        const corpus = path.join(dir, 'corpus.jsonl');
        fs.writeFileSync(corpus, `${JSON.stringify({ id: 'a', title: 'Night', genre: 'pop', lyrics: '[Verse]\nThe night is cold\nI hold your hand\nThe story told\nWe understand' })}\n`);
        const cli = (...args) => execFileSync(process.execPath, ['lyrics/cli.js', ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
        const json = JSON.parse(execFileSync(process.execPath, ['lyrics/cli.js', 'analyze', '-', '--json'], { input: 'I hold\nthe gold', encoding: 'utf8' }));
        assert.equal(json.sections[0].rhyme_scheme, 'AA');
        cli('annotate', corpus, path.join(dir, 'ann.jsonl'));
        cli('export-sft', path.join(dir, 'ann.jsonl'), path.join(dir, 'sft.jsonl'));
        const ex = JSON.parse(fs.readFileSync(path.join(dir, 'sft.jsonl'), 'utf8'));
        assert.match(ex.messages[1].content, /<genre=pop> <title=Night> <section=Verse\|lines=4\|scheme=ABAB\|syl=4>/);
        assert.match(ex.messages[2].content, /story told/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
