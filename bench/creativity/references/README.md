# Contemporary LLM references for the C03/C08 dev pilot

Prompts: `../reference-prompts.jsonl` (60 prompts: 20 dev families x tasks T1+T3, T3, T2). The same
file is sent unchanged to every reference model. One answer per prompt, first attempt, no best-of-N,
no tools, no web, no access to any repo file.

| Reference | Model id | Date | Settings | Status |
|---|---|---|---|---|
| Claude Opus | claude-opus-5-5 (Opus 5.5) | 2026-12-11 | Claude Code subagent, default sampling (temperature not exposed), the prompts file only | done: `claude-opus-5-5.answers.jsonl`, scored `claude-opus-5-5.scored.json` |
| GPT-6.2 High | gpt-6.2, reasoning effort high | pending | no OpenAI key on this host | PENDING: run the prompts file, save `gpt-6.2-high.answers.jsonl` in the same format, then rerun `rate.js` (a new round id) |

Answer format, one line per prompt: `{"id":"d01-T3","answer":{"bar":"..."}}` (T1+T3 also has `ground`
and `correspondences`).

Caveats: the Opus reference, the oracle authoring agent and the diagnostic judge (Sonnet 5.5) are all
Claude models. Self-preference cannot be excluded until human raters and GPT-6.2 are in.
