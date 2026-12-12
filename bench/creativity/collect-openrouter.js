#!/usr/bin/env node
// Collect an LLM reference cohort through OpenRouter, following references/README.md: the frozen prompts
// file sent unchanged, one prompt per request as a single user message, no system prompt, no tools, no
// web, default sampling, one attempt per prompt (no best-of-N, no retry on content). A transport error
// (HTTP 429/5xx, timeout) is retried up to 3 times; a prompt that still fails is recorded as an error,
// never filled in.
//
//   OPENROUTER_API_KEY=... node bench/creativity/collect-openrouter.js --model openai/gpt-6.2-sol --effort high --name gpt-6.2-high
//
// Writes references/<name>.answers.jsonl ({id, answer}) and references/<name>.meta.jsonl (per prompt:
// requested and served model, provider, usage, finish reason, raw content, error) and
// references/<name>.manifest.json (prompts file hash, settings, dates, counts).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { root, fileEntry } from './manifest.js';

const { values: a } = parseArgs({ options: { model: { type: 'string' }, effort: { type: 'string', default: 'high' }, name: { type: 'string' }, concurrency: { type: 'string', default: '4' }, limit: { type: 'string' }, 'out-dir': { type: 'string' } } });
if (!a.model || !a.name) throw new Error('--model and --name are required');
const key = process.env.OPENROUTER_API_KEY;
if (!key) throw new Error('OPENROUTER_API_KEY is not set');
const promptsFile = path.join(root, 'bench/creativity/reference-prompts.jsonl');
const allPrompts = fs.readFileSync(promptsFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const prompts = a.limit ? allPrompts.slice(0, Number(a.limit)) : allPrompts; // --limit: smoke test only, never a cohort
const dir = a['out-dir'] ? path.resolve(a['out-dir']) : path.join(root, 'bench/creativity/references');
if (a.limit && !a['out-dir']) throw new Error('--limit is a smoke test: give --out-dir outside references/');
fs.mkdirSync(dir, { recursive: true });
const out = { answers: path.join(dir, `${a.name}.answers.jsonl`), meta: path.join(dir, `${a.name}.meta.jsonl`), manifest: path.join(dir, `${a.name}.manifest.json`) };
for (const f of Object.values(out)) if (fs.existsSync(f)) throw new Error(`${path.relative(root, f)} exists: a cohort is collected once; move it aside explicitly to recollect`);

/** The answer object from the model's text: the first JSON object in it, else the whole text as the bar. */
export function parseAnswer(content) {
    const s = String(content ?? '').trim();
    const m = s.match(/\{[\s\S]*\}/);
    if (m) { try { const o = JSON.parse(m[0]); if (o && typeof o === 'object') return { answer: o, parsed: true }; } catch { /* fall through */ } }
    return { answer: { bar: s || null }, parsed: false };
}

async function ask(p) {
    const body = { model: a.model, messages: [{ role: 'user', content: p.prompt }], reasoning: { effort: a.effort }, provider: { allow_fallbacks: false } };
    let last = null;
    for (let attempt = 1; attempt <= 4; attempt++) {
        try {
            const r = await fetch('https://openrouter.ai/api/v1/chat/completions', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'hum creativity reference' }, body: JSON.stringify(body), signal: AbortSignal.timeout(300_000) });
            const j = await r.json().catch(() => null);
            if (r.status === 429 || r.status >= 500 || !j) { last = `HTTP ${r.status}`; await new Promise((s) => setTimeout(s, 2000 * attempt)); continue; }
            if (!r.ok || j.error) return { id: p.id, error: j?.error?.message || `HTTP ${r.status}`, attempts: attempt };
            const c = j.choices?.[0];
            return { id: p.id, served_model: j.model, provider: j.provider ?? null, finish_reason: c?.finish_reason ?? null, usage: j.usage ?? null, content: c?.message?.content ?? null, attempts: attempt, response_id: j.id };
        } catch (e) { last = String(e.message || e); await new Promise((s) => setTimeout(s, 2000 * attempt)); }
    }
    return { id: p.id, error: `transport: ${last}`, attempts: 4 };
}

const started = new Date().toISOString();
const results = new Array(prompts.length);
let next = 0;
await Promise.all(Array.from({ length: Number(a.concurrency) }, async () => { while (next < prompts.length) { const i = next++; results[i] = await ask(prompts[i]); process.stderr.write(`${prompts[i].id} ${results[i].error ? `ERROR ${results[i].error}` : 'ok'}\n`); } }));
const answers = results.filter((r) => !r.error).map((r) => ({ id: r.id, ...parseAnswer(r.content) }));
fs.writeFileSync(out.answers, answers.map((x) => JSON.stringify({ id: x.id, answer: x.answer })).join('\n') + '\n');
fs.writeFileSync(out.meta, results.map((r) => JSON.stringify({ ...r, parsed_json: r.error ? null : parseAnswer(r.content).parsed })).join('\n') + '\n');
const manifest = {
    name: a.name, route: 'OpenRouter chat completions', requested_model: a.model, reasoning_effort: a.effort, served_models: [...new Set(results.map((r) => r.served_model).filter(Boolean))],
    providers: [...new Set(results.map((r) => r.provider).filter(Boolean))], settings: 'single user message, no system prompt, no tools, default sampling, provider fallbacks off, one attempt per prompt (transport retries only)',
    prompts: fileEntry(promptsFile), started_at: started, finished_at: new Date().toISOString(),
    counts: { prompts: prompts.length, answered: answers.length, errors: results.filter((r) => r.error).length, unparsed_json: answers.filter((x) => !x.parsed).length },
    limitations: 'OpenRouter is an intermediary: the served model id and provider are recorded per prompt. Sampling settings beyond reasoning effort are the provider defaults.',
};
fs.writeFileSync(out.manifest, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify(manifest.counts), manifest.served_models.join(','));
