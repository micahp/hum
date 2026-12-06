// Thin wrapper over the Claude Messages API for the lyrics systems: structured
// output via zod, refusal fallback, and per-run usage/cost/latency accounting
// so the benchmark can report what each system costs.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';

export const DEFAULT_MODEL = process.env.LYRICS_MODEL || process.env.CLAUDE_MODEL || 'claude-opus-5-5';

// USD per million tokens (first-party API). Cache writes are billed at 1.25x input.
export const PRICING = {
    'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
    'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5 },
    'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5 },
    'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
    'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2 },
    'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

export function costOf(model, usage) {
    const p = PRICING[model] || PRICING[DEFAULT_MODEL] || PRICING['claude-opus-5-5'];
    const u = usage || {};
    return ((u.input_tokens || 0) * p.input
        + (u.cache_creation_input_tokens || 0) * p.input * 1.25
        + (u.cache_read_input_tokens || 0) * p.cacheRead
        + (u.output_tokens || 0) * p.output) / 1e6;
}

/** Accumulates usage across every call a system makes for one song. */
export class Meter {
    constructor() {
        this.calls = 0;
        this.input_tokens = 0;
        this.output_tokens = 0;
        this.cache_read_input_tokens = 0;
        this.cost_usd = 0;
        this.llm_ms = 0;
        this.steps = [];
    }

    add(step, model, usage, ms) {
        this.calls++;
        this.input_tokens += (usage?.input_tokens || 0) + (usage?.cache_creation_input_tokens || 0);
        this.output_tokens += usage?.output_tokens || 0;
        this.cache_read_input_tokens += usage?.cache_read_input_tokens || 0;
        const cost = costOf(model, usage);
        this.cost_usd += cost;
        this.llm_ms += ms;
        this.steps.push({ step, model, ms, cost_usd: round(cost, 5), output_tokens: usage?.output_tokens || 0 });
    }

    toJSON() {
        return {
            calls: this.calls, input_tokens: this.input_tokens, output_tokens: this.output_tokens,
            cache_read_input_tokens: this.cache_read_input_tokens, cost_usd: round(this.cost_usd, 5), llm_ms: this.llm_ms, steps: this.steps,
        };
    }
}

const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

export class LLMError extends Error {
    constructor(message, { refusal = false, cause } = {}) {
        super(message, { cause });
        this.refusal = refusal;
    }
}

let sharedClient = null;

/**
 * Create an LLM handle. `client` can be any object with `beta.messages.parse`
 * (see `mock.js` for an offline stand-in used by tests and `--mock` runs).
 */
export function createLLM({ client, model = DEFAULT_MODEL, effort = 'medium' } = {}) {
    const getClient = () => client || (sharedClient ||= new Anthropic());
    return {
        model,
        /**
         * One structured call.
         * @param {import('zod').ZodType} schema
         * @param {{ system: string, user: string, step?: string, effort?: string, maxTokens?: number, meter?: Meter }} req
         */
        async json(schema, { system, user, step = 'call', effort: e = effort, maxTokens = 12000, meter }) {
            const t0 = Date.now();
            let response;
            try {
                response = await getClient().beta.messages.parse({
                    model,
                    max_tokens: maxTokens,
                    betas: ['server-side-fallback-2026-07-01'],
                    fallbacks: 'default',
                    output_config: { effort: e, format: betaZodOutputFormat(schema) },
                    system,
                    messages: [{ role: 'user', content: user }],
                });
            } catch (err) {
                throw new LLMError(`${step}: ${describeError(err)}`, { cause: err });
            }
            meter?.add(step, response.model || model, response.usage, Date.now() - t0);
            if (response.stop_reason === 'refusal') {
                throw new LLMError(`${step}: declined (${response.stop_details?.category || 'refusal'})`, { refusal: true });
            }
            if (response.stop_reason === 'max_tokens') throw new LLMError(`${step}: output hit max_tokens`);
            if (!response.parsed_output) throw new LLMError(`${step}: no structured output (stop_reason ${response.stop_reason})`);
            return response.parsed_output;
        },
    };
}

export function describeError(err) {
    if (err instanceof Anthropic.AuthenticationError) return 'authentication failed (run `ant auth login` or set ANTHROPIC_API_KEY)';
    if (err instanceof Anthropic.RateLimitError) return 'rate limited';
    if (err instanceof Anthropic.APIError) return `API error ${err.status}: ${err.message}`;
    return err?.message || String(err);
}

/** Run async fns over items with a concurrency limit, preserving order. */
export async function pool(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const i = next++;
            out[i] = await fn(items[i], i);
        }
    });
    await Promise.all(workers);
    return out;
}
