// Publication rights for generation corpora. FAILS CLOSED.
//
// A corpus row is publishable only when ALL of these hold:
//   1. its `source` has a REVIEWED entry in the rights registry (corpus/rights-review.json) with
//      status "approved", a named approver and a date. Agent-written reviews are "proposed" and do
//      not count. A free-text usage_rights string never makes a row publishable on its own;
//   2. the reviewed licence is in LICENSES and permits publishing adaptations (no NC, no ND);
//   3. the row meets that licence's obligations: attribution fields (author, title, url) for BY
//      licences; the grant hash for contributor grants; for per-row licences (license_from_row), the
//      row's own `license` field names a licence WITH its version that the review allows;
//   4. a territory-limited licence (public-domain-us) is published only when the deployment declares a
//      matching publication territory.
// The corpus result carries the obligations the output inherits: the attribution list, and the
// licence that generated text must carry when any row is share-alike.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RIGHTS_VERSION = '2.0.0';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_REGISTRY = path.join(root, 'corpus/rights-review.json');

// publish: may generated text derived from it be published. attribution / share_alike: obligations.
export const LICENSES = {
    'public-domain-us': { publish: true, attribution: false, share_alike: null, territory: 'US' },
    'cc0-1.0': { publish: true, attribution: false, share_alike: null },
    'cc-by-3.0': { publish: true, attribution: true, share_alike: null },
    'cc-by-4.0': { publish: true, attribution: true, share_alike: null },
    'cc-by-sa-3.0': { publish: true, attribution: true, share_alike: 'cc-by-sa-3.0' },
    'cc-by-sa-4.0': { publish: true, attribution: true, share_alike: 'cc-by-sa-4.0' },
    'contributor-grant-v1': { publish: true, attribution: true, share_alike: null, grant: true },
    'cc-by-nc-3.0': { publish: false, why: 'non-commercial' },
    'cc-by-nc-4.0': { publish: false, why: 'non-commercial' },
    'cc-by-nc-sa-3.0': { publish: false, why: 'non-commercial' },
    'cc-by-nc-sa-4.0': { publish: false, why: 'non-commercial' },
    'cc-by-nd-4.0': { publish: false, why: 'no derivatives' },
    'cc-by-nc-nd-4.0': { publish: false, why: 'no derivatives' },
};
// BY-SA 3.0 adaptations may be licensed under 4.0 (same elements, later version); never the reverse.
const SA_ORDER = ['cc-by-sa-3.0', 'cc-by-sa-4.0'];

export function loadRightsRegistry(file = DEFAULT_REGISTRY) {
    if (!fs.existsSync(file)) return { file, sha256: null, reviews: [] };
    const text = fs.readFileSync(file, 'utf8');
    const reg = JSON.parse(text);
    return { file, sha256: crypto.createHash('sha256').update(text).digest('hex').slice(0, 16), reviews: reg.reviews || [] };
}

const matchSource = (pattern, source) => (pattern.endsWith('*') ? String(source).startsWith(pattern.slice(0, -1)) : pattern === source);

/** Review one row. Returns { ok, reasons, license, attribution }. */
export function reviewRow(row, registry, { territory = null } = {}) {
    const reasons = [];
    const review = registry.reviews.find((r) => matchSource(r.source, row.source));
    if (!review) return { ok: false, reasons: [`no rights review for source ${row.source}`] };
    if (review.status !== 'approved' || !review.approved_by || !review.approved_on) reasons.push(`review for ${review.source} is ${review.status || 'unset'}, not approved by a named person`);
    let license = review.license;
    if (review.license_from_row) {
        license = String(row.license || '').toLowerCase();
        if (!license) reasons.push('row has no license field (licence and version are required per row)');
        else if (!(review.allowed_row_licenses || []).includes(license)) reasons.push(`row licence ${license} not among the reviewed licences`);
    }
    const L = LICENSES[license];
    if (!L) reasons.push(`unknown licence ${license}`);
    else if (!L.publish) reasons.push(`licence ${license} does not permit publishing adaptations (${L.why})`);
    let attribution = null;
    if (L?.attribution) {
        const author = row.artist || row.author || review.attribution?.author;
        const title = row.title || review.attribution?.title;
        const url = row.url || review.attribution?.url;
        if (!author || !title || (!url && !L.grant)) reasons.push(`licence ${license} requires attribution (author, title${L.grant ? '' : ', url'})`);
        else attribution = { author, title, url: url || null, license };
    }
    if (L?.grant) {
        if (!review.grant_sha256 || row.grant_sha256 !== review.grant_sha256) reasons.push('contributor grant hash does not match the reviewed grant');
    }
    if (L?.territory && L.territory !== territory) reasons.push(`licence ${license} is limited to territory ${L.territory}; deployment territory is ${territory || 'undeclared'}`);
    return { ok: reasons.length === 0, reasons, license: L ? license : null, attribution };
}

/** Rights of a whole corpus. publication 'allowed' only if every row passes. */
export function corpusRights(rows, { registry = loadRightsRegistry(), territory = null } = {}) {
    if (!rows.length) return { publication: 'research-only', reasons: { 'no rows': 1 } };
    const reasons = {};
    const licenses = new Set();
    const attribution = new Map();
    let failed = 0;
    for (const row of rows) {
        const r = reviewRow(row, registry, { territory });
        if (!r.ok) { failed++; for (const x of r.reasons) reasons[x] = (reasons[x] || 0) + 1; continue; }
        licenses.add(r.license);
        if (r.attribution) attribution.set(`${r.attribution.author}|${r.attribution.title}`, r.attribution);
    }
    const sa = [...licenses].map((l) => LICENSES[l].share_alike).filter(Boolean).sort((a, b) => SA_ORDER.indexOf(a) - SA_ORDER.indexOf(b));
    return {
        rights_version: RIGHTS_VERSION,
        registry_sha256: registry.sha256,
        territory,
        publication: failed === 0 ? 'allowed' : 'research-only',
        rows_failed: failed,
        reasons,
        licenses: [...licenses].sort(),
        output_license: sa.length ? sa.at(-1) : null,
        attribution: [...attribution.values()],
    };
}
