// Research-only access boundary (audit B4). A server that serves research-only material (Spitfire with
// SPITFIRE_RESEARCH_LOCAL=1 on a corpus without publication rights, or the Hum writer on a research-only
// LYRICS_CORPUS) must be a genuinely local research server:
//   1. it binds the loopback interface only, and refuses to start on any other HOST;
//   2. every request must come from a loopback socket address (req.socket.remoteAddress, never req.ip,
//      which trusts X-Forwarded-For);
//   3. a request that carries any forwarding header is refused, because a local reverse proxy or tunnel
//      (cloudflared, nginx, ngrok) connects from loopback on behalf of remote clients;
//   4. the Host header must name localhost, 127.0.0.1 or [::1] (blocks DNS rebinding from a web page).
// It fails closed: when research mode cannot be ruled out, the local-only rules apply.
import { config } from './config.js';
import { loadCorpus } from '../lyrics/corpus.js';
import { corpusPublication, writerEnabled } from './writer.js';

const FORWARD_HEADERS = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip', 'x-client-ip', 'cf-ray', 'x-original-forwarded-for', 'fastly-client-ip'];
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isLoopbackAddress(a) {
    const s = String(a || '').toLowerCase();
    return s === '::1' || s === '127.0.0.1' || /^127\.\d+\.\d+\.\d+$/.test(s) || /^::ffff:127\.\d+\.\d+\.\d+$/.test(s);
}
export const isLoopbackHost = (h) => ['127.0.0.1', '::1', 'localhost'].includes(String(h || '').toLowerCase());

let memo = null;
function spitfireResearchOnly() {
    if (!config.spitfireResearchLocal) return false;
    const key = `${config.spitfireCorpus}|${config.publicationTerritory}|${config.rightsRegistry}`;
    if (memo?.key !== key) {
        let v;
        try { v = loadCorpus(config.spitfireCorpus, { mcflowDir: config.mcflowDir, territory: config.publicationTerritory, rightsRegistry: config.rightsRegistry || undefined }).publication !== 'allowed'; } catch { v = false; }
        memo = { key, v };
    }
    return memo.v;
}
function writerResearchOnly() {
    if (!writerEnabled()) return false;
    try { return corpusPublication() !== 'allowed'; } catch { return true; }
}

/** Does this server currently serve research-only material? */
export function researchMode() {
    return { spitfire: spitfireResearchOnly(), writer: writerResearchOnly(), get any() { return this.spitfire || this.writer; } };
}

/** Why a request may not reach research-only material, or null when it may. */
export function localOnlyRefusal(req) {
    if (!isLoopbackAddress(req.socket?.remoteAddress)) return 'remote client';
    const fwd = FORWARD_HEADERS.find((h) => req.headers[h] != null);
    if (fwd) return `forwarded request (${fwd})`;
    const host = String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
    if (!LOCAL_HOSTS.has(host)) return `host ${host || '(none)'}`;
    return null;
}

/** Express middleware: in research mode, only direct local requests pass. */
export function researchBoundary({ mode = researchMode } = {}) {
    return (req, res, next) => {
        if (!mode().any) return next();
        const why = localOnlyRefusal(req);
        if (!why) return next();
        res.status(403).json({ error: 'This Hum server is a local research server (research-only corpus). It answers direct requests from this machine only.', reason: why });
    };
}

/**
 * The interface to listen on. Research mode: loopback only, and a non-loopback HOST is an error.
 * Otherwise HOST, or every interface when HOST is unset (unchanged default).
 */
export function listenHost({ research = researchMode().any, host = config.host } = {}) {
    if (!research) return host || undefined;
    if (host && !isLoopbackHost(host)) throw new Error(`Research mode (research-only corpus) may only listen on loopback, not HOST=${host}. Unset HOST or use 127.0.0.1.`);
    return host || '127.0.0.1';
}
