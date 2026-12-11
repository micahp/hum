# External LLM reference cohort (fixed)

`llm-cohort.jsonl` is a FIXED reference cohort for blind human evaluation and for the source-overlap
control. Hum does not call any LLM. This file is static data; nothing in Hum regenerates it.

| Field | Value |
|---|---|
| Model | `claude-opus-5-5` (Anthropic), run as a Claude Code subagent with no repo context |
| Date | 2026-12-10 |
| Instructions | `cohort-instructions.jsonl`: one fixed instruction per prompt, built from the 50 prompts of the E0-E2 runs (genre, brief, the same section form Hum's `subline` seed 0 produced, and the prompt's scheme / syllable targets) |
| Protocol | one first attempt per prompt, in file order; no best-of-n, no revision, no cherry-picking; the agent could read only the instruction file |
| Not controlled | sampling temperature and system prompt of the host tool (not exposed); the model is an LLM with very broad training data, so it is a reference point, not a matched baseline |
| Rows | 50, ids equal to the instruction file in order (checked) |

Use:

```bash
node bench/blind.js bench/runs/E2-mcflow-all --systems deepbeat,subline,template,ref:llm-cohort \
  --reference bench/reference/llm-cohort.jsonl --out bench/runs/blind-round1
node bench/overlap-audit.js bench/runs/E2-mcflow-all --reference bench/reference/llm-cohort.jsonl
```

Do not edit the rows. A new cohort (another model, another date) is a new file with its own row in this table.
