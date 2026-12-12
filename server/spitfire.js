// Spitfire P0 candidate API: next-line, rhyming-line and fill-empty for a lyric draft.
// The corpus is SPITFIRE_CORPUS (default: the builtin Hum-original corpus). It must be publishable under
// the reviewed rights registry. A research-only corpus is refused, unless SPITFIRE_RESEARCH_LOCAL=1 on a
// local research server; then every response says research-only. Drafts are never stored server-side
// and never reach an audio provider. No external LLM.
import express from 'express';
import { config } from './config.js';
import { loadCorpus } from '../lyrics/corpus.js';
import { buildCompositionPool } from '../lyrics/compose.js';
import { filterPool } from '../lyrics/content.js';
import { nextLineCandidates, fillEmpty, NEXTLINE_VERSION } from '../lyrics/nextline.js';
import { suggestRhymes } from '../lyrics/rhyme.js';

let cached = null;
function spitfireCorpus() {
    const key = `${config.spitfireCorpus}|${config.lyricsContentPolicy}|${config.publicationTerritory}|${config.rightsRegistry}`;
    if (cached?.key !== key) {
        let corpus;
        try {
            corpus = loadCorpus(config.spitfireCorpus, { mcflowDir: config.mcflowDir, territory: config.publicationTerritory, rightsRegistry: config.rightsRegistry || undefined });
        } catch (e) {
            cached = { key, error: `Corpus unavailable: ${e.message}` };
            return cached;
        }
        cached = { key, corpus, pool: filterPool(buildCompositionPool(corpus.rawLines), config.lyricsContentPolicy) };
    }
    return cached;
}

function provenance(c) {
    return { engine: `hum nextline ${NEXTLINE_VERSION}`, corpus: config.spitfireCorpus, publication: c.corpus.publication || 'research-only', lines: c.pool.lines.length, content_policy: config.lyricsContentPolicy, external_llm: false };
}

function draftFrom(body) {
    const lines = Array.isArray(body?.lines) ? body.lines.slice(0, 64).map((l) => String(l ?? '').slice(0, 300)) : null;
    if (!lines || !lines.length) return { error: 'Send the draft as lines: [..].' };
    const keywords = Array.isArray(body.keywords) ? body.keywords.slice(0, 12).map((k) => String(k).slice(0, 40)) : [];
    return { lines, keywords };
}

export function spitfireRouter() {
    const r = express.Router();
    // warm the rhyme index and the corpus pool off the request path (first rhyme lookup builds the index)
    setTimeout(() => { try { suggestRhymes('night', { limit: 1 }); spitfireCorpus(); } catch { /* reported on first request */ } }, 0).unref?.();
    const ready = (res) => {
        const c = spitfireCorpus();
        if (c.error) { res.status(503).json({ error: c.error }); return null; }
        if (c.corpus.publication !== 'allowed' && !config.spitfireResearchLocal) {
            res.status(409).json({ error: 'The configured Spitfire corpus has no approved publication rights. Set SPITFIRE_CORPUS to an approved corpus.', provenance: provenance(c) });
            return null;
        }
        return c;
    };
    r.get('/info', (req, res) => {
        const c = spitfireCorpus();
        res.json(c.error ? { error: c.error } : { provenance: provenance(c), speech: 'Browser speech recognition. Some browsers send audio to their vendor for transcription. Hum stores no audio.' });
    });
    r.post('/candidates', (req, res) => {
        const c = ready(res); if (!c) return;
        const d = draftFrom(req.body); if (d.error) return res.status(400).json({ error: d.error });
        const slot = Number.isInteger(req.body.slot) && req.body.slot >= 0 && req.body.slot < d.lines.length ? req.body.slot : null;
        if (slot == null) return res.status(400).json({ error: 'slot must be an index into lines.' });
        const anchor = req.body.anchor ? String(req.body.anchor).slice(0, 40) : null;
        // exclude: texts already shown for this slot and draft state (Refresh asks for the next ones)
        const exclude = Array.isArray(req.body.exclude) ? req.body.exclude.slice(0, 400).map((t) => String(t).slice(0, 300)) : [];
        const out = nextLineCandidates(c.pool, { lines: d.lines, slot, keywords: d.keywords, rhyme: Boolean(req.body.rhyme), anchor, exclude, limit: Math.min(Number(req.body.limit) || 8, 20) });
        res.json({ ...out, slot, request_id: req.body.request_id ?? null, provenance: provenance(c) });
    });
    r.post('/fill', (req, res) => {
        const c = ready(res); if (!c) return;
        const d = draftFrom(req.body); if (d.error) return res.status(400).json({ error: d.error });
        res.json({ ...fillEmpty(c.pool, d), request_id: req.body.request_id ?? null, provenance: provenance(c) });
    });
    return r;
}
