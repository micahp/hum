// The MCFlow artist-disjoint holdout is the phonological evaluation set. It must not drift:
// any change to the split, the corpus or the fitted model's recorded split fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadMCFlowCorpus } from '../lyrics/mcflow.js';
import { splitArtists } from '../lyrics/fit_phonemes.js';
import { loadCorpus } from '../lyrics/corpus.js';
import { PHONEME_MODEL } from '../lyrics/rhyme.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mcflowDir = path.join(root, 'data/mcflow/Humdrum');
const HELD_OUT = ['2pac', 'DrDre', 'JayZ', 'LLCoolJ', 'MarkyMark', 'NotoriousBIG', 'Run-D.M.C.', 'TagTeam', 'WarrenG'];

test('holdout: the fitted phoneme model records the frozen 9-artist test split', () => {
    const p = PHONEME_MODEL.provenance;
    assert.deepEqual([...p.test_artists].sort(), [...HELD_OUT].sort());
    assert.equal(p.train_songs, 95);
    assert.equal(p.test_songs, 29);
    assert.equal(p.dataset_sha256, 'c248fab91b7ce7025811bdc87f36047ea18e2982d2a243eb02eefd72be9b27d9');
});

test('holdout: the split recomputed from MCFlow matches the model, and mcflow-train has no held-out song', { skip: !fs.existsSync(mcflowDir) && 'MCFlow not staged' }, () => {
    const { songs, manifest } = loadMCFlowCorpus(mcflowDir);
    assert.equal(manifest.sha256, PHONEME_MODEL.provenance.dataset_sha256, 'MCFlow files changed since the model was fit');
    const { testArtists, trainSongs, testSongs } = splitArtists(songs, { folds: 5, testFold: 0 });
    assert.deepEqual([...testArtists].sort(), [...HELD_OUT].sort());
    assert.equal(trainSongs.length, 95);
    assert.equal(testSongs.length, 29);
    // No line of a held-out song may appear in the generation corpus that claims held-out validity,
    // unless the same line text also occurs in a training song.
    const trainText = new Set(trainSongs.flatMap((s) => s.lines.map((l) => l.text)));
    const leaked = testSongs.flatMap((s) => s.lines.map((l) => l.text)).filter((t) => !trainText.has(t));
    const train = new Set(loadCorpus('mcflow-train', { mcflowDir }).rawLines);
    assert.equal(leaked.filter((t) => train.has(t)).length, 0);
});
