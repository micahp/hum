// The lyric-writing systems being compared:
//
//   v0  baseline       one plain request, no craft guidance
//   v1  prompted       genre-specific craft prompt with explicit form
//   v2  reranked       v1 × K diverse candidates, reranked by the analyzer
//   v3  planned        composition plan → K drafts → analyzer + critic →
//                      targeted line revision with symbolic feedback (rhyme
//                      suggestions, syllable targets) → keep only what helps
//
// Every system takes the same brief and returns { title, lyrics, analysis, meta }.
import { z } from 'zod';
import { analyze, replaceLyricLines, expandScheme, targetFor } from './analyze.js';
import { profileFor, detectGenre, PROFILES } from './profiles.js';
import { wordRhyme, suggestRhymes, THRESHOLDS } from './rhyme.js';
import { critique, mergeCritique, numbered } from './critic.js';
import { Meter, pool } from './llm.js';
import { CLICHES } from './cliches.js';

export const SYSTEMS = ['v0', 'v1', 'v2', 'v3'];

/**
 * @typedef {object} Brief
 * @property {string} prompt              what the song is about
 * @property {string} [genre]             profile key or free text
 * @property {string} [title]
 * @property {object} [targets]           { scheme, syllables } as in analyze()
 * @property {string[]} [structure]       e.g. ['Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Bridge', 'Chorus']
 */

const Lyrics = z.object({
    title: z.string().describe('Song title, 1-6 words'),
    lyrics: z.string().describe('Full lyrics. Section markers like [Verse 1] and [Chorus] on their own lines; write every repeat of the chorus out in full.'),
});

const ORIGINAL = 'Write original lyrics only. Never reproduce or closely paraphrase existing songs, and do not imitate a named artist.';

export function genreOf(brief) {
    if (brief.genre && PROFILES[brief.genre]) return brief.genre;
    return detectGenre(`${brief.genre || ''} ${brief.prompt || ''}`);
}

export function defaultStructure(profile) {
    return profile.chorus
        ? ['Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Bridge', 'Chorus']
        : ['Verse 1', 'Verse 2', 'Verse 3', 'Verse 4'];
}

function schemeText(scheme) {
    if (!scheme) return null;
    if (typeof scheme === 'string') return `rhyme scheme ${scheme} in every section`;
    return Object.entries(scheme).map(([k, v]) => `${k}: ${v}`).join(', ');
}

function syllableText(s) {
    if (s == null) return null;
    if (Array.isArray(s)) return `${s[0]}–${s[1]} syllables per line`;
    if (typeof s === 'object') return Object.entries(s).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join('–') : `about ${v}`} syllables per line`).join(', ');
    return `about ${s} syllables per line`;
}

/** Requested-form sentences, used by every system so the comparison is fair. */
function requested(brief) {
    const t = brief.targets || {};
    return [
        schemeText(t.scheme) && `Required ${schemeText(t.scheme)} (letters mark which line endings rhyme; X = free).`,
        syllableText(t.syllables) && `Required: ${syllableText(t.syllables)}.`,
        brief.structure && `Structure: ${brief.structure.join(', ')}.`,
        brief.title && `Title: "${brief.title}" (keep it).`,
    ].filter(Boolean);
}

// ---------- V0: baseline ----------

export async function v0(llm, brief, { meter = new Meter() } = {}) {
    const user = [`Write song lyrics. ${brief.prompt}`, brief.genre && `Genre: ${brief.genre}.`, ...requested(brief)].filter(Boolean).join('\n');
    const out = await llm.json(Lyrics, { system: ORIGINAL, user, step: 'draft', meter });
    return finish(out, brief, meter);
}

// ---------- V1: specialized prompt ----------

export function craftSystem(genre) {
    const p = profileFor(genre);
    return `You are a professional ${p.label.toLowerCase()} songwriter. ${ORIGINAL}

Craft for this genre: ${p.craft}

Rules that separate a real song from a first draft:
- Show, don't tell: concrete nouns, specific places, objects and actions instead of abstract feelings.
- One central idea or image per song, developed; the chorus states it, verses earn it with new detail.
- The hook contains the title and is short enough to sing back after one listen.
- Verse 2 must move the story or the feeling forward; never restate Verse 1.
- Rhymes must sound natural in speech. Prefer a fresh near rhyme to a forced perfect one; never bend word order to reach a rhyme.
- Write for the voice: natural word stress landing on the beat, open vowels (day, go, high) on long held notes, no tongue-twisters.
- Line length around ${p.syllables[0]}–${p.syllables[1]} syllables, consistent between lines that rhyme.
- Avoid stock phrases a listener has heard a thousand times (for example: ${CLICHES.slice(0, 14).join(', ')}). If one fits, twist it.
- More rhyme is not better past what the genre wants. ${p.label} typically: ${p.internal[1] > 0.6 ? 'dense internal and multisyllabic rhyme' : 'clean end rhymes, light internal rhyme'}.`;
}

function formLines(brief, genre) {
    const p = profileFor(genre);
    const t = brief.targets || {};
    return [
        `Structure: ${(brief.structure || defaultStructure(p)).join(', ')}. Verses about ${p.verseLines[0] === p.verseLines[1] ? p.verseLines[0] : p.verseLines.join('–')} lines, chorus ${p.chorusLines.join('–')} lines.`,
        !t.scheme && `Suggested verse rhyme scheme: ${p.scheme}.`,
        ...requested({ ...brief, structure: null }),
    ].filter(Boolean);
}

function v1Prompt(brief, genre, extra = []) {
    return [`Song idea: ${brief.prompt}`, `Genre: ${brief.genre || profileFor(genre).label}`, ...formLines(brief, genre), ...extra].join('\n');
}

export async function v1(llm, brief, { meter = new Meter() } = {}) {
    const genre = genreOf(brief);
    const out = await llm.json(Lyrics, { system: craftSystem(genre), user: v1Prompt(brief, genre), step: 'draft', meter });
    return finish(out, brief, meter);
}

// ---------- V2: K candidates, reranked by the analyzer ----------

// Opus 5.5 has no temperature control, so diversity comes from the brief.
export const ANGLES = [
    'Take the most natural, direct approach.',
    'Find an unexpected angle on the idea: an unusual narrator, object or moment to tell it through.',
    'Build the whole song around one concrete central image or metaphor and keep returning to it.',
    'Tell it as a small story with a specific time, place and a turn at the end.',
    'Make the hook as catchy and chantable as possible; let the verses be conversational.',
    'Lean into sound: rhythm, internal rhyme and assonance, while keeping the meaning clear.',
];

export async function candidates(llm, brief, k, { meter, system, user }) {
    const genre = genreOf(brief);
    return pool(Array.from({ length: k }, (_, i) => i), k, async (i) => {
        const angle = ANGLES[i % ANGLES.length];
        try {
            const out = await llm.json(Lyrics, {
                system: system || craftSystem(genre),
                user: `${user || v1Prompt(brief, genre)}\nApproach for this draft: ${angle}`,
                step: `draft${i + 1}`,
                meter,
            });
            return { ...out, angle, analysis: analyzeFor(out, brief) };
        } catch (err) {
            if (k === 1) throw err;
            return { error: err.message };
        }
    });
}

export async function v2(llm, brief, { k = 4, meter = new Meter() } = {}) {
    const drafts = (await candidates(llm, brief, k, { meter })).filter((d) => !d.error);
    if (!drafts.length) throw new Error('every candidate failed');
    drafts.sort((a, b) => b.analysis.score.total - a.analysis.score.total);
    const best = drafts[0];
    return finish(best, brief, meter, { candidates: drafts.map((d) => ({ angle: d.angle, title: d.title, score: d.analysis.score.total })) });
}

// ---------- V3: plan → drafts → critique → targeted revision ----------

const Plan = z.object({
    title: z.string(),
    theme: z.string().describe('What the song is really about, one sentence'),
    perspective: z.string().describe('Who is speaking to whom'),
    central_image: z.string().describe('The concrete image or metaphor the song keeps returning to'),
    hook_line: z.string().describe('The chorus hook line, containing the title'),
    story: z.string().describe('How the song moves from section to section, 2-4 sentences'),
    sections: z.array(z.object({
        name: z.string().describe('e.g. "Verse 1", "Chorus"'),
        lines: z.number().int().min(1).max(24),
        rhyme_scheme: z.string().describe('Letters per line, e.g. "ABAB" or "AABBCCDD"; length equal to lines'),
        syllables: z.number().int().min(3).max(24).describe('Target syllables per line'),
        purpose: z.string().describe('What this section does and which new detail it adds'),
    })),
    avoid: z.array(z.string()).describe('Obvious phrases and images to avoid for this idea'),
});

const Revision = z.object({
    lines: z.array(z.object({
        line: z.number().int().describe('Line number being replaced'),
        text: z.string().describe('The new line, complete'),
    })),
});

const PLANNER = `You are a songwriter planning a song before writing it. ${ORIGINAL}
Decide what the song is really about, whose voice it is, its central image and hook, and how each section moves it forward. Choose rhyme schemes and syllable targets that fit the genre; honor any required form exactly.`;

export async function plan(llm, brief, { meter, effort } = {}) {
    const genre = genreOf(brief);
    return llm.json(Plan, {
        system: `${PLANNER}\n\nGenre craft: ${profileFor(genre).craft}`,
        user: v1Prompt(brief, genre),
        step: 'plan', meter, effort, maxTokens: 6000,
    });
}

function planText(p) {
    return [
        `Plan (follow it):`,
        `Title: ${p.title}`, `Theme: ${p.theme}`, `Perspective: ${p.perspective}`, `Central image: ${p.central_image}`,
        `Hook line: ${p.hook_line}`, `Story: ${p.story}`,
        `Sections:\n${p.sections.map((s) => `- [${s.name}] ${s.lines} lines, scheme ${s.rhyme_scheme}, ~${s.syllables} syllables/line: ${s.purpose}`).join('\n')}`,
        p.avoid.length && `Avoid: ${p.avoid.join('; ')}`,
    ].filter(Boolean).join('\n');
}

/** Combined objective: symbolic analyzer and LLM critic, equally weighted. */
export function combined(a) {
    return a.critic_score == null ? a.score.total : Math.round((0.5 * a.score.total + 0.5 * a.critic_score) * 10) / 10;
}

export async function v3(llm, brief, { k = 3, rounds = 2, meter = new Meter(), log = () => {} } = {}) {
    const genre = genreOf(brief);
    const p = await plan(llm, brief, { meter });
    log(`plan: "${p.title}" — ${p.central_image}`);
    const planTargets = targetsFromPlan(p, brief);
    const briefP = { ...brief, title: brief.title || p.title, targets: planTargets };

    const drafts = (await candidates(llm, briefP, k, {
        meter,
        user: `${v1Prompt(brief, genre)}\n\n${planText(p)}`,
    })).filter((d) => !d.error);
    if (!drafts.length) throw new Error('every draft failed');
    await pool(drafts, k, async (d) => {
        try {
            mergeCritique(d.analysis, await critique(llm, d.analysis, { brief: brief.prompt, genre, meter }));
        } catch { /* critic is advisory */ }
    });
    drafts.sort((a, b) => combined(b.analysis) - combined(a.analysis));
    let best = drafts[0];
    log(`drafts: ${drafts.map((d) => combined(d.analysis)).join(', ')}`);

    const history = [{ round: 0, symbolic: best.analysis.score.total, critic: best.analysis.critic_score ?? null }];
    for (let round = 1; round <= rounds; round++) {
        const issues = weakLines(best.analysis, briefP);
        if (!issues.length) break;
        const before = best;
        let rev;
        try {
            rev = await llm.json(Revision, {
                system: `${craftSystem(genre)}\n\nYou are revising specific lines of an existing song. Change only the listed lines. Keep each line's meaning in the song, fix the named problem, and keep the voice consistent with the rest.`,
                user: revisionPrompt(best, issues, p),
                step: `revise${round}`, meter,
            });
        } catch (err) {
            log(`revision ${round} failed: ${err.message}`);
            break;
        }
        const { text, accepted } = applyRevisions(best.lyrics, rev.lines, issues, briefP);
        if (!accepted.length) { log(`round ${round}: no line improved the score`); break; }
        const analysis = analyzeFor({ ...best, lyrics: text }, briefP);
        try {
            mergeCritique(analysis, await critique(llm, analysis, { brief: brief.prompt, genre, meter }));
        } catch { /* keep symbolic only */ }
        // Revert if the critic thinks the song got worse overall.
        if (analysis.critic_score != null && before.analysis.critic_score != null && analysis.critic_score < before.analysis.critic_score - 2) {
            log(`round ${round}: critic ${before.analysis.critic_score} → ${analysis.critic_score}, reverted`);
            history.push({ round, reverted: true, accepted: accepted.length });
            break;
        }
        best = { ...best, lyrics: text, analysis };
        history.push({ round, symbolic: analysis.score.total, critic: analysis.critic_score ?? null, accepted: accepted.length, proposed: rev.lines.length });
        log(`round ${round}: ${accepted.length}/${rev.lines.length} lines kept, symbolic ${before.analysis.score.total} → ${analysis.score.total}`);
    }
    return finish(best, brief, meter, {
        plan: p,
        candidates: drafts.map((d) => ({ angle: d.angle, title: d.title, score: d.analysis.score.total, critic: d.analysis.critic_score ?? null })),
        revisions: history,
    });
}

/** Turn the plan's per-section schemes and syllables into analyzer targets (user targets win). */
function targetsFromPlan(p, brief) {
    if (brief.targets?.scheme && brief.targets?.syllables != null) return brief.targets;
    const scheme = {};
    const syllables = {};
    for (const s of p.sections) {
        const kind = s.name.toLowerCase().replace(/\s*\d+$/, '').replace(/\s+/g, '-');
        scheme[kind] ??= s.rhyme_scheme;
        syllables[kind] ??= s.syllables;
    }
    return { scheme: brief.targets?.scheme ?? scheme, syllables: brief.targets?.syllables ?? syllables };
}

/**
 * Lines worth rewriting, with symbolic reasons and concrete help: which line it
 * should rhyme with and candidate rhymes, the syllable target, clichés found,
 * and the critic's notes. Repeated chorus lines are listed once.
 */
export function weakLines(analysis, brief, max = 6) {
    const profile = profileFor(analysis.genre);
    const lines = analysis.sections.flatMap((s) => s.lines.map((l) => ({ ...l, kind: s.kind, section: s })));
    const issues = new Map();
    const add = (l, issue, extra = {}) => {
        const key = l.text.toLowerCase().replace(/[^a-z ]/g, '').trim();
        const first = lines.find((x) => x.text.toLowerCase().replace(/[^a-z ]/g, '').trim() === key) || l;
        const cur = issues.get(first.index) || { line: first.index, text: first.text, issues: [], copies: lines.filter((x) => x.text === first.text).length };
        cur.issues.push(issue);
        Object.assign(cur, extra);
        issues.set(first.index, cur);
    };
    for (const sec of analysis.sections) {
        const scheme = targetFor(brief.targets, sec.kind, 'scheme');
        const want = scheme ? expandScheme(scheme, sec.lines.length) : null;
        sec.lines.forEach((l, i) => {
            if (want && want[i]) {
                const partnerIdx = want.findIndex((w, j) => j !== i && w === want[i]);
                const partner = sec.lines[partnerIdx];
                if (partner && partnerIdx < i && l.end_word && partner.end_word) {
                    const r = wordRhyme(l.end_word.toLowerCase(), partner.end_word.toLowerCase());
                    const same = l.end_word.toLowerCase() === partner.end_word.toLowerCase();
                    if (same || r.score < THRESHOLDS.rhyme) {
                        add(l, same
                            ? `ends on "${l.end_word}" again; it should rhyme with line ${partner.index} without repeating the word`
                            : `should rhyme with line ${partner.index} ("${partner.end_word}") but "${l.end_word}" doesn't`, {
                            rhymes: suggestRhymes(partner.end_word, { limit: 14 }).map((s) => s.word),
                        });
                    }
                }
            }
            const syl = targetFor(brief.targets, sec.kind, 'syllables');
            const [lo, hi] = syl == null ? [profile.syllables[0] - 2, profile.syllables[1] + 2] : Array.isArray(syl) ? syl : [syl - 2, syl + 2];
            if (l.syllables < lo || l.syllables > hi) add(l, `has ${l.syllables} syllables; aim for ${lo}–${hi}`);
            for (const c of l.cliches) add(l, `uses the stock phrase "${c}"`);
        });
    }
    for (const w of analysis.semantics?.weakest_lines || []) {
        const l = lines.find((x) => x.index === w.line);
        if (l) add(l, `editor: ${w.issue} (${w.suggestion})`);
    }
    // Most problems first; ties go to earlier lines.
    return [...issues.values()].sort((a, b) => b.issues.length - a.issues.length || a.line - b.line).slice(0, max);
}

function revisionPrompt(best, issues, p) {
    return [
        `Song plan: ${p.theme} Central image: ${p.central_image}. Hook: "${p.hook_line}".`,
        `Current lyrics (line numbers in parentheses):\n${numbered(best.analysis)}`,
        `Rewrite these lines:`,
        ...issues.map((x) => `(${x.line}) "${x.text}"${x.copies > 1 ? ` [repeated ${x.copies}×; the rewrite replaces every copy]` : ''}\n  - ${x.issues.join('\n  - ')}${x.rhymes?.length ? `\n  - rhymes: ${x.rhymes.join(', ')}` : ''}`),
        `Return one replacement per listed line, using its line number.`,
    ].join('\n\n');
}

/**
 * Apply proposed line rewrites one at a time; keep each only if the symbolic
 * score doesn't drop (a small allowance for lines the critic flagged, since
 * meaning fixes can cost a little form).
 */
export function applyRevisions(text, proposals, issues, brief) {
    let current = text;
    let score = analyzeFor({ lyrics: current, title: brief.title }, brief).score.total;
    const accepted = [];
    const original = analyzeFor({ lyrics: text, title: brief.title }, brief);
    const all = original.sections.flatMap((s) => s.lines);
    for (const prop of proposals) {
        const issue = issues.find((x) => x.line === prop.line);
        const src = all.find((l) => l.index === prop.line);
        if (!issue || !src || !prop.text.trim()) continue;
        const repl = {};
        for (const l of all) if (l.text === src.text) repl[l.index] = prop.text.trim();
        const next = replaceLyricLines(current, repl);
        const s = analyzeFor({ lyrics: next, title: brief.title }, brief).score.total;
        const allowance = issue.issues.some((i) => i.startsWith('editor:')) ? 0.5 : 0;
        if (s >= score - allowance) {
            current = next;
            score = s;
            accepted.push({ line: prop.line, from: src.text, to: prop.text.trim(), score: s });
        }
    }
    return { text: current, accepted };
}

// ---------- shared ----------

function analyzeFor(out, brief) {
    return analyze(out.lyrics, { genre: genreOf(brief), title: brief.title || out.title, targets: brief.targets });
}

function finish(out, brief, meter, extra = {}) {
    // Final score is always against the user's brief (not the planner's own targets).
    const analysis = analyze(out.lyrics, { genre: genreOf(brief), title: brief.title || out.title, targets: brief.targets });
    if (out.analysis?.semantics) {
        analysis.semantics = out.analysis.semantics;
        analysis.critic_score = out.analysis.critic_score;
    }
    return { title: (brief.title || out.title || '').trim(), lyrics: out.lyrics.trim(), analysis, meta: { ...extra, usage: meter.toJSON() } };
}

export const RUNNERS = { v0, v1, v2, v3 };

/** Run a system by name. */
export async function write(system, llm, brief, opts = {}) {
    const fn = RUNNERS[system];
    if (!fn) throw new Error(`unknown system "${system}" (use ${SYSTEMS.join(', ')})`);
    const t0 = Date.now();
    const result = await fn(llm, brief, opts);
    result.meta.system = system;
    result.meta.ms = Date.now() - t0;
    return result;
}
