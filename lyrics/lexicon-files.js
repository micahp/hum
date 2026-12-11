// Readers for the optional local lexical resources under data/referential (gitignored; fetched by
// bench/referential/fetch-data.sh). Callers pass the parsed maps into pure modules. Each loader
// returns null when the file is absent, plus a sha256 so a benchmark manifest can pin it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseSupersenses } from './referential.js';

export function loadNounSupersenses(root, { required = false } = {}) {
    const file = path.join(root, 'data/referential/tsvetkov2014/supersenses/wn_noun.supersenses');
    if (!fs.existsSync(file)) {
        if (required) throw new Error(`noun supersenses required but missing: ${file} (run bench/referential/fetch-data.sh)`);
        return null;
    }
    const text = fs.readFileSync(file, 'utf8');
    return { map: parseSupersenses(text), file: path.relative(root, file), sha256: crypto.createHash('sha256').update(text).digest('hex').slice(0, 16), license: 'ODbL (Tsvetkov et al. 2014, from WordNet)' };
}
