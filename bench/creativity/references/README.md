# Contemporary LLM references for the C03/C08 dev pilot

Prompts: `../reference-prompts.jsonl` (60 prompts: 20 dev families x tasks T1+T3, T3, T2). The same
file is sent unchanged to every reference model. One answer per prompt, first attempt, no best-of-N,
no tools, no web, no access to any repo file.

| Reference | Model id | Date | Settings | Status |
|---|---|---|---|---|
| Claude Opus | claude-opus-5-5 (Opus 5.5) | 2026-12-11 | Claude Code subagent, default sampling (temperature not exposed), the prompts file only | done: `claude-opus-5-5.answers.jsonl`, scored `claude-opus-5-5.scored.json` |
| GPT-6.2 High | openai/gpt-6.2-sol via OpenRouter, reasoning effort high | 2026-12-12 | `collect-openrouter.js`: one user message per prompt, no system prompt, no tools, default sampling, provider fallbacks off, one attempt per prompt (60/60 answered, 0 transport retries needed, $0.42). Served model recorded per prompt: openai/gpt-6.2-sol; OpenRouter provider label: Google | done: `gpt-6.2-high.answers.jsonl`, raw responses and usage `gpt-6.2-high.meta.jsonl`, `gpt-6.2-high.manifest.json`, scored `gpt-6.2-high.scored.json` |

Answer format, one line per prompt: `{"id":"d01-T3","answer":{"bar":"..."}}` (T1+T3 also has `ground`
and `correspondences`).

Caveats: the Opus reference, the oracle authoring agent and the diagnostic judge (Sonnet 5.5) are all
Claude models. Self-preference cannot be excluded until human raters and GPT-6.2 are in.

GPT-6.2 notes (2026-12-12): Codex CLI with the ChatGPT account refused `gpt-6.2`. OpenRouter has no plain
"gpt-6.2"; it lists sol, sol-pro, astra and astra-pro variants. The owner chose `openai/gpt-6.2-sol`.
"High" is the reasoning effort. The answers file is used as returned; nothing was edited or re-asked.
The blind round with both references is `../rating-r3` (round r2 is kept; it had only AI votes).
