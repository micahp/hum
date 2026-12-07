// Empirical fitting & held-out evaluation of Hirjee & Brown (2009, 2010)
// probabilistic log-odds phoneme rhyme model on MCFlow (Condit-Schultz 2016).
//
// Methodology:
//   1. Artist-disjoint split across all 45 MCFlow artists (36 train artists,
//      9 held-out test artists: every 5th sorted artist held out) so no artist
//      lexicon, dialect, or repeated hook leaks across train and test.
//   2. Fits symmetric log2-odds substitution matrices for:
//        - stressed vowel nuclei L_V(v1, v2)
//        - unstressed vowel nuclei L_V0(v1, v2)
//        - coda consonants L_C(c1, c2) via 3-pass EM sequence alignment
//        - per-consonant coda indel (deletion/insertion) penalties
//      in BOTH phonological spaces:
//        (a) `cmudict`: orthographic words mapped via CMUdict (`phonetics.js`),
//            covering all 15 ARPAbet vowels (including AO) and capturing
//            empirical AAE/hip-hop dictionary-to-performance equivalences.
//        (b) `performed`: MCFlow's direct performed IPA -> ARPAbet syllables.
//   3. Evaluates rhyme classification on the 9 held-out test artists (ROC-AUC,
//      Average Precision / PR-AUC, best-F1) comparing the learned log-odds
//      model against the hand-set heuristic baseline.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadMCFlowCorpus } from './mcflow.js';
import { wordInfo, VOWELS } from './phonetics.js';

const ALL_VOWELS = [...VOWELS].sort();
const ALL_CONSONANTS = [
    'B', 'CH', 'D', 'DH', 'F', 'G', 'HH', 'JH', 'K', 'L', 'M', 'N',
    'NG', 'P', 'R', 'S', 'SH', 'T', 'TH', 'V', 'W', 'Y', 'Z', 'ZH',
];

const round = (x, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

/** Deterministic artist-disjoint partition (every 5th sorted artist in test). */
export function splitArtists(songs, { folds = 5, testFold = 0 } = {}) {
    const artists = [...new Set(songs.map((s) => s.artist))].sort();
    const testArtists = new Set(artists.filter((_, idx) => idx % folds === testFold));
    const trainSongs = songs.filter((s) => !testArtists.has(s.artist));
    const testSongs = songs.filter((s) => testArtists.has(s.artist));
    return { artists, testArtists: [...testArtists], trainSongs, testSongs };
}

/** Attach CMUdict syllable projections to each MCFlow syllable when word syllable counts align. */
export function projectCMUSyllables(song) {
    const cmuSyls = new Array(song.syllables.length).fill(null);
    for (const w of song.words) {
        if (!w.norm) continue;
        const info = wordInfo(w.norm);
        if (!info || info.syllables.length !== w.syllableIndices.length) continue;
        w.syllableIndices.forEach((si, k) => {
            const perf = song.syllables[si];
            const cs = info.syllables[k];
            cmuSyls[si] = {
                vowel: cs.vowel,
                stress: perf.stress, // use empirical metrical stress or CMU lexical stress
                lexicalStress: cs.stress,
                onset: cs.onset,
                coda: cs.coda,
                tail: cs.tail,
            };
        });
    }
    return cmuSyls;
}

/** Align two consonant coda clusters under current consonant similarity & indel costs. */
function alignCodas(a, b, simFn, gapFn) {
    const n = a.length;
    const m = b.length;
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    const bt = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(null));
    for (let i = 1; i <= n; i++) {
        dp[i][0] = dp[i - 1][0] - gapFn(a[i - 1], i === n);
        bt[i][0] = 'del';
    }
    for (let j = 1; j <= m; j++) {
        dp[0][j] = dp[0][j - 1] - gapFn(b[j - 1], j === m);
        bt[0][j] = 'ins';
    }
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            const sub = dp[i - 1][j - 1] + simFn(a[i - 1], b[j - 1]);
            const del = dp[i - 1][j] - gapFn(a[i - 1], i === n);
            const ins = dp[i][j - 1] - gapFn(b[j - 1], j === m);
            if (sub >= del && sub >= ins) {
                dp[i][j] = sub;
                bt[i][j] = 'sub';
            } else if (del >= ins) {
                dp[i][j] = del;
                bt[i][j] = 'del';
            } else {
                dp[i][j] = ins;
                bt[i][j] = 'ins';
            }
        }
    }
    const ops = [];
    let i = n;
    let j = m;
    while (i > 0 || j > 0) {
        const op = bt[i][j];
        if (op === 'sub') {
            ops.push({ type: 'sub', a: a[i - 1], b: b[j - 1] });
            i--;
            j--;
        } else if (op === 'del') {
            ops.push({ type: 'gap', c: a[i - 1], atEnd: i === n });
            i--;
        } else {
            ops.push({ type: 'gap', c: b[j - 1], atEnd: j === m });
            j--;
        }
    }
    return { score: dp[n][m], ops };
}

const ARTICULATORY_CONSONANT = {
    P: ['bilabial', 'stop', 0], B: ['bilabial', 'stop', 1], M: ['bilabial', 'nasal', 1],
    F: ['labiodental', 'fric', 0], V: ['labiodental', 'fric', 1],
    TH: ['dental', 'fric', 0], DH: ['dental', 'fric', 1],
    T: ['alveolar', 'stop', 0], D: ['alveolar', 'stop', 1], S: ['alveolar', 'fric', 0], Z: ['alveolar', 'fric', 1],
    N: ['alveolar', 'nasal', 1], L: ['alveolar', 'liquid', 1], R: ['postalveolar', 'liquid', 1],
    SH: ['postalveolar', 'fric', 0], ZH: ['postalveolar', 'fric', 1], CH: ['postalveolar', 'affric', 0], JH: ['postalveolar', 'affric', 1],
    Y: ['palatal', 'glide', 1], W: ['bilabial', 'glide', 1],
    K: ['velar', 'stop', 0], G: ['velar', 'stop', 1], NG: ['velar', 'nasal', 1], HH: ['glottal', 'fric', 0],
};

function articulatoryPriorSim(a, b) {
    if (a === b) return 1;
    const x = ARTICULATORY_CONSONANT[a];
    const y = ARTICULATORY_CONSONANT[b];
    if (!x || !y) return 0.1;
    if (x[1] === y[1] && x[0] === y[0]) return 0.82;
    if (x[1] === 'nasal' && y[1] === 'nasal') return 0.72;
    if (x[1] === y[1] && (x[1] === 'stop' || x[1] === 'fric')) return 0.55;
    if ([x[1], y[1]].sort().join() === 'affric,fric' && x[0] === y[0]) return 0.6;
    if ([x[1], y[1]].sort().join() === 'affric,stop') return 0.45;
    if (x[1] === 'liquid' && y[1] === 'liquid') return 0.35;
    return 0.12;
}

const VOWEL_COORDS = {
    IY: [1, 0], IH: [0.82, 0.15], EY: [0.65, 0.1], EH: [0.48, 0.22], AE: [0.2, 0.3],
    AA: [0.1, 0.75], AO: [0.3, 0.9], OW: [0.62, 0.92], UH: [0.8, 0.8], UW: [0.95, 0.95],
    AH: [0.45, 0.55], ER: [0.5, 0.5], AY: [0.25, 0.5], AW: [0.22, 0.7], OY: [0.4, 0.75],
};

function vowelPriorSim(a, b) {
    if (a === b) return 1;
    const ca = VOWEL_COORDS[a];
    const cb = VOWEL_COORDS[b];
    if (!ca || !cb) return 0;
    const dist = Math.hypot(ca[0] - cb[0], ca[1] - cb[1]);
    return Math.max(0, Math.round((0.65 - dist * 1.1) * 1000) / 1000);
}

function fitSpace(songs, getSyl, { kappaVowel = 30.0, kappaCons = 40.0 } = {}) {
    const stressedJoint = {};
    const stressedMarg = {};
    const unstressedJoint = {};
    const unstressedMarg = {};
    let nStressedPairs = 0;
    let nUnstressedPairs = 0;

    for (const v of ALL_VOWELS) {
        stressedMarg[v] = 0;
        unstressedMarg[v] = 0;
        for (const u of ALL_VOWELS) {
            stressedJoint[`${v} ${u}`] = 0;
            unstressedJoint[`${v} ${u}`] = 0;
        }
    }

    // Background vowel marginals from all syllables in training songs
    for (const song of songs) {
        const syls = getSyl(song);
        for (const s of syls) {
            if (!s || !ALL_VOWELS.includes(s.vowel)) continue;
            if (s.stress > 0) stressedMarg[s.vowel]++;
            else unstressedMarg[s.vowel]++;
        }
    }

    const rhymeCodaPairs = [];
    let stressMatch = 0;
    let stressTotal = 0;

    for (const song of songs) {
        const syls = getSyl(song);
        for (const p of song.rhymePairs) {
            if (p.sameWord || p.uncertain) continue;
            const sa = syls[p.a];
            const sb = syls[p.b];
            if (!sa || !sb || !ALL_VOWELS.includes(sa.vowel) || !ALL_VOWELS.includes(sb.vowel)) continue;

            stressTotal++;
            if ((sa.stress > 0) === (sb.stress > 0)) stressMatch++;

            if (p.isAnchor || (sa.stress > 0 && sb.stress > 0)) {
                stressedJoint[`${sa.vowel} ${sb.vowel}`] += 1;
                stressedJoint[`${sb.vowel} ${sa.vowel}`] += 1;
                nStressedPairs += 2;
            } else {
                unstressedJoint[`${sa.vowel} ${sb.vowel}`] += 1;
                unstressedJoint[`${sb.vowel} ${sa.vowel}`] += 1;
                nUnstressedPairs += 2;
            }
            // Within-word post-vocalic `tail` captures both word-final codas and
            // intervocalic consonants in trochaic rhymes (e.g. `SH` vs `ZH` in pressure/treasure,
            // `T` vs `V` in sweaty/heavy), while excluding cross-word next-word onsets.
            rhymeCodaPairs.push([sa.tail, sb.tail]);
        }
    }

    // Empirical Bayes Dirichlet shrinkage:
    //   P_hat(a, b | R) = (C(a, b) + kappa * P(a) * P(b) * g(a,b)) / (N_R + kappa_norm)
    // For abundant phoneme pairs (hundreds/thousands of tokens), C(a, b) dominates completely.
    // For ultra-rare phonemes (e.g. ZH with <20 tokens in English), shrinkage preserves
    // articulatory natural-class continuity instead of collapsing to -infinity on 0 counts.
    const buildLogOddsMatrix = (symbols, joint, marg, totalJoint, kappa, priorSimFn) => {
        const rawTotalMarg = symbols.reduce((s, k) => s + marg[k], 0);
        const priorEps = 0.5;
        const totalMarg = rawTotalMarg + symbols.length * priorEps;
        const pMarg = Object.fromEntries(symbols.map((s) => [s, (marg[s] + priorEps) / totalMarg]));

        // Prior multiplier g(a, b): maps priorSim in [0, 1] to odds multiplier around 1.0,
        // normalized so sum_{a,b} P(a)P(b)g(a,b) === 1.
        const rawG = {};
        let zG = 0;
        for (const a of symbols) {
            for (const b of symbols) {
                const ps = priorSimFn ? priorSimFn(a, b) : (a === b ? 1 : 0.15);
                const g = a === b ? 4.0 : (0.35 + 2.4 * ps);
                rawG[`${a} ${b}`] = g;
                zG += pMarg[a] * pMarg[b] * g;
            }
        }

        const logOdds = {};
        const obsCounts = {};
        let minLO = Infinity;
        let maxLO = -Infinity;
        for (const a of symbols) {
            for (const b of symbols) {
                const key = `${a} ${b}`;
                const priorJoint = pMarg[a] * pMarg[b] * (rawG[key] / (zG || 1));
                const pab = (joint[key] + kappa * priorJoint) / (Math.max(1, totalJoint) + kappa);
                const lo = Math.log2(pab / (pMarg[a] * pMarg[b]));
                logOdds[key] = round(lo, 4);
                obsCounts[key] = joint[key];
                if (lo < minLO) minLO = lo;
                if (lo > maxLO) maxLO = lo;
            }
        }

        const L_NULL = -1.75;
        const sim = {};
        for (const a of symbols) {
            for (const b of symbols) {
                if (a === b) {
                    sim[`${a} ${b}`] = 1;
                    continue;
                }
                const key = `${a} ${b}`;
                const lo = logOdds[key];
                const selfMean = 0.5 * (Math.max(1.4, logOdds[`${a} ${a}`]) + Math.max(1.4, logOdds[`${b} ${b}`]));
                const empSim = Math.max(0, Math.min(0.94, (lo - L_NULL) / Math.max(1.4, selfMean - L_NULL)));
                // Posterior precision weight by effective harmonic marginal availability:
                const effN = (2 * marg[a] * marg[b]) / Math.max(1, marg[a] + marg[b]);
                const wData = effN / (effN + 25);
                const pSim = priorSimFn ? priorSimFn(a, b) : 0;
                sim[key] = round(Math.max(0, Math.min(0.94, wData * empSim + (1 - wData) * pSim)), 4);
            }
        }
        return { logOdds, sim, range: [round(minLO, 3), round(maxLO, 3)] };
    };

    const vowelStressed = buildLogOddsMatrix(ALL_VOWELS, stressedJoint, stressedMarg, nStressedPairs, kappaVowel, vowelPriorSim);
    const vowelUnstressed = buildLogOddsMatrix(ALL_VOWELS, unstressedJoint, unstressedMarg, Math.max(1, nUnstressedPairs), kappaVowel, vowelPriorSim);

    // Background consonant marginals from within-word tails in training songs
    const consMarg = Object.fromEntries(ALL_CONSONANTS.map((c) => [c, 0]));
    for (const song of songs) {
        for (const s of getSyl(song)) {
            if (!s) continue;
            for (const c of s.tail) if (c in consMarg) consMarg[c]++;
        }
    }

    // 3-pass EM alignment of rhyming consonant clusters to learn L_C(c1, c2) and per-consonant gap penalties
    let curConsLogOdds = {};
    for (const a of ALL_CONSONANTS) {
        for (const b of ALL_CONSONANTS) curConsLogOdds[`${a} ${b}`] = a === b ? 2.5 : -1.0;
    }
    let curGapCost = Object.fromEntries(ALL_CONSONANTS.map((c) => [c, 1.2]));
    let consMatrix = null;
    let gapPenaltyNormalized = {};

    for (let iter = 0; iter < 3; iter++) {
        const consJoint = {};
        for (const a of ALL_CONSONANTS) for (const b of ALL_CONSONANTS) consJoint[`${a} ${b}`] = 0;
        const gapCounts = Object.fromEntries(ALL_CONSONANTS.map((c) => [c, 0]));
        const presentCounts = Object.fromEntries(ALL_CONSONANTS.map((c) => [c, 0]));
        let totalAligned = 0;

        for (const [ca, cb] of rhymeCodaPairs) {
            if (!ca.length && !cb.length) continue;
            const { ops } = alignCodas(
                ca,
                cb,
                (x, y) => curConsLogOdds[`${x} ${y}`] ?? -1.5,
                (c) => curGapCost[c] ?? 1.2,
            );
            for (const op of ops) {
                if (op.type === 'sub' && op.a in consMarg && op.b in consMarg) {
                    consJoint[`${op.a} ${op.b}`] += 1;
                    consJoint[`${op.b} ${op.a}`] += 1;
                    totalAligned += 2;
                    presentCounts[op.a] += 1;
                    presentCounts[op.b] += 1;
                } else if (op.type === 'gap' && op.c in consMarg) {
                    gapCounts[op.c] += 1;
                    presentCounts[op.c] += 1;
                }
            }
        }

        consMatrix = buildLogOddsMatrix(ALL_CONSONANTS, consJoint, consMarg, Math.max(1, totalAligned), kappaCons, articulatoryPriorSim);
        curConsLogOdds = consMatrix.logOdds;

        // Empirical deletion rate P(gap | c in rhyming coda) with beta(2, 4) prior (mean 1/3)
        // so unobserved onset-only consonants (W, Y, HH) default to standard high gap penalty.
        for (const c of ALL_CONSONANTS) {
            const delRate = (gapCounts[c] + 2) / (presentCounts[c] + 6);
            curGapCost[c] = round(Math.max(0.4, 2.2 * (1 - delRate)), 4);
            gapPenaltyNormalized[c] = round(Math.max(0.18, Math.min(0.75, 0.8 * (1 - delRate))), 4);
        }
    }

    return {
        nStressedPairs: nStressedPairs / 2,
        nUnstressedPairs: nUnstressedPairs / 2,
        stressAgreementRate: round(stressMatch / Math.max(1, stressTotal), 4),
        vowelStressed,
        vowelUnstressed,
        consonant: consMatrix,
        codaGapPenalty: gapPenaltyNormalized,
    };
}

/** Measure dictionary-to-performance phonological shifts across all word-aligned syllables. */
export function measureDialectDivergence(songs) {
    let ingTotal = 0;
    let ingAlveolar = 0;
    let finalTDTotal = 0;
    let finalTDDeleted = 0;
    let codaRTotal = 0;
    let codaRDeleted = 0;
    let ayTotal = 0;
    let ayMonophthong = 0;
    let aoTotal = 0;
    let aoAsAA = 0;
    let aoAsOW = 0;

    for (const song of songs) {
        const cmuSyls = projectCMUSyllables(song);
        for (let si = 0; si < song.syllables.length; si++) {
            const perf = song.syllables[si];
            const cmu = cmuSyls[si];
            if (!cmu) continue;

            if (perf.isWordEnd && ['IH', 'AH'].includes(cmu.vowel) && cmu.coda.length === 1 && cmu.coda[0] === 'NG') {
                ingTotal++;
                if (perf.coda.includes('N') && !perf.coda.includes('NG')) ingAlveolar++;
            }
            if (perf.isWordEnd && cmu.coda.length >= 2 && ['T', 'D'].includes(cmu.coda.at(-1))) {
                finalTDTotal++;
                if (!['T', 'D'].includes(perf.coda.at(-1))) finalTDDeleted++;
            }
            if (cmu.coda.includes('R') || cmu.vowel === 'ER') {
                codaRTotal++;
                if (!perf.coda.includes('R') && perf.vowel !== 'ER') codaRDeleted++;
            }
            if (cmu.vowel === 'AY') {
                ayTotal++;
                if (perf.vowel === 'AA' || perf.vowel === 'AE') ayMonophthong++;
            }
            if (cmu.vowel === 'AO') {
                aoTotal++;
                if (perf.vowel === 'AA') aoAsAA++;
                if (perf.vowel === 'OW') aoAsOW++;
            }
        }
    }

    return {
        velarNasalFronting_ING_to_IN: { n: ingTotal, shifted: ingAlveolar, rate: round(ingAlveolar / Math.max(1, ingTotal), 4) },
        coronalStopDeletion_ClusterTD: { n: finalTDTotal, deleted: finalTDDeleted, rate: round(finalTDDeleted / Math.max(1, finalTDTotal), 4) },
        postvocalicRVocalization: { n: codaRTotal, vocalized: codaRDeleted, rate: round(codaRDeleted / Math.max(1, codaRTotal), 4) },
        ayMonophthongization: { n: ayTotal, monophthongized: ayMonophthong, rate: round(ayMonophthong / Math.max(1, ayTotal), 4) },
        aoRealization: { n: aoTotal, asAA_rate: round(aoAsAA / Math.max(1, aoTotal), 4), asOW_rate: round(aoAsOW / Math.max(1, aoTotal), 4) },
    };
}

/** Compute ROC-AUC, Average Precision (PR-AUC), and max-F1 on a set of { label: 0|1, score } pairs. */
export function binaryClassificationMetrics(scoredPairs) {
    const sorted = [...scoredPairs].sort((a, b) => b.score - a.score);
    const P = sorted.filter((x) => x.label === 1).length;
    const N = sorted.length - P;
    if (!P || !N) throw new Error(`Cannot evaluate classification with P=${P}, N=${N}`);

    let tp = 0;
    let fp = 0;
    let prevTp = 0;
    let prevFp = 0;
    let prevScore = Infinity;
    let aucTrap = 0;
    let ap = 0;
    let bestF1 = 0;
    let bestThreshold = 0;
    let bestPrec = 0;
    let bestRec = 0;

    for (let i = 0; i < sorted.length; i++) {
        const item = sorted[i];
        if (item.score !== prevScore && i > 0) {
            aucTrap += ((fp - prevFp) / N) * ((tp + prevTp) / (2 * P));
            const prec = tp / (tp + fp);
            const rec = tp / P;
            ap += prec * ((tp - prevTp) / P);
            const f1 = (2 * prec * rec) / (prec + rec || 1);
            if (f1 > bestF1) {
                bestF1 = f1;
                bestThreshold = prevScore;
                bestPrec = prec;
                bestRec = rec;
            }
            prevTp = tp;
            prevFp = fp;
        }
        if (item.label === 1) tp++;
        else fp++;
        prevScore = item.score;
    }
    aucTrap += ((fp - prevFp) / N) * ((tp + prevTp) / (2 * P));
    ap += (tp / (tp + fp)) * ((tp - prevTp) / P);

    return {
        positives: P,
        negatives: N,
        roc_auc: round(aucTrap, 4),
        pr_auc: round(ap, 4),
        best_f1: round(bestF1, 4),
        precision_at_best_f1: round(bestPrec, 4),
        recall_at_best_f1: round(bestRec, 4),
        threshold_at_best_f1: round(bestThreshold, 4),
    };
}

/** Build deterministic evaluation benchmark pairs (line-end + stressed internal anchors) on held-out songs. */
export function buildEvaluationPairs(songs, getSyl) {
    const pairs = [];
    for (const song of songs) {
        const syls = getSyl(song);
        const posSet = new Set();
        for (const p of song.rhymePairs) {
            if (p.sameWord || p.uncertain) continue;
            const key = p.a < p.b ? `${p.a}|${p.b}` : `${p.b}|${p.a}`;
            posSet.add(key);
        }

        // Evaluate all distinct-word line-ending pairs within 4 lines in each verse,
        // PLUS stressed anchor syllable pairs on adjacent lines (internal+terminal test).
        for (const v of song.verses) {
            const lineEnds = [];
            const stressedAnchors = [];
            for (let si = v.startSyllable; si < v.endSyllable; si++) {
                const orig = song.syllables[si];
                const proj = syls[si];
                if (!proj) continue;
                if (orig.isLineEnd) lineEnds.push(si);
                else if (orig.stress === 1 && orig.isWordEnd) stressedAnchors.push(si);
            }

            // 1. All line-end pairs within 4 lines
            for (let i = 0; i < lineEnds.length; i++) {
                for (let j = i + 1; j < lineEnds.length; j++) {
                    const a = lineEnds[i];
                    const b = lineEnds[j];
                    const dist = song.syllables[b].lineIndex - song.syllables[a].lineIndex;
                    if (dist > 4) break;
                    if (song.words[song.syllables[a].wordIndex].norm === song.words[song.syllables[b].wordIndex].norm) continue;
                    const label = posSet.has(`${a}|${b}`) ? 1 : 0;
                    pairs.push({ song: song.id, kind: 'line_end', a: syls[a], b: syls[b], label });
                }
            }

            // 2. Stressed internal word-end pairs within same line (stride-sampled negatives 3:1 to reflect local bar scan)
            for (let i = 0; i < stressedAnchors.length; i++) {
                for (let j = i + 1; j < stressedAnchors.length; j++) {
                    const a = stressedAnchors[i];
                    const b = stressedAnchors[j];
                    const dist = song.syllables[b].lineIndex - song.syllables[a].lineIndex;
                    if (dist > 1) break;
                    if (song.words[song.syllables[a].wordIndex].norm === song.words[song.syllables[b].wordIndex].norm) continue;
                    const label = posSet.has(`${a}|${b}`) ? 1 : 0;
                    if (label === 1 || ((a * 31 + b) % 4 === 0)) {
                        pairs.push({ song: song.id, kind: 'internal', a: syls[a], b: syls[b], label });
                    }
                }
            }
        }
    }
    return pairs;
}

export function fitMCFlowPhonemeModel(humdrumDir) {
    const { songs, manifest } = loadMCFlowCorpus(humdrumDir);
    const { testArtists, trainSongs, testSongs } = splitArtists(songs, { folds: 5, testFold: 0 });

    const cmuCache = new WeakMap();
    const getCMU = (song) => {
        if (!cmuCache.has(song)) cmuCache.set(song, projectCMUSyllables(song));
        return cmuCache.get(song);
    };
    const getPerf = (song) => song.syllables;

    const cmudictModel = fitSpace(trainSongs, getCMU);
    const performedModel = fitSpace(trainSongs, getPerf);
    const dialectDivergence = measureDialectDivergence(songs);

    return {
        version: '1.0.0',
        methodology: 'Hirjee & Brown (2009, 2010) symmetric phoneme log2-odds substitution + 3-pass EM coda alignment',
        provenance: {
            dataset: manifest.dataset,
            dataset_sha256: manifest.sha256,
            total_songs: manifest.songs,
            total_artists: manifest.artists,
            train_songs: trainSongs.length,
            train_artists: manifest.artists - testArtists.length,
            test_songs: testSongs.length,
            test_artists: testArtists,
        },
        dialect_divergence: dialectDivergence,
        spaces: {
            cmudict: cmudictModel,
            performed: performedModel,
        },
    };
}

// CLI execution when invoked directly
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const dir = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/mcflow/Humdrum');
    const outPath = process.argv[3] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), './phoneme_model.json');
    const model = fitMCFlowPhonemeModel(dir);
    fs.writeFileSync(outPath, `${JSON.stringify(model, null, 2)}\n`);
    console.log(`Fitted phoneme log-odds model from ${model.provenance.train_songs} songs (${model.provenance.train_artists} train artists; ${model.provenance.test_songs} songs / ${model.provenance.test_artists.length} test artists held out) -> ${outPath}`);
    console.log('Dialect divergence (CMUdict -> Performed Rap IPA):', JSON.stringify(model.dialect_divergence, null, 2));
}
