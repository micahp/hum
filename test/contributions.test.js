import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateSubmission, buildRows } from '../corpus/ingest-contributions.js';
import { corpusRights } from '../lyrics/rights.js';
import { sha256 } from '../corpus/lib.js';

const grantSha = sha256(fs.readFileSync(new URL('../corpus/contributions/GRANT-v1.md', import.meta.url)));
const good = (over = {}) => ({
    contributor_id: 'c-test-0001', grant: 'contributor-grant-v1', grant_sha256: grantSha, consent_date: '2026-12-11',
    attest: { sole_author_or_coauthors_agreed: true, no_copied_lyrics: true, no_third_party_rights: true },
    songs: [{ title: 't', lyrics: 'one line here\ntwo line here\nthree line here\nfour line here' }], ...over,
});

test('contributor submissions: consent, grant hash and line breaks are required', () => {
    assert.deepEqual(validateSubmission(good(), { grantSha }), []);
    const ex = JSON.parse(fs.readFileSync(new URL('../corpus/contributions/example.json', import.meta.url), 'utf8'));
    assert.ok(validateSubmission(ex, { grantSha }).some((e) => /example/.test(e)));
    assert.ok(validateSubmission(good({ grant_sha256: 'x' }), { grantSha }).some((e) => /grant_sha256/.test(e)));
    assert.ok(validateSubmission(good({ attest: {} }), { grantSha }).length >= 3);
    assert.ok(validateSubmission(good({ songs: [{ title: 't', lyrics: 'all on one line with no breaks' }] }), { grantSha }).some((e) => /4 lines/.test(e)));
    assert.ok(validateSubmission(good({ grant: 'all-rights-reserved' }), { grantSha }).some((e) => /unknown grant/.test(e)));
});

test('contributor rows: withdrawal removes, duplicates refused, rights class follows the grant', () => {
    const a = { file: 'a', sub: good() };
    const b = { file: 'b', sub: good({ contributor_id: 'c-test-0002' }) };
    assert.match(buildRows([a, b]).errs[0], /duplicates/);
    assert.equal(buildRows([a, b], { withdrawn: new Set(['c-test-0001']) }).rows.length, 1);
    const rows = buildRows([a]).rows;
    const review = (status) => ({ reviews: [{ source: 'contributor:*', license_from_row: true, allowed_row_licenses: ['contributor-grant-v1', 'cc-by-4.0'], grant_sha256: grantSha, status, approved_by: status === 'approved' ? 'Owner' : null, approved_on: status === 'approved' ? '2026-12-11' : null }] });
    assert.equal(corpusRights(rows, { registry: review('approved') }).publication, 'allowed');
    assert.equal(corpusRights(rows, { registry: review('proposed') }).publication, 'research-only', 'grant not yet approved');
    const forged = rows.map((r) => ({ ...r, grant_sha256: 'x' }));
    assert.equal(corpusRights(forged, { registry: review('approved') }).publication, 'research-only');
    const nc = buildRows([{ file: 'c', sub: good({ grant: 'cc-by-nc-4.0' }) }]).rows;
    assert.equal(corpusRights(nc, { registry: review('approved') }).publication, 'research-only');
});
