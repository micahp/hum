// Layers 4–5 that symbols can't see: theme, perspective, imagery, metaphor,
// wordplay, coherence, emotional arc. An LLM reads the lyrics (with line
// numbers matching the analyzer's) and fills these in; `mergeCritique` folds
// them into the analysis JSON so one document describes the whole song.
import { z } from 'zod';

const Score = z.number().int().min(1).max(10);

export const Critique = z.object({
    theme: z.string().describe('The song\'s central subject in a short phrase, e.g. "resilience and self-transformation"'),
    perspective: z.string().describe('Narrative voice, e.g. "first person, addressing an ex"'),
    mood: z.string().describe('One to three words'),
    emotional_arc: z.string().describe('How the feeling moves from start to end, one sentence'),
    scores: z.object({
        imagery: Score.describe('Concrete, specific, sensory images (10) vs abstract statements (1)'),
        coherence: Score.describe('Lines and sections serve one idea; no non-sequiturs'),
        originality: Score.describe('Fresh angle and phrasing; 1 = stock phrases throughout'),
        singability: Score.describe('Natural stresses, open vowels on long notes, no tongue-twisters'),
        hook: Score.describe('How memorable and repeatable the hook/chorus is'),
        emotional_impact: Score,
        genre_fit: Score.describe('Sounds like a real song in the requested genre'),
        clarity: Score.describe('A listener can follow it on first hearing'),
    }),
    devices: z.array(z.object({
        line: z.number().int().describe('Line number as given'),
        device: z.enum(['metaphor', 'simile', 'personification', 'wordplay', 'double_entendre', 'hyperbole', 'imagery', 'callback', 'contrast', 'allusion', 'irony']),
        text: z.string().describe('The words that carry the device'),
    })).describe('Literary devices actually present. Do not invent ones that aren\'t there.'),
    cliches: z.array(z.object({ line: z.number().int(), text: z.string() })).describe('Stock phrases a listener has heard many times'),
    weakest_lines: z.array(z.object({
        line: z.number().int(),
        issue: z.string().describe('What is wrong, specifically'),
        suggestion: z.string().describe('Direction for a fix, not a rewrite'),
    })).describe('Up to 5 lines that most hold the song back, worst first'),
    strengths: z.array(z.string()).describe('Up to 3 things that work'),
});

const SYSTEM = `You are a demanding but fair lyric editor. You read song lyrics and assess them the way a professional songwriter or A&R would.

Judge craft, not taste: a plain-spoken country lyric and a dense rap verse can both score 9. Calibrate: 5 is a competent but forgettable amateur song, 7 is good enough to release, 9–10 is exceptional. Most first drafts from a language model score 4–6 on originality because they lean on stock phrases; say so when it's true.

Line numbers are given in brackets; refer to lines by those numbers. Only report devices that are really present.`;

export function numbered(analysis) {
    return analysis.sections.map((s) => `[${s.name}]\n${s.lines.map((l) => `(${l.index}) ${l.text}`).join('\n')}`).join('\n\n');
}

export async function critique(llm, analysis, { brief = '', genre, meter, effort = 'low' } = {}) {
    const user = [
        brief && `Brief the songwriter was given:\n${brief}`,
        `Genre: ${genre || analysis.genre}`,
        `Lyrics:\n${numbered(analysis)}`,
    ].filter(Boolean).join('\n\n');
    return llm.json(Critique, { system: SYSTEM, user, step: 'critic', effort, maxTokens: 6000, meter });
}

/** 0–100 from the critic's dimension scores. */
export function critiqueScore(c) {
    const s = c.scores;
    const w = { imagery: 1, coherence: 1, originality: 1.5, singability: 1, hook: 1, emotional_impact: 1, genre_fit: 1, clarity: 0.5 };
    let total = 0;
    let wsum = 0;
    for (const [k, v] of Object.entries(w)) { total += (s[k] ?? 5) * v; wsum += v; }
    return Math.round(((total / wsum - 1) / 9) * 1000) / 10;
}

/** Fold the critique into the analysis (semantics layer + per-line devices). */
export function mergeCritique(analysis, c) {
    const byLine = new Map();
    for (const sec of analysis.sections) for (const l of sec.lines) byLine.set(l.index, l);
    for (const d of c.devices) {
        const l = byLine.get(d.line);
        if (l && !l.devices.includes(d.device)) l.devices.push(d.device);
    }
    for (const w of c.weakest_lines) {
        const l = byLine.get(w.line);
        if (l) l.critic_issue = w.issue;
    }
    analysis.semantics = {
        theme: c.theme, perspective: c.perspective, mood: c.mood, emotional_arc: c.emotional_arc,
        scores: c.scores, strengths: c.strengths, cliches: c.cliches, weakest_lines: c.weakest_lines,
    };
    analysis.critic_score = critiqueScore(c);
    return analysis;
}
