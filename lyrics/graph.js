// Multi-Scale Sub-Line Lyrical Graph:
// Represents lyrics across six interconnected linguistic and prosodic scales
// rather than treating lines as atomic strings (extending beyond DeepBeat):
//
//   1. Phonemes   (`p:<idx>`)          ARPAbet symbol, onset/nucleus/coda role, stress
//   2. Syllables  (`s:<idx>`)          onset, vowel, coda, within-word tail, cross-word tail, beat slot
//   3. Words      (`w:<line>:<tok>`)   orthography, char span, phones, source, lexical stress, frequency
//   4. Phrases    (`ph:<line>:<k>`)    sub-line prosodic phrases (caesura / hemistich units)
//   5. Lines      (`l:<line>`)         metrical bar container, phrase sequence, end-rhyme anchor
//   6. Sections   (`sec:<sec>`)        structural grouping, long-range rhyme chains
//
// Connected by typed relational edges:
//   - `phonetic_rhyme`    (syllable <-> syllable, graded score + Hirjee-Brown logOdds)
//   - `compound_rhyme`    (multi-syllable span <-> multi-syllable span, including cross-word mosaic rhymes)
//   - `assonance`         (stressed vowel echo across distinct codas)
//   - `alliteration`      (shared content-word onset consonant chain within phrase/line)
//   - `metrical_parallel` (sub-line phrase <-> sub-line phrase sharing stress-beat cadence)
//   - `lexical_echo`      (anaphora / epistrophe / refrain repetition, separated from phonetic rhyme)
import { unitScore, syllableLogOdds, THRESHOLDS } from './rhyme.js';

const CLAUSE_BREAK_WORDS = new Set([
    'and', 'but', 'or', 'so', 'yet', 'while', 'when', 'where', 'if', 'though',
    'cause', 'cuz', 'because', 'until', 'til', 'every', 'made', 'turned', 'left',
]);

const PUNCT_CAESURA_RE = /[,;:—–/!?]|\.\s/;
const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/**
 * Segment a tokenized line into sub-line prosodic phrases (hemistichs / clauses).
 * Uses explicit punctuation caesurae first; for unpunctuated long bars (>= 8 syllables,
 * >= 4 stressed beats), splits near the mid-bar metrical boundary at clause starters
 * or internal rhyme anchors.
 */
export function segmentLineIntoPhrases(lineText, sungTokens, { internalAnchorTokenIndices = new Set() } = {}) {
    if (!sungTokens.length) return [];
    const splitsAfter = new Set();

    // 1. Explicit punctuation / caesura between adjacent tokens
    for (let i = 0; i < sungTokens.length - 1; i++) {
        const between = lineText.slice(sungTokens[i].end, sungTokens[i + 1].start);
        if (PUNCT_CAESURA_RE.test(between)) {
            splitsAfter.add(i);
        }
    }

    // 2. Unpunctuated long bars: prosodic midpoint split at internal anchor or clause boundary
    const totalSyl = sungTokens.reduce((n, t) => n + t.info.syllables.length, 0);
    if (splitsAfter.size === 0 && totalSyl >= 8 && sungTokens.length >= 4) {
        let cumSyl = 0;
        let bestIdx = -1;
        let bestScore = -Infinity;
        for (let i = 0; i < sungTokens.length - 1; i++) {
            cumSyl += sungTokens[i].info.syllables.length;
            const remSyl = totalSyl - cumSyl;
            if (cumSyl < 3 || remSyl < 3) continue;
            const balance = 1 - Math.abs(cumSyl - totalSyl / 2) / (totalSyl / 2);
            const nextWord = sungTokens[i + 1].info.word.replace(/'.*$/, '');
            const curIsContent = !sungTokens[i].info.isFunction;
            let score = balance;
            if (internalAnchorTokenIndices.has(i)) score += 0.9;
            if (curIsContent && CLAUSE_BREAK_WORDS.has(nextWord)) score += 0.65;
            else if (curIsContent && sungTokens[i + 1].info.isFunction) score += 0.25;
            if (score > bestScore) {
                bestScore = score;
                bestIdx = i;
            }
        }
        if (bestIdx >= 0 && bestScore >= 0.85) splitsAfter.add(bestIdx);
    }

    const groups = [];
    let cur = [];
    for (let i = 0; i < sungTokens.length; i++) {
        cur.push({ token: sungTokens[i], sungIdx: i });
        if (splitsAfter.has(i)) {
            groups.push(cur);
            cur = [];
        }
    }
    if (cur.length) groups.push(cur);
    return groups;
}

function stressEditSimilarity(a, b) {
    if (!a.length && !b.length) return 1;
    const n = a.length;
    const m = b.length;
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = 0; i <= n; i++) dp[i][0] = i;
    for (let j = 0; j <= m; j++) dp[0][j] = j;
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            dp[i][j] = Math.min(dp[i - 1][j - 1] + cost, dp[i - 1][j] + 1, dp[i][j - 1] + 1);
        }
    }
    return 1 - dp[n][m] / Math.max(n, m, 1);
}

/**
 * Construct the 6-scale sub-line lyrical graph from parsed sections and tokenized lines.
 * Preserves every phoneme, syllable onset/nucleus/coda/tail, word offset, sub-line
 * prosodic phrase, and typed relational edge with stable node identifiers.
 */
export function buildLyricalGraph(sections, parsedLines, { model = 'learned', space = 'cmudict' } = {}) {
    const phonemes = [];
    const syllables = [];
    const words = [];
    const phrases = [];
    const lines = [];
    const sectionNodes = sections.map((s, si) => ({
        id: `sec:${si}`,
        index: si,
        name: s.name,
        kind: s.kind,
        lineIds: [],
    }));

    // Pass 1: Build word, syllable, and phoneme nodes per line
    const lineWordLists = [];
    for (const pl of parsedLines) {
        const lineId = `l:${pl.index}`;
        sectionNodes[pl.section].lineIds.push(lineId);

        const sungEntries = [];
        const lineWordIds = [];
        const lineSyllableIds = [];

        pl.tokens.forEach((tok, ti) => {
            const wordId = `w:${pl.index}:${ti}`;
            const sylIds = [];

            if (tok.info && !tok.adlib) {
                const nSyl = tok.info.syllables.length;
                tok.info.syllables.forEach((syl, ksi) => {
                    const sylIdx = syllables.length;
                    const sylId = `s:${sylIdx}`;
                    const pIds = [];

                    for (const c of syl.onset) {
                        const pid = `p:${phonemes.length}`;
                        phonemes.push({ id: pid, syllableId: sylId, wordId, symbol: c, base: c, role: 'onset', stress: null });
                        pIds.push(pid);
                    }
                    {
                        const pid = `p:${phonemes.length}`;
                        phonemes.push({ id: pid, syllableId: sylId, wordId, symbol: `${syl.vowel}${syl.stress}`, base: syl.vowel, role: 'nucleus', stress: syl.stress });
                        pIds.push(pid);
                    }
                    for (const c of syl.coda) {
                        const pid = `p:${phonemes.length}`;
                        phonemes.push({ id: pid, syllableId: sylId, wordId, symbol: c, base: c, role: 'coda', stress: null });
                        pIds.push(pid);
                    }

                    // Effective stress: monosyllabic function words are unstressed in prosodic flow unless line-final
                    const effectiveStress = tok.info.isFunction && nSyl === 1 ? 0 : (nSyl === 1 ? 1 : syl.stress);

                    syllables.push({
                        id: sylId,
                        index: sylIdx,
                        lineIndex: pl.index,
                        sectionIndex: pl.section,
                        lineId,
                        phraseId: null, // assigned after phrase segmentation
                        wordId,
                        wordNorm: tok.info.word,
                        wordText: tok.text,
                        indexInWord: ksi,
                        isWordStart: ksi === 0,
                        isWordEnd: ksi === nSyl - 1,
                        isPhraseEnd: false,
                        isLineEnd: false,
                        isContent: !tok.info.isFunction,
                        onset: [...syl.onset],
                        vowel: syl.vowel,
                        lexicalStress: syl.stress,
                        stress: effectiveStress,
                        coda: [...syl.coda],
                        tail: [...syl.tail],
                        crossWordTail: [...syl.tail],
                        phonemeIds: pIds,
                        beatPhase: 0,
                    });
                    sylIds.push(sylId);
                    lineSyllableIds.push(sylId);
                });
            }

            const lastStressedId = (tok.info && !tok.adlib && sylIds.length)
                ? sylIds[Math.min(sylIds.length - 1, Math.max(0, tok.info.lastStressed))]
                : null;

            const wordNode = {
                id: wordId,
                lineId,
                phraseId: null,
                lineIndex: pl.index,
                tokenIndex: ti,
                text: tok.text,
                norm: tok.info?.word || tok.text.toLowerCase(),
                start: tok.start,
                end: tok.end,
                adlib: Boolean(tok.adlib),
                source: tok.info?.source || null,
                phones: tok.info ? [...tok.info.phones] : [],
                variantsCount: tok.info ? tok.info.variants.length : 0,
                isFunction: tok.info ? tok.info.isFunction : false,
                rank: tok.info?.rank ?? null,
                syllableIds: sylIds,
                lastStressedSyllableId: lastStressedId,
                family: tok.family || null,
            };
            words.push(wordNode);
            lineWordIds.push(wordId);
            if (tok.info && !tok.adlib && sylIds.length) {
                sungEntries.push({ tok, ti, wordNode });
            }
        });

        // Compute cross-word intervocalic tails & normalized metrical beat phase [0, 1) across the line
        const lineSylNodes = lineSyllableIds.map((id) => syllables[Number(id.slice(2))]);
        lineSylNodes.forEach((sn, idx) => {
            sn.beatPhase = lineSylNodes.length ? round(idx / lineSylNodes.length, 3) : 0;
            const next = lineSylNodes[idx + 1];
            if (!next) {
                sn.isLineEnd = true;
                sn.crossWordTail = [...sn.coda];
            } else if (sn.isWordEnd) {
                sn.crossWordTail = [...sn.coda, ...next.onset];
            }
        });

        lineWordLists.push({ pl, lineId, lineWordIds, lineSyllableIds, lineSylNodes, sungEntries });
    }

    // Pass 2: Detect syllable-level phonetic rhyme edges (within line + across lines in a 6-line window)
    const edges = [];
    const wordById = new Map(words.map((w) => [w.id, w]));
    const internalAnchorTokensByLine = new Map();

    // Candidate anchor syllables: last-stressed syllable of every content word + every line-ending word
    const anchorSyls = [];
    for (const lw of lineWordLists) {
        lw.sungEntries.forEach(({ wordNode }, idx) => {
            const isLineEndWord = idx === lw.sungEntries.length - 1;
            if (!wordNode.isFunction || isLineEndWord) {
                if (wordNode.lastStressedSyllableId) {
                    const sNode = syllables[Number(wordNode.lastStressedSyllableId.slice(2))];
                    anchorSyls.push({ sNode, wordNode, sungIdx: idx, isLineEndWord });
                }
            }
        });
    }

    for (let i = 0; i < anchorSyls.length; i++) {
        const A = anchorSyls[i];
        for (let j = i + 1; j < anchorSyls.length; j++) {
            const B = anchorSyls[j];
            const lineDist = B.sNode.lineIndex - A.sNode.lineIndex;
            if (lineDist > 6) break;
            if (A.wordNode.norm === B.wordNode.norm) continue;

            // Compare rhyme tails from each word's lastStressed syllable to word end
            const tailIdsA = A.wordNode.syllableIds.slice(A.sNode.indexInWord);
            const tailIdsB = B.wordNode.syllableIds.slice(B.sNode.indexInWord);
            const ta = tailIdsA.map((id) => syllables[Number(id.slice(2))]);
            const tb = tailIdsB.map((id) => syllables[Number(id.slice(2))]);
            const len = Math.max(ta.length, tb.length);
            let sumScore = 0;
            let sumLO = 0;
            for (let k = 1; k <= len; k++) {
                const xa = ta[ta.length - k];
                const xb = tb[tb.length - k];
                sumScore += xa && xb ? unitScore(xa, xb, { final: k === 1, model, space }) : 0.3;
                sumLO += xa && xb ? syllableLogOdds(xa, xb, { space }) : -1.5;
            }
            let score = sumScore / len;
            const exact = ta.length === tb.length && ta.every((u, idx) => u.vowel === tb[idx].vowel && u.tail.join(' ') === tb[idx].tail.join(' '));
            if (!exact) score *= 0.95;
            const identity = exact && A.sNode.onset.join(' ') === B.sNode.onset.join(' ');
            if (identity) score -= 0.3;
            score = round(Math.max(0, score), 3);

            const bothTerminal = A.isLineEndWord && B.isLineEndWord;
            const minNeed = bothTerminal ? THRESHOLDS.rhyme : (lineDist <= 2 ? THRESHOLDS.near : THRESHOLDS.perfect);

            if (score >= minNeed && !identity) {
                const kind = score >= THRESHOLDS.perfect ? 'perfect' : score >= THRESHOLDS.near ? 'near' : 'slant';
                const position = bothTerminal
                    ? 'terminal'
                    : lineDist === 0
                        ? 'internal_same_line'
                        : 'internal_cross_line';

                edges.push({
                    type: 'phonetic_rhyme',
                    from: A.sNode.id,
                    to: B.sNode.id,
                    fromWord: A.wordNode.id,
                    toWord: B.wordNode.id,
                    lineDistance: lineDist,
                    position,
                    kind,
                    score,
                    logOdds: round(sumLO / len, 3),
                });

                if (!A.isLineEndWord && lineDist <= 1) {
                    if (!internalAnchorTokensByLine.has(A.sNode.lineIndex)) internalAnchorTokensByLine.set(A.sNode.lineIndex, new Set());
                    internalAnchorTokensByLine.get(A.sNode.lineIndex).add(A.sungIdx);
                }
                if (!B.isLineEndWord && lineDist <= 1) {
                    if (!internalAnchorTokensByLine.has(B.sNode.lineIndex)) internalAnchorTokensByLine.set(B.sNode.lineIndex, new Set());
                    internalAnchorTokensByLine.get(B.sNode.lineIndex).add(B.sungIdx);
                }
            } else if (lineDist <= 1 && A.sNode.vowel === B.sNode.vowel && score >= THRESHOLDS.assonance) {
                edges.push({
                    type: 'assonance',
                    from: A.sNode.id,
                    to: B.sNode.id,
                    vowel: A.sNode.vowel,
                    lineDistance: lineDist,
                    score,
                });
            }
        }
    }

    // Pass 3: Segment lines into sub-line prosodic phrases (informed by punctuation + internal rhyme anchors)
    for (const lw of lineWordLists) {
        const { pl, lineId, lineWordIds, lineSyllableIds, lineSylNodes, sungEntries } = lw;
        const anchorSet = internalAnchorTokensByLine.get(pl.index) || new Set();
        const rawGroups = segmentLineIntoPhrases(pl.text, sungEntries.map((e) => e.tok), { internalAnchorTokenIndices: anchorSet });
        const linePhraseIds = [];

        rawGroups.forEach((grp, pi) => {
            const phraseId = `ph:${pl.index}:${pi}`;
            const pWordNodes = grp.map((g) => sungEntries[g.sungIdx].wordNode);
            const pWordIds = pWordNodes.map((w) => w.id);
            const pSylIds = pWordNodes.flatMap((w) => w.syllableIds);
            const pSylNodes = pSylIds.map((id) => syllables[Number(id.slice(2))]);
            for (const w of pWordNodes) w.phraseId = phraseId;
            for (const sn of pSylNodes) sn.phraseId = phraseId;
            if (pSylNodes.length) pSylNodes.at(-1).isPhraseEnd = true;

            const firstTok = grp[0].token;
            const lastTok = grp.at(-1).token;
            const stressSeq = pSylNodes.map((sn) => (sn.stress > 0 ? '/' : 'x')).join('');
            const beats = pSylNodes.filter((sn) => sn.stress > 0).length;
            const anchorSyl = [...pSylNodes].reverse().find((sn) => sn.stress > 0) || pSylNodes.at(-1) || null;

            phrases.push({
                id: phraseId,
                lineId,
                lineIndex: pl.index,
                indexInLine: pi,
                text: pl.text.slice(firstTok.start, lastTok.end),
                start: firstTok.start,
                end: lastTok.end,
                wordIds: pWordIds,
                syllableIds: pSylIds,
                syllables: pSylNodes.length,
                beats,
                stressContour: stressSeq,
                anchorSyllableId: anchorSyl?.id || null,
                endSyllableId: pSylNodes.at(-1)?.id || null,
            });
            linePhraseIds.push(phraseId);
        });

        const stressContour = lineSylNodes.map((sn) => (sn.stress > 0 ? '/' : 'x')).join('');
        lines.push({
            id: lineId,
            index: pl.index,
            sectionId: `sec:${pl.section}`,
            text: pl.text,
            phraseIds: linePhraseIds,
            wordIds: lineWordIds,
            syllableIds: lineSyllableIds,
            syllables: lineSylNodes.length,
            beats: lineSylNodes.filter((sn) => sn.stress > 0).length,
            stressContour,
            endSyllableId: lineSylNodes.at(-1)?.id || null,
        });
    }

    // Pass 4: Compound / Mosaic Multisyllabic Rhyme Edges (including cross-word syllable chains!)
    const compoundCandidates = [];
    for (let li = 0; li < lineWordLists.length; li++) {
        for (let lj = li; lj <= Math.min(lineWordLists.length - 1, li + 2); lj++) {
            if (lineWordLists[li].pl.section !== lineWordLists[lj].pl.section) continue;
            const U = lineWordLists[li].lineSylNodes;
            const V = lineWordLists[lj].lineSylNodes;
            for (let p = 0; p < U.length; p++) {
                if (!U[p].isWordEnd || !U[p].isContent) continue;
                for (let q = (li === lj ? p + 1 : 0); q < V.length; q++) {
                    if (!V[q].isWordEnd || !V[q].isContent) continue;
                    if (U[p].wordNorm === V[q].wordNorm) continue;
                    // Compare using crossWordTail for medial syllables so mosaic rhymes ("on his" ~ "vomit") align!
                    const uFinal = { ...U[p], tail: U[p].coda };
                    const vFinal = { ...V[q], tail: V[q].coda };
                    const s0 = unitScore(uFinal, vFinal, { final: true, model, space });
                    if (s0 < THRESHOLDS.rhyme) continue;

                    let k = 1;
                    let scoreSum = s0;
                    let stressed = U[p].stress > 0 || V[q].stress > 0;
                    while (p - k >= 0 && q - k >= 0 && (li !== lj || p < q - k)) {
                        const ua = U[p - k];
                        const vb = V[q - k];
                        // Stop extending if both positions sit inside identical words
                        if (ua.wordNorm === vb.wordNorm && ua.isWordStart && vb.isWordStart) break;
                        const uMed = { ...ua, tail: ua.crossWordTail };
                        const vMed = { ...vb, tail: vb.crossWordTail };
                        const sk = unitScore(uMed, vMed, { final: false, model, space });
                        if (sk < THRESHOLDS.multiUnit) break;
                        stressed = stressed || ua.stress > 0 || vb.stress > 0;
                        scoreSum += sk;
                        k++;
                    }
                    if (k < 2 || !stressed) continue;
                    const spanA = U.slice(p - k + 1, p + 1);
                    const spanB = V.slice(q - k + 1, q + 1);
                    const wordsA = [...new Set(spanA.map((x) => x.wordId))];
                    const wordsB = [...new Set(spanB.map((x) => x.wordId))];
                    const normA = wordsA.map((id) => wordById.get(id).norm).join(' ');
                    const normB = wordsB.map((id) => wordById.get(id).norm).join(' ');
                    if (normA === normB) continue;

                    const textSpan = (pl, wIds) => pl.text.slice(wordById.get(wIds[0]).start, wordById.get(wIds.at(-1)).end);
                    compoundCandidates.push({
                        length: k,
                        score: round(scoreSum / k, 3),
                        crossWord: wordsA.length > 1 || wordsB.length > 1,
                        fromLine: li,
                        toLine: lj,
                        fromSyllables: spanA.map((x) => x.id),
                        toSyllables: spanB.map((x) => x.id),
                        fromText: textSpan(lineWordLists[li].pl, wordsA),
                        toText: textSpan(lineWordLists[lj].pl, wordsB),
                    });
                }
            }
        }
    }

    compoundCandidates.sort((a, b) => b.length - a.length || b.score - a.score);
    const keptCompounds = [];
    for (const c of compoundCandidates) {
        const endA = c.fromSyllables.at(-1);
        const endB = c.toSyllables.at(-1);
        const subsumed = keptCompounds.some((o) =>
            o.fromLine === c.fromLine && o.toLine === c.toLine
            && (o.fromSyllables.includes(endA) && o.toSyllables.includes(endB)));
        if (subsumed) continue;
        keptCompounds.push(c);
        edges.push({
            type: 'compound_rhyme',
            fromSpan: c.fromSyllables,
            toSpan: c.toSyllables,
            fromLine: `l:${c.fromLine}`,
            toLine: `l:${c.toLine}`,
            fromText: c.fromText,
            toText: c.toText,
            length: c.length,
            crossWord: c.crossWord,
            score: c.score,
        });
    }

    // Pass 5: Alliteration edges (content-word onset chains within each sub-line phrase)
    for (const ph of phrases) {
        const contentWords = ph.wordIds.map((id) => wordById.get(id)).filter((w) => !w.isFunction && w.syllableIds.length);
        const byOnset = new Map();
        for (const w of contentWords) {
            const s0 = syllables[Number(w.syllableIds[0].slice(2))];
            const onset0 = s0.onset[0];
            if (!onset0) continue;
            if (!byOnset.has(onset0)) byOnset.set(onset0, []);
            byOnset.get(onset0).push(s0.id);
        }
        for (const [consonant, sIds] of byOnset.entries()) {
            if (sIds.length >= 2) {
                edges.push({
                    type: 'alliteration',
                    phraseId: ph.id,
                    consonant,
                    syllables: sIds,
                });
            }
        }
    }

    // Pass 6: Sub-line Metrical Parallelism edges (adjacent/paired sub-line phrases with isomorphic stress contours)
    for (let i = 0; i < phrases.length; i++) {
        const pa = phrases[i];
        if (pa.syllables < 3) continue;
        for (let j = i + 1; j < phrases.length && j <= i + 4; j++) {
            const pb = phrases[j];
            if (pb.lineIndex - pa.lineIndex > 2) break;
            if (pb.syllables < 3) continue;
            if (Math.abs(pa.syllables - pb.syllables) > 1 || pa.beats !== pb.beats) continue;
            const sim = stressEditSimilarity(pa.stressContour, pb.stressContour);
            if (sim >= 0.75) {
                edges.push({
                    type: 'metrical_parallel',
                    from: pa.id,
                    to: pb.id,
                    beats: pa.beats,
                    syllables: [pa.syllables, pb.syllables],
                    stressSimilarity: round(sim, 3),
                });
            }
        }
    }

    const phoneticEdges = edges.filter((e) => e.type === 'phonetic_rhyme');
    const caesuraRhymes = phoneticEdges.filter((e) => {
        const sa = syllables[Number(e.from.slice(2))];
        const sb = syllables[Number(e.to.slice(2))];
        return (sa.isPhraseEnd && !sa.isLineEnd) || (sb.isPhraseEnd && !sb.isLineEnd);
    });

    return {
        nodes: {
            sections: sectionNodes,
            lines,
            phrases,
            words,
            syllables,
            phonemes,
        },
        edges,
        metrics: {
            phoneme_count: phonemes.length,
            syllable_count: syllables.length,
            word_count: words.filter((w) => !w.adlib && w.syllableIds.length).length,
            phrase_count: phrases.length,
            phrases_per_line: round(lines.length ? phrases.length / lines.length : 0, 2),
            phonetic_rhyme_edges: phoneticEdges.length,
            caesura_rhyme_edges: caesuraRhymes.length,
            compound_rhyme_edges: keptCompounds.length,
            mosaic_crossword_rhymes: keptCompounds.filter((c) => c.crossWord).length,
            metrical_parallel_edges: edges.filter((e) => e.type === 'metrical_parallel').length,
        },
    };
}

/**
 * Extract an abstract, lexically de-identified Sub-Line Structural Skeleton
 * from a lyrical graph for structural transfer experiments.
 * Contains ZERO words or specific phonemes from the source lyric — only
 * sub-line phrase boundaries, syllable/beat counts, stress templates, and
 * abstract topological rhyme-class equivalence anchors (R0, R1, ...).
 */
export function extractStructuralSkeleton(graph) {
    const { lines, phrases, syllables } = graph.nodes;
    const rhymeEdges = graph.edges.filter((e) => e.type === 'phonetic_rhyme');

    // Union-Find over phrase-ending and rhyming anchor syllables to assign abstract classes R0, R1...
    const parent = new Map();
    const find = (x) => {
        if (!parent.has(x)) parent.set(x, x);
        if (parent.get(x) !== x) parent.set(x, find(parent.get(x)));
        return parent.get(x);
    };
    const unite = (a, b) => {
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) parent.set(rb, ra);
    };
    for (const e of rhymeEdges) {
        if (e.lineDistance <= 4) unite(e.from, e.to);
    }

    const classLabels = new Map();
    const getClass = (sylId) => {
        if (!sylId || !parent.has(sylId)) return null;
        const root = find(sylId);
        // Only assign a rhyme class if at least 2 syllables share this component
        let size = 0;
        for (const k of parent.keys()) if (find(k) === root) size++;
        if (size < 2) return null;
        if (!classLabels.has(root)) classLabels.set(root, `R${classLabels.size}`);
        return classLabels.get(root);
    };

    const phraseById = new Map(phrases.map((p) => [p.id, p]));
    const sylById = new Map(syllables.map((s) => [s.id, s]));

    const lineSpecs = lines.map((ln) => {
        const pSpecs = ln.phraseIds.map((pid) => {
            const ph = phraseById.get(pid);
            // Check both endSyllableId and anchorSyllableId for rhyme participation
            const endClass = getClass(ph.endSyllableId) || getClass(ph.anchorSyllableId);
            const internalAnchors = [];
            ph.syllableIds.forEach((sid, offset) => {
                if (sid === ph.endSyllableId || sid === ph.anchorSyllableId) return;
                const cls = getClass(sid);
                if (cls) {
                    const s = sylById.get(sid);
                    internalAnchors.push({ offset, stress: s.stress, rhymeClass: cls });
                }
            });
            return {
                indexInLine: ph.indexInLine,
                targetSyllables: ph.syllables,
                targetBeats: ph.beats,
                stressContour: ph.stressContour,
                rhymeClass: endClass,
                internalAnchors,
            };
        });
        return {
            lineIndex: ln.index,
            totalSyllables: ln.syllables,
            totalBeats: ln.beats,
            phraseCount: pSpecs.length,
            phrases: pSpecs,
        };
    });

    return {
        lineCount: lineSpecs.length,
        phraseCount: phrases.length,
        rhymeClassCount: classLabels.size,
        phrasesPerLine: graph.metrics.phrases_per_line,
        lines: lineSpecs,
    };
}
