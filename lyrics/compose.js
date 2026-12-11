// Pure Computational Linguistics Lyric Composition & Sub-Line Structural Transfer.
// Zero LLM dependency: models composition strictly through phonological log-odds,
// prosodic stress/syllable lattices, and multi-scale lyrical graph constraints.
//
// Systems implemented for controlled comparison:
//   1. `line-random`         Compute-matched K-candidate random whole-line baseline
//   2. `deepbeat`            Malmi et al. (2016) line-level retrieval & ranking baseline
//   3. `subline`             Sub-line prosodic-phrase & phonological-graph composer
//   4. `structural-transfer` Transfers a source verse's sub-line graph skeleton
//                            (syllables, beats, stress contour, internal+terminal rhyme topology)
//                            into an original verse with 0% content-word overlap.
import { analyze, expandScheme, targetFor, computeRaplyzerDensity, tokenize } from './analyze.js';
import { extractStructuralSkeleton } from './graph.js';
import { wordInfo } from './phonetics.js';
import { wordRhyme, vowelSim, THRESHOLDS } from './rhyme.js';
import { profileFor, detectGenre } from './profiles.js';

export const SYSTEMS = ['line-random', 'deepbeat', 'subline', 'structural-transfer'];

const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/** Deterministic Mulberry32 PRNG for reproducible candidate sampling. */
export function mulberry32(seed = 42) {
    let a = seed >>> 0;
    return function rand() {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function hashSeed(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

// Built-in original multi-genre prosodic line & hemistich corpus (zero third-party copyright)
// Structured with rich internal caesurae and diverse phonological rhyme families so offline
// sub-line composition, structural transfer, and web-app songwriting work out of the box.
export const BUILT_IN_CORPUS = [
    // Rhyme family -IH ZH AH N / -AA R K / -EH ZH ER (hip-hop / lyrical)
    'Built a vision in the dark, made the spark my decision',
    'Turned the pressure into treasure, every scar a new revision',
    'Kept precision on the mission, broke the prison of division',
    'No permission for ambition, let the ignition cut collision',
    'Past the static on the station, found patience in rotation',
    'Every fracture in the foundation built a sharper calculation',
    'Cold pavement under streetlights, counting footsteps in the rain',
    'Old notebook full of crossed lines, turning losses into gain',
    'Heavy cadence on the snare drum, let the baseline carry weight',
    'Steady hands upon the wheel now, pushing past the rusted gate',
    'Copper sunrise on the concrete, shadows fading down the block',
    'Every second is a measure, ticking loud upon the clock',
    'Wrote the blueprint in the basement, while the city went to sleep',
    'Every promise that we whispered, became a vow we had to keep',
    'Silver echoes in the hallway, footsteps fading out of sight',
    'Held the lantern in the doorway, cutting corners through the night',
    'Paper tickets in my pocket, waiting by the northbound train',
    'Chasing thunder down the highway, washing dust off windowpanes',
    'Iron bridges over dark streams, carrying cargo to the coast',
    'Quiet voices in the backseat, speaking softly like a ghost',
    'Broken compass on the dashboard, pointing south into the storm',
    'Wrapped my jacket round my shoulders, trying hard to keep it warm',
    'Neon flicker on the corner, painting puddles red and gold',
    'Every chapter has a turning, before the ending can be told',
    'Stacked crates beside the speaker, dusty vinyl on the spin',
    'Tracked beats until the morning, let the second verse begin',
    'Sharp focus in the mirror, breathing steady through the doubt',
    'Hard lessons in the winter, showed me what it was about',
    'From the gravel to the rafters, kept the rhythm in my stride',
    'Through the clamor and the chatter, never let the purpose slide',
    ' crooked fences by the orchard, autumn leaves upon the ground',
    'Wooden benches at the station, not a soul was left around',
    'Porch lantern burning steady, moths are circling in the glow',
    'Coffee cooling on the table, watching midnight traffic flow',
    ' Gritty knuckles on the counter, counting quarters for the fare',
    'City hustle never pauses, smoke is hanging in the air',
    ' crooked letters on the postcard, faded ink from yesterday',
    'Took the detour past the harbor, watched the vessels pull away',
    ' Brass knuckles of the winter, knocking loud against the pane',
    'Glass bottles on the windowsill, catching music from the rain',
    ' Crisp cadence in the pocket, every syllable aligned',
    'Risked comfort for the calling, left the hesitation behind',
    ' Deep roots beneath the sidewalk, cracking stone to reach the sun',
    'Keep moving through the crosswind, till the marathon is won',
    ' Quiet mornings by the river, mist is lifting off the shore',
    ' Tired engines in the alley, humming louder than before',
    ' Bright sparks across the anvil, shaping metal in the heat',
    ' Night marches through the canyon, keeping tempo with our feet',
];

function stressSim(a, b) {
    if (!a && !b) return 1;
    const n = a.length;
    const m = b.length;
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = 0; i <= n; i++) dp[i][0] = i;
    for (let j = 0; j <= m; j++) dp[0][j] = j;
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            dp[i][j] = Math.min(
                dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
            );
        }
    }
    return 1 - dp[n][m] / Math.max(n, m, 1);
}

/**
 * Index a list of raw lines into both whole-line units (for DeepBeat)
 * and sub-line prosodic phrase units (for sub-line graph composition & transfer).
 */
export function buildCompositionPool(rawLines = BUILT_IN_CORPUS) {
    const cleanLines = [...new Set(rawLines.map((l) => String(l).trim()).filter((l) => l.length >= 6))];
    const lines = [];
    const phrases = [];
    const seenPhrases = new Set();

    for (const text of cleanLines) {
        const a = analyze(text, { genre: 'hip-hop' });
        const gLine = a.graph.nodes.lines[0];
        if (!gLine || gLine.syllables < 2) continue;
        const lineWords = a.graph.nodes.words.filter((w) => !w.adlib && w.syllableIds.length);
        if (!lineWords.length) continue;

        const endWord = lineWords.at(-1);
        const endInfo = wordInfo(endWord.norm);
        if (!endInfo) continue;

        const contentWords = new Set(lineWords.filter((w) => !w.isFunction).map((w) => w.norm));
        lines.push({
            text: text.trim(),
            syllables: gLine.syllables,
            beats: gLine.beats,
            stressContour: gLine.stressContour,
            endWord: endWord.norm,
            endInfo,
            contentWords,
            tokens: tokenize(text),
        });

        for (const gp of a.graph.nodes.phrases) {
            const pText = gp.text.trim().replace(/^[,;:\s]+|[,;:\s]+$/g, '');
            const key = pText.toLowerCase();
            if (!pText || gp.syllables < 2 || seenPhrases.has(key)) continue;
            const pWords = gp.wordIds.map((id) => a.graph.nodes.words.find((w) => w.id === id)).filter(Boolean);
            const pEnd = pWords.at(-1);
            const pEndInfo = pEnd ? wordInfo(pEnd.norm) : null;
            if (!pEndInfo) continue;
            seenPhrases.add(key);
            phrases.push({
                text: pText,
                role: gp.indexInLine === 0 ? 'lead' : 'cadence',
                syllables: gp.syllables,
                beats: gp.beats,
                stressContour: gp.stressContour,
                endWord: pEnd.norm,
                endInfo: pEndInfo,
                firstWord: pWords[0]?.norm || '',
                firstIsFunction: Boolean(pWords[0]?.isFunction),
                contentWords: new Set(pWords.filter((w) => !w.isFunction).map((w) => w.norm)),
            });
        }
    }

    // Also synthesize clean sub-line clauses by splitting long single-phrase lines at midpoint content words
    // when a corpus line had <8 syllables or lacked explicit caesurae, ensuring rich sub-line recombinability.
    for (const ln of lines) {
        const sung = ln.tokens.filter((t) => t.info && !t.adlib);
        if (sung.length >= 5) {
            const mid = Math.floor(sung.length / 2);
            for (const slice of [[0, mid, 'lead'], [mid, sung.length, 'cadence']]) {
                const sub = sung.slice(slice[0], slice[1]);
                const pText = ln.text.slice(sub[0].start, sub.at(-1).end).trim().replace(/^[,;:\s]+|[,;:\s]+$/g, '');
                const key = pText.toLowerCase();
                if (!pText || seenPhrases.has(key)) continue;
                const sylCount = sub.reduce((n, t) => n + t.info.syllables.length, 0);
                if (sylCount < 3) continue;
                const endInfo = sub.at(-1).info;
                seenPhrases.add(key);
                phrases.push({
                    text: pText,
                    role: slice[2],
                    syllables: sylCount,
                    beats: sub.filter((t) => !t.info.isFunction).length,
                    stressContour: sub.flatMap((t) => t.info.syllables.map((s) => ((t.info.isFunction && t.info.syllables.length === 1) ? 'x' : s.stress > 0 ? '/' : 'x'))).join(''),
                    endWord: endInfo.word,
                    endInfo,
                    firstWord: sub[0].info.word,
                    firstIsFunction: sub[0].info.isFunction,
                    contentWords: new Set(sub.filter((t) => !t.info.isFunction).map((t) => t.info.word)),
                });
            }
        }
    }

    // Pre-index BOTH whole lines and sub-line phrases by last-stressed vowel so line-level
    // (`deepbeat`) and sub-line (`subline`) systems have identical phonological index access.
    const linesByVowel = new Map();
    for (const ln of lines) {
        const v = ln.endInfo.syllables[ln.endInfo.lastStressed]?.vowel || 'AH';
        if (!linesByVowel.has(v)) linesByVowel.set(v, []);
        linesByVowel.get(v).push(ln);
    }

    const byVowel = new Map();
    for (const p of phrases) {
        const v = p.endInfo.syllables[p.endInfo.lastStressed]?.vowel || 'AH';
        if (!byVowel.has(v)) byVowel.set(v, []);
        byVowel.get(v).push(p);
    }
    for (const p of phrases) {
        const v = p.endInfo.syllables[p.endInfo.lastStressed]?.vowel || 'AH';
        const bucket = byVowel.get(v) || [];
        let found = false;
        const cap = Math.min(bucket.length, 120);
        for (let i = 0; i < cap; i++) {
            const q = bucket[i];
            if (q.endWord !== p.endWord && wordRhyme(p.endInfo, q.endInfo).score >= THRESHOLDS.rhyme) {
                found = true;
                break;
            }
        }
        p.hasPartner = found;
    }

    return { lines, phrases, byVowel, linesByVowel };
}

export function extractKeywords(prompt = '') {
    return new Set(
        (String(prompt).toLowerCase().match(/[a-z']+/g) || [])
            .map((w) => wordInfo(w))
            .filter((i) => i && !i.isFunction && i.word.length > 2)
            .map((i) => i.word),
    );
}

function sampleCandidates(arr, k, rand, filterFn = () => true) {
    const eligible = arr.filter(filterFn);
    if (eligible.length <= k) return eligible;
    const picked = [];
    const used = new Set();
    let guard = 0;
    while (picked.length < k && guard++ < k * 8) {
        const idx = Math.floor(rand() * eligible.length);
        if (!used.has(idx)) {
            used.add(idx);
            picked.push(eligible[idx]);
        }
    }
    return picked;
}

function defaultSectionsForBrief(brief, profile) {
    const names = brief.structure || (profile.chorus ? ['Verse 1', 'Chorus', 'Verse 2', 'Chorus'] : ['Verse 1', 'Verse 2']);
    return names.map((name) => {
        const kind = /chorus|hook|refrain/i.test(name) ? 'chorus' : /bridge/i.test(name) ? 'bridge' : 'verse';
        const lineCount = kind === 'chorus' ? 4 : (brief.linesPerVerse || 4);
        const scheme = targetFor(brief.targets, kind, 'scheme') || profile.scheme || 'AABB';
        const sylSpec = targetFor(brief.targets, kind, 'syllables');
        const targetSyl = Array.isArray(sylSpec)
            ? Math.round((sylSpec[0] + sylSpec[1]) / 2)
            : typeof sylSpec === 'number'
                ? sylSpec
                : Math.round((profile.syllables[0] + profile.syllables[1]) / 2);
        return { name, kind, lineCount, scheme, targetSyl };
    });
}

// ---------- 1. Compute-matched Random Whole-Line Baseline ----------

export function composeLineRandom(brief, { pool = buildCompositionPool(), k = 64, seed } = {}) {
    const t0 = Date.now();
    const genre = brief.genre && profileFor(brief.genre).label !== 'General' ? brief.genre : detectGenre(`${brief.genre || ''} ${brief.prompt || ''}`);
    const profile = profileFor(genre);
    const rand = mulberry32(seed ?? hashSeed(`random:${brief.prompt || ''}:${genre}`));
    const sections = defaultSectionsForBrief(brief, profile);
    const usedTexts = new Set();
    let cachedChorus = null;
    const rendered = [];
    let evaluations = 0;

    for (const sec of sections) {
        if (sec.kind === 'chorus' && cachedChorus) {
            rendered.push(`[${sec.name}]\n${cachedChorus.join('\n')}`);
            continue;
        }
        const secLines = [];
        for (let i = 0; i < sec.lineCount; i++) {
            const cands = sampleCandidates(pool.lines, k, rand, (c) => !usedTexts.has(c.text));
            evaluations += cands.length;
            const chosen = cands.length ? cands[Math.floor(rand() * cands.length)] : pool.lines[i % pool.lines.length];
            usedTexts.add(chosen.text);
            secLines.push(chosen.text);
        }
        if (sec.kind === 'chorus') cachedChorus = secLines;
        rendered.push(`[${sec.name}]\n${secLines.join('\n')}`);
    }

    const lyrics = rendered.join('\n\n');
    const title = brief.title || makeTitle(brief.prompt);
    const analysis = analyze(lyrics, { genre, title, targets: brief.targets, structure: brief.structure });
    return {
        title,
        lyrics,
        analysis,
        meta: { system: 'line-random', k, candidates_evaluated: evaluations, ms: Date.now() - t0 },
    };
}

// ---------- 2. DeepBeat Baseline (Malmi et al. 2016 Line-Level Retrieval & Ranking) ----------

export function composeDeepBeat(brief, { pool = buildCompositionPool(), k = 64, seed } = {}) {
    const t0 = Date.now();
    const genre = brief.genre && profileFor(brief.genre).label !== 'General' ? brief.genre : detectGenre(`${brief.genre || ''} ${brief.prompt || ''}`);
    const profile = profileFor(genre);
    const rand = mulberry32(seed ?? hashSeed(`deepbeat:${brief.prompt || ''}:${genre}`));
    const keywords = extractKeywords(brief.prompt);
    const sections = defaultSectionsForBrief(brief, profile);
    const usedTexts = new Set();
    let cachedChorus = null;
    const rendered = [];
    let evaluations = 0;

    for (const sec of sections) {
        if (sec.kind === 'chorus' && cachedChorus) {
            rendered.push(`[${sec.name}]\n${cachedChorus.join('\n')}`);
            continue;
        }
        const want = expandScheme(sec.scheme, sec.lineCount);
        const chosenObjs = [];

        for (let i = 0; i < sec.lineCount; i++) {
            const partnerIdx = want[i] ? want.findIndex((w, j) => j < i && w === want[i]) : -1;
            const partner = partnerIdx >= 0 ? chosenObjs[partnerIdx] : null;
            const unwantedEnds = want[i]
                ? chosenObjs.filter((_, j) => j < i && want[j] && want[j] !== want[i]).map((o) => o.endInfo)
                : [];

            // Symmetric candidate proposal: up to k/2 rhyme-bucket lines when a scheme partner exists + random sample, capped at k
            const partnerLines = [];
            if (partner && pool.linesByVowel) {
                const pv = partner.endInfo.syllables[partner.endInfo.lastStressed]?.vowel;
                const bucket = (pv && pool.linesByVowel.get(pv)) || [];
                const sampledBucket = sampleCandidates(bucket, Math.ceil(k / 2), rand, (c) => !usedTexts.has(c.text) && c.endWord !== partner.endWord);
                partnerLines.push(...sampledBucket);
            }
            const generalLines = sampleCandidates(pool.lines, k, rand, (c) => !usedTexts.has(c.text));
            const cands = [...new Set([...partnerLines, ...generalLines])].slice(0, k);
            evaluations += cands.length;

            let best = cands[0] || pool.lines[0];
            let bestScore = -Infinity;
            for (const cand of cands) {
                let s = 0;
                // 1. Line-end rhyme score against scheme partner
                if (partner) {
                    if (cand.endWord === partner.endWord) s -= 2.0; // identical word penalty
                    else s += 3.2 * wordRhyme(cand.endInfo, partner.endInfo).score;
                }
                for (const u of unwantedEnds) {
                    if (wordRhyme(cand.endInfo, u).score >= THRESHOLDS.rhyme) s -= 0.8;
                }
                // 2. Malmi et al. Raplyzer line-level vowel density with previous line
                if (chosenObjs.length) {
                    const pairDensity = computeRaplyzerDensity([chosenObjs.at(-1), cand]);
                    s += 0.9 * pairDensity;
                }
                // 3. Whole-line syllable proximity & topic overlap
                s -= 0.18 * Math.abs(cand.syllables - sec.targetSyl);
                for (const kw of keywords) if (cand.contentWords.has(kw)) s += 0.6;

                if (s > bestScore) {
                    bestScore = s;
                    best = cand;
                }
            }
            usedTexts.add(best.text);
            chosenObjs.push(best);
        }
        const secTexts = chosenObjs.map((o) => o.text);
        if (sec.kind === 'chorus') cachedChorus = secTexts;
        rendered.push(`[${sec.name}]\n${secTexts.join('\n')}`);
    }

    const lyrics = rendered.join('\n\n');
    const title = brief.title || makeTitle(brief.prompt);
    const analysis = analyze(lyrics, { genre, title, targets: brief.targets, structure: brief.structure });
    return {
        title,
        lyrics,
        analysis,
        meta: { system: 'deepbeat', k, candidates_evaluated: evaluations, ms: Date.now() - t0 },
    };
}

// ---------- 3. Sub-Line Prosodic & Phonological Graph Composer ----------

export function composeSubLine(brief, { pool = buildCompositionPool(), k = 64, seed } = {}) {
    const t0 = Date.now();
    const genre = brief.genre && profileFor(brief.genre).label !== 'General' ? brief.genre : detectGenre(`${brief.genre || ''} ${brief.prompt || ''}`);
    const profile = profileFor(genre);
    const rand = mulberry32(seed ?? hashSeed(`subline:${brief.prompt || ''}:${genre}`));
    const keywords = extractKeywords(brief.prompt);
    const sections = defaultSectionsForBrief(brief, profile);

    const usedPhrases = new Set();
    let cachedChorus = null;
    const rendered = [];
    let evaluations = 0;

    // Pre-bucket phrases by stressed vowel for fast rhyme-aware candidate proposal within compute budget
    for (const sec of sections) {
        if (sec.kind === 'chorus' && cachedChorus) {
            rendered.push(`[${sec.name}]\n${cachedChorus.join('\n')}`);
            continue;
        }
        const want = expandScheme(sec.scheme, sec.lineCount);
        const builtLines = [];
        const wantInternal = profile.internal[1] >= 0.6 || genre === 'hip-hop';

        for (let i = 0; i < sec.lineCount; i++) {
            const partnerIdx = want[i] ? want.findIndex((w, j) => j < i && w === want[i]) : -1;
            const partner = partnerIdx >= 0 ? builtLines[partnerIdx] : null;
            const prevLine = i > 0 ? builtLines[i - 1] : null;
            const unwantedEnds = want[i]
                ? builtLines.filter((_, j) => j < i && want[j] && want[j] !== want[i]).map((o) => o.endInfo)
                : [];

            // Strict compute matching: slotK = round(sqrt(k)) so slotK × slotK ≈ k total pair evaluations per line!
            const slotK = Math.max(4, Math.round(Math.sqrt(k)));
            const leadCands = sampleCandidates(pool.phrases, slotK, rand, (p) => !usedPhrases.has(p.text));
            const partnerRhyming = [];
            if (partner && pool.byVowel) {
                const pv = partner.endInfo.syllables[partner.endInfo.lastStressed]?.vowel;
                const bucket = (pv && pool.byVowel.get(pv)) || [];
                const sampledBucket = sampleCandidates(bucket, Math.ceil(slotK / 2), rand, (p) => !usedPhrases.has(p.text) && p.endWord !== partner.endInfo.word);
                partnerRhyming.push(...sampledBucket);
            }
            const cadenceSample = sampleCandidates(pool.phrases, slotK, rand, (p) => !usedPhrases.has(p.text));
            const cadenceCands = [...new Set([...partnerRhyming, ...cadenceSample])].slice(0, slotK);

            let bestPair = null;
            let bestScore = -Infinity;

            for (const p1 of leadCands) {
                for (const p2 of cadenceCands) {
                    if (p1.text === p2.text || p1.endWord === p2.endWord) continue;
                    evaluations++;
                    const totalSyl = p1.syllables + p2.syllables;
                    let s = 0;

                    // 1. Exact & tight syllable target control via sub-line phrase combination
                    const sylDiff = Math.abs(totalSyl - sec.targetSyl);
                    s -= sylDiff === 0 ? -1.4 : (0.55 * sylDiff);

                    // 2. Terminal rhyme scheme satisfaction on phrase 2
                    if (partner) {
                        const rTerm = wordRhyme(p2.endInfo, partner.endInfo);
                        s += rTerm.score >= THRESHOLDS.rhyme ? (3.8 + rTerm.score) : (-1.8 + rTerm.score);
                    } else if (p2.hasPartner) {
                        // Prefer p2 ending on an open/fertile rhyme family present elsewhere in pool
                        s += 1.2;
                    }
                    for (const u of unwantedEnds) {
                        if (wordRhyme(p2.endInfo, u).score >= THRESHOLDS.rhyme) s -= 1.2;
                    }

                    // 3. Sub-line internal caesura-to-terminal & cross-bar caesura-to-caesura rhyme edges!
                    const rIntra = wordRhyme(p1.endInfo, p2.endInfo);
                    const rCrossCaesura = prevLine ? wordRhyme(p1.endInfo, prevLine.leadEndInfo) : { score: 0 };
                    if (wantInternal) {
                        if (rIntra.score >= THRESHOLDS.rhyme) s += 2.2 * rIntra.score;
                        if (rCrossCaesura.score >= THRESHOLDS.rhyme) s += 1.8 * rCrossCaesura.score;
                    } else if (rIntra.score >= THRESHOLDS.perfect) {
                        // Light genres don't want heavy internal rhyme in every bar
                        s -= 0.4;
                    }

                    // 4. Sub-line metrical parallelism (isomorphic stress contour across hemistichs)
                    if (Math.abs(p1.syllables - p2.syllables) <= 1) {
                        s += 0.85 * stressSim(p1.stressContour, p2.stressContour);
                    }

                    // 5. Discourse & lexical cohesion (penalize shared content words within the same line)
                    let sharedContent = 0;
                    for (const cw of p1.contentWords) if (p2.contentWords.has(cw)) sharedContent++;
                    s -= 1.5 * sharedContent;
                    if (p1.role === 'lead') s += 0.25;
                    if (p2.role === 'cadence' || p2.firstIsFunction) s += 0.25;
                    for (const kw of keywords) {
                        if (p1.contentWords.has(kw) || p2.contentWords.has(kw)) s += 0.55;
                    }

                    // Include title hook in chorus line 0 if provided
                    if (sec.kind === 'chorus' && i === 0 && brief.title) {
                        const tLow = brief.title.toLowerCase();
                        if (p1.text.toLowerCase().includes(tLow) || p2.text.toLowerCase().includes(tLow)) s += 2.5;
                    }

                    if (s > bestScore) {
                        bestScore = s;
                        bestPair = [p1, p2];
                    }
                }
            }

            if (!bestPair) {
                const fb = pool.lines[i % pool.lines.length];
                builtLines.push({ text: fb.text, leadEndInfo: fb.endInfo, endInfo: fb.endInfo });
                continue;
            }
            const [c1, c2] = bestPair;
            usedPhrases.add(c1.text);
            usedPhrases.add(c2.text);
            const joined = `${capitalizeFirst(c1.text)}, ${lowerUnlessI(c2.text)}`;
            builtLines.push({
                text: joined,
                leadEndInfo: c1.endInfo,
                endInfo: c2.endInfo,
            });
        }

        const secTexts = builtLines.map((b) => b.text);
        if (sec.kind === 'chorus') cachedChorus = secTexts;
        rendered.push(`[${sec.name}]\n${secTexts.join('\n')}`);
    }

    const lyrics = rendered.join('\n\n');
    const title = brief.title || makeTitle(brief.prompt);
    const analysis = analyze(lyrics, { genre, title, targets: brief.targets, structure: brief.structure });
    return {
        title,
        lyrics,
        analysis,
        meta: { system: 'subline', k, candidates_evaluated: evaluations, ms: Date.now() - t0 },
    };
}

// ---------- 4. Structural Transfer without Lyrical Imitation ----------

/**
 * Extract the sub-line lyrical graph skeleton from `sourceLyrics` and compose
 * a brand-new verse from `pool` that matches every phrase slot's syllable count,
 * beat count, stress contour, and topological rhyme-class graph (`R0, R1, ...`)
 * while strictly prohibiting ANY content word from `sourceLyrics` (0% lexical imitation).
 */
export function transferStructure(sourceLyrics, {
    pool = buildCompositionPool(),
    prompt = '',
    genre = 'hip-hop',
    seed,
} = {}) {
    const t0 = Date.now();
    const sourceAnalysis = analyze(sourceLyrics, { genre });
    const skeleton = extractStructuralSkeleton(sourceAnalysis.graph);
    const keywords = extractKeywords(prompt);
    const rand = mulberry32(seed ?? hashSeed(`transfer:${sourceLyrics}:${prompt}`));

    // Build strict lexical firewall: ban ALL content words (and all end-words) from sourceLyrics!
    const bannedWords = new Set();
    for (const w of sourceAnalysis.graph.nodes.words) {
        if (!w.isFunction || w.norm.length > 3) bannedWords.add(w.norm);
        const line = sourceAnalysis.graph.nodes.lines[w.lineIndex];
        if (line && w.syllableIds.includes(line.endSyllableId)) bannedWords.add(w.norm);
    }

    const safePhrases = pool.phrases.filter((p) => {
        if (bannedWords.has(p.endWord)) return false;
        for (const cw of p.contentWords) if (bannedWords.has(cw)) return false;
        return true;
    });

    if (safePhrases.length < skeleton.phraseCount) {
        throw new Error(`Structural transfer pool has only ${safePhrases.length} lexically disjoint phrases for ${skeleton.phraseCount} slots`);
    }

    // Group phrases into phonetic rhyme clusters (stratified sample if corpus > 900 phrases for O(N) speed)
    const clusterInput = safePhrases.length > 900
        ? sampleCandidates(safePhrases, 900, rand)
        : safePhrases;
    const clusters = [];
    for (const p of clusterInput) {
        let hit = null;
        for (const cl of clusters) {
            if (cl.endWords.has(p.endWord)) continue;
            const sim = wordRhyme(p.endInfo, cl.anchor).score;
            if (sim >= THRESHOLDS.rhyme) { hit = cl; break; }
        }
        if (hit) {
            hit.members.push(p);
            hit.endWords.add(p.endWord);
        } else {
            clusters.push({ anchor: p.endInfo, members: [p], endWords: new Set([p.endWord]) });
        }
    }
    clusters.sort((a, b) => b.members.length - a.members.length);

    // Count required slots per abstract rhyme class Rk in the source skeleton
    const classSlotNeed = new Map();
    for (const ln of skeleton.lines) {
        for (const ps of ln.phrases) {
            if (ps.rhymeClass) classSlotNeed.set(ps.rhymeClass, (classSlotNeed.get(ps.rhymeClass) || 0) + 1);
        }
    }

    // Assign each abstract class Rk to a distinct phonological cluster that best fits the slot syllable targets
    const classToCluster = new Map();
    const usedClusters = new Set();
    const sortedClasses = [...classSlotNeed.entries()].sort((a, b) => b[1] - a[1]);

    for (const [rClass, need] of sortedClasses) {
        const targetSyls = [];
        for (const ln of skeleton.lines) {
            for (const ps of ln.phrases) if (ps.rhymeClass === rClass) targetSyls.push(ps.targetSyllables);
        }
        const meanTargetSyl = targetSyls.reduce((a, b) => a + b, 0) / targetSyls.length;

        let bestCl = null;
        let bestClScore = -Infinity;
        for (let ci = 0; ci < clusters.length; ci++) {
            if (usedClusters.has(ci)) continue;
            const cl = clusters[ci];
            if (cl.endWords.size < need) continue;
            const avgSylDiff = cl.members.reduce((s, m) => s + Math.abs(m.syllables - meanTargetSyl), 0) / cl.members.length;
            const sc = cl.endWords.size * 0.4 - avgSylDiff + rand() * 0.05;
            if (sc > bestClScore) {
                bestClScore = sc;
                bestCl = ci;
            }
        }
        if (bestCl !== null) {
            usedClusters.add(bestCl);
            classToCluster.set(rClass, clusters[bestCl]);
        }
    }

    const usedPhraseTexts = new Set();
    const usedEndWordsPerClass = new Map();

    const outLines = skeleton.lines.map((ln) => {
        const realizedPhrases = ln.phrases.map((ps, pi) => {
            let candidates = safePhrases.filter((p) => !usedPhraseTexts.has(p.text));
            if (ps.rhymeClass && classToCluster.has(ps.rhymeClass)) {
                const cl = classToCluster.get(ps.rhymeClass);
                const usedEnds = usedEndWordsPerClass.get(ps.rhymeClass) || new Set();
                const inCluster = cl.members.filter((p) => !usedPhraseTexts.has(p.text) && !usedEnds.has(p.endWord));
                if (inCluster.length) candidates = inCluster;
            } else if (!ps.rhymeClass) {
                // Non-rhyming slot: avoid accidentally colliding with active rhyme class clusters
                const activeAnchors = [...classToCluster.values()].map((c) => c.anchor);
                const nonColliding = candidates.filter((p) => activeAnchors.every((a) => wordRhyme(p.endInfo, a).score < THRESHOLDS.rhyme));
                if (nonColliding.length) candidates = nonColliding;
            }

            let bestP = candidates[0] || safePhrases[0];
            let bestSc = -Infinity;
            for (const cand of candidates) {
                let sc = 0;
                sc -= 1.4 * Math.abs(cand.syllables - ps.targetSyllables);
                sc -= 0.7 * Math.abs(cand.beats - ps.targetBeats);
                sc += 1.5 * stressSim(cand.stressContour, ps.stressContour);
                if ((pi === 0 && cand.role === 'lead') || (pi > 0 && cand.role === 'cadence')) sc += 0.3;
                for (const kw of keywords) if (cand.contentWords.has(kw)) sc += 0.8;
                sc += rand() * 0.02;
                if (sc > bestSc) {
                    bestSc = sc;
                    bestP = cand;
                }
            }

            usedPhraseTexts.add(bestP.text);
            if (ps.rhymeClass) {
                if (!usedEndWordsPerClass.has(ps.rhymeClass)) usedEndWordsPerClass.set(ps.rhymeClass, new Set());
                usedEndWordsPerClass.get(ps.rhymeClass).add(bestP.endWord);
            }
            return bestP;
        });

        return realizedPhrases.map((p, idx) => (idx === 0 ? capitalizeFirst(p.text) : lowerUnlessI(p.text))).join(', ');
    });

    const lyrics = outLines.join('\n');
    const targetAnalysis = analyze(lyrics, { genre });
    const fidelity = evaluateStructuralFidelity(skeleton, sourceAnalysis.graph, targetAnalysis.graph);

    return {
        lyrics,
        skeleton,
        sourceAnalysis,
        analysis: targetAnalysis,
        fidelity,
        meta: { system: 'structural-transfer', ms: Date.now() - t0 },
    };
}

/**
 * Quantify how faithfully `targetGraph` reproduces `skeleton` (from `sourceGraph`)
 * while verifying zero lexical content-word overlap (`content_word_overlap === 0`).
 */
export function evaluateStructuralFidelity(skeleton, sourceGraph, targetGraph) {
    const srcContent = new Set(sourceGraph.nodes.words.filter((w) => !w.isFunction && !w.adlib).map((w) => w.norm));
    const tgtWords = targetGraph.nodes.words.filter((w) => !w.isFunction && !w.adlib);
    const sharedWords = [...new Set(tgtWords.filter((w) => srcContent.has(w.norm)).map((w) => w.norm))];
    const overlapRate = tgtWords.length ? sharedWords.length / new Set(tgtWords.map((w) => w.norm)).size : 0;

    // 1. Line & Sub-line Phrase count & syllable/beat/stress alignment
    let totalSlots = 0;
    let sylDiffSum = 0;
    let exactSylSlots = 0;
    let withinOneSylSlots = 0;
    let beatMatchSlots = 0;
    let stressSimSum = 0;

    // Map each skeleton slot (lineIdx, phraseIdx) to the realized target phrase (or line end fallback)
    const slotEndInfo = new Map();
    for (const lnSpec of skeleton.lines) {
        const tgtLine = targetGraph.nodes.lines[lnSpec.lineIndex];
        const tgtPhrases = tgtLine
            ? tgtLine.phraseIds.map((id) => targetGraph.nodes.phrases.find((p) => p.id === id)).filter(Boolean)
            : [];

        lnSpec.phrases.forEach((ps, pi) => {
            totalSlots++;
            const tp = tgtPhrases[pi] || tgtPhrases.at(-1);
            if (!tp) {
                sylDiffSum += ps.targetSyllables;
                return;
            }
            const diff = Math.abs(tp.syllables - ps.targetSyllables);
            sylDiffSum += diff;
            if (diff === 0) exactSylSlots++;
            if (diff <= 1) withinOneSylSlots++;
            if (Math.abs(tp.beats - ps.targetBeats) <= 1) beatMatchSlots++;
            stressSimSum += stressSim(tp.stressContour, ps.stressContour);

            const endWordId = tp.wordIds.at(-1);
            const endW = targetGraph.nodes.words.find((w) => w.id === endWordId);
            if (endW) slotEndInfo.set(`${lnSpec.lineIndex}:${pi}`, wordInfo(endW.norm));
        });
    }

    // 2. Sub-line Rhyme Topology F1 across all phrase-slot pairs
    const allSlotKeys = [];
    for (const ln of skeleton.lines) {
        ln.phrases.forEach((ps, pi) => allSlotKeys.push({ key: `${ln.lineIndex}:${pi}`, cls: ps.rhymeClass }));
    }

    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (let i = 0; i < allSlotKeys.length; i++) {
        for (let j = i + 1; j < allSlotKeys.length; j++) {
            const wantRhyme = Boolean(allSlotKeys[i].cls && allSlotKeys[i].cls === allSlotKeys[j].cls);
            const infoA = slotEndInfo.get(allSlotKeys[i].key);
            const infoB = slotEndInfo.get(allSlotKeys[j].key);
            const gotRhyme = Boolean(infoA && infoB && infoA.word !== infoB.word && wordRhyme(infoA, infoB).score >= THRESHOLDS.rhyme);
            if (wantRhyme && gotRhyme) tp++;
            else if (wantRhyme && !gotRhyme) fn++;
            else if (!wantRhyme && gotRhyme) fp++;
        }
    }
    const precision = tp + fp ? tp / (tp + fp) : 1;
    const recall = tp + fn ? tp / (tp + fn) : 1;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;

    return {
        slots: totalSlots,
        exact_syllable_rate: round(totalSlots ? exactSylSlots / totalSlots : 0),
        within_1_syllable_rate: round(totalSlots ? withinOneSylSlots / totalSlots : 0),
        mean_syllable_mae: round(totalSlots ? sylDiffSum / totalSlots : 0),
        beat_alignment_rate: round(totalSlots ? beatMatchSlots / totalSlots : 0),
        stress_contour_similarity: round(totalSlots ? stressSimSum / totalSlots : 0),
        rhyme_topology_precision: round(precision),
        rhyme_topology_recall: round(recall),
        rhyme_topology_f1: round(f1),
        content_word_overlap: round(overlapRate, 4),
        shared_content_words: sharedWords,
    };
}

function capitalizeFirst(s) {
    return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function lowerUnlessI(s) {
    if (!s) return s;
    if (/^I(\b|')/.test(s)) return s;
    return s[0].toLowerCase() + s.slice(1);
}

function makeTitle(prompt = '') {
    const kws = [...extractKeywords(prompt)].slice(0, 3);
    if (!kws.length) return 'Subline Study';
    return kws.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

export function compose(system, brief, opts = {}) {
    if (system === 'line-random') return composeLineRandom(brief, opts);
    if (system === 'deepbeat') return composeDeepBeat(brief, opts);
    if (system === 'subline') return composeSubLine(brief, opts);
    if (system === 'structural-transfer') {
        if (!brief.sourceLyrics) throw new Error('structural-transfer requires brief.sourceLyrics');
        return transferStructure(brief.sourceLyrics, { ...opts, prompt: brief.prompt, genre: brief.genre });
    }
    throw new Error(`Unknown computational composition system "${system}" (expected ${SYSTEMS.join(', ')})`);
}
