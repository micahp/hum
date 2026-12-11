# Spitfire 2.0 — Product roadmap and initial proof of concept

Date: 2026-12-11
Status: Owner-approved direction: narrow PoC; full songwriting studio deferred.
Scope: product requirements, not a claim of implemented functionality.

## 1. Product direction

Spitfire is the artist-facing lyric-writing and freestyle assistant; Hum is the reusable computational linguistics engine. The long-term objective is an artist-controlled writing environment, not another prompt-to-audio generator. The original 2015 Spitfire is the starting point, not a requirement to port its old code.

References:
- Original Spitfire: https://github.com/oliveratutexas/Spitfire (index.html, js/main.js, package.json). The source uses browser speech recognition and last-word rhyme lookup; do not assume the old demo still works.
- DeepBeat: https://deepbeat.org/ (editable lyric lines, add line, suggest line, suggest rhyming line, keyword configuration, generate lyrics filling empty lines, save, clear).
- Hum engine: ../lyrics/README.md; ./RESEARCH-SPEC.md; ./REFERENTIAL-SPEC.md; ./CORPUS-ACQUISITION.md.

## 2. P0 — Initial PoC: original Spitfire + DeepBeat interface

Build ONE uncomplicated lyric workspace. No separate studio modes or advanced inspector. The user can speak, type, select suggestions and assemble a verse. Combine the reference interaction patterns, not their branding, source code or copyrighted lyric libraries.

### Functional requirements

| ID | Requirement | Acceptance |
|---|---|---|
| POC-01 | Microphone start/stop and speech transcription | Explicit permission; show listening/stopped/error state and latest transcript; stop releases capture; unsupported/denied microphone leaves typing usable. |
| POC-02 | Live rhyme suggestions for the last recognized word | Update from finalized or stable interim speech, with stale requests discarded; also accept a typed word; use actual Hum rhyme results, not static suggestions. |
| POC-03 | Editable, ordered lyric lines | Type/edit/add/remove lines; select active line; retain user-written text when suggestions arrive. Start with a simple verse, e.g. four rows, expandable to 16 or more. |
| POC-04 | Suggest line | Use preceding accepted lines and optional keywords as context, return selectable candidate next lines for the active slot; reject or refresh without changing the draft. |
| POC-05 | Suggest rhyming line | Use selected rhyme anchor (normally preceding line ending); use Hum phonetic scoring; show ranked candidates; report no suitable result honestly; insert only on selection. |
| POC-06 | Generate lyrics | Fill empty lines only using existing context; do not overwrite any nonempty line; provide cancel/error state and retain draft. This is an experimental baseline, not a guarantee of original songwriting. |
| POC-07 | Keywords | Add/remove optional topic words; pass into generation; do not falsely promise inclusion when the engine cannot express them. |
| POC-08 | Save/copy and clear | Export or copy plain text preserving order and line breaks; confirm destructive clear of nonempty draft. Local draft persistence is sufficient if used. No account required. |
| POC-09 | Speech-to-writing connection | A user may explicitly insert a captured phrase into the active line or use it as the rhyme anchor; listening never silently overwrites lyrics. |
| POC-10 | Real engine integration and safe corpus selection | Reuse existing Hum modules, expose only minimal candidate APIs if missing; show experimental engine/corpus provenance. Research-only inputs and outputs must remain private/local, never routed to audio providers or publication. Public PoC generation uses an approved corpus. No external LLM dependency. |

### Layout

Lightweight responsive single page: header/Spitfire wordmark; microphone and latest spoken phrase; compact rhyme suggestions; editable line list; suggest line, suggest rhyming line, add line; optional keywords; generate, save/copy, clear. Keep controls discoverable without a dashboard, project navigation, waveform or conceptual graph. A narrow mobile layout should retain readable rhyme words and usable text entry. Styling is a proposal, not a requirement to reproduce the old visual appearance exactly.

### Technical boundaries

- Reuse GET /api/lyrics/rhymes (server/app.js) and the existing rhyme/phonology implementation. Inspect its current single-word validation before wiring transcripts.
- Reuse compose.js and corpus.js; a dedicated context-aware next-line candidate adapter is needed if existing whole-song compose cannot satisfy POC-04/05. Do not pretend full-song generation with discarded lines is context-aware. Keep the frozen research baseline intact.
- Candidate generation must expose the actual scoring/constraints it uses; keyword and rhyme failures are explicit, not silently replaced with unrelated mock text.
- Browser speech recognition may use a browser/vendor service: disclose this, obtain permission and do not claim local/offline transcription unless verified. Typed fallback is required. No mic audio persisted by default.
- No dependence on R1–R4, concept-first architecture, new training data acquisition, audio synthesis, billing, or public publishing.
- Do not merge the research branch into main merely to ship the PoC. Keep research artifacts and evaluation holdouts intact.
- Existing MCFlow retrieval/recombination has high source-text overlap. Do not represent this PoC as original commercial-ready lyric generation. Enforce corpus usage boundaries and keep source-overlap reporting in research.

### Verification and stopping condition

Test typed flow end to end: enter two lines and keywords -> request candidates -> accept a rhyming line -> fill remaining empty lines -> export. Test speech flow in a supported browser with real microphone: start -> speak -> actual rhyme suggestions -> insert -> stop. Verify denied/unsupported mic, stale response after rapid input, no candidates, unavailable corpus, generation failure, and preservation of user text. Include real API integration tests, not only mocked UI and component tests.

Proposed pilot: 3–5 artists/listeners each complete a 4–16-line verse in one session; record time to first useful suggestion, acceptance/rejection rate, whether the assistance is useful, errors and latency. Proposed responsiveness goal for rhyme suggestions: p95 under 500 ms after stable transcript/typed word on a warm engine, measured separately from transcription latency. Measure before adding features; do not treat the target as already achieved. PoC is done when both core workflows work and evidence is recorded, even if autonomous lyric quality is still weak. Do not expand scope to compensate for poor candidate quality.

## 3. Later roadmap — full Spitfire studio

These are deferred capabilities, not P0 requirements. Each is subject to usefulness and engine evidence.

| Stage | Product capabilities | Dependency / gate |
|---|---|---|
| P1 | Intelligent writing notebook; rhyme highlighting, syllables/stress, cadence, section structure; selected-word inspector | Existing phonology/prosody engine and usable PoC; prove annotations aid writing |
| P2 | Dedicated performance/freestyle view; optional beat/bar alignment, transcript history, glanceable context-aware suggestions | Reliable speech path; measure actual timing and performance UX |
| P3 | Analyze view inspired by Hamilton rhyme visualizations; internal/mosaic rhyme topology, literary devices, subjects, conceptual connections, structural transfer | Existing graph and tested analysis; distinguish inferred text prosody from measured audio performance |
| P4 | Concept Explorer: subjects, entities, attributes, tenor/vehicle/shared ground, cultural references, metaphor and simile development, extended metaphor vocabulary | Independent comparison-pair and conceptual mapping benchmarks; R0 vs independently enabled referential/figurative variants |
| P5 | Concept-first generation and controlled rewrites preserving meaning, rhyme, cadence and meter; original verse/section/song generation | Human preference, semantic relevance, originality/source-overlap and structure guardrails; evidence over retrieval and simple baselines |
| P6 (optional) | Saved projects, richer mobile/recording-booth workflows, audio integration and export | Demonstrated artist demand; rights and product controls; no duplicate audio infrastructure |

Long-term interaction model: Write / Freestyle / Analyze, one shared lyric project, optional assistant. Concept Explorer may become a feature before full autonomous generation if it proves useful. Keep modules independently switchable; do not force the existing retrieval architecture or a large knowledge graph. The referential work should test both operands of comparisons, not just detect anchors or shared vocabulary.

## 4. Explicit exclusions from initial PoC

No full DAW, waveform editor, beat generation, audio rendering, library/social feed, login, subscription, multi-project dashboard, comprehensive lyric annotation view, concept explorer, metaphor graph, automatic cultural grounding, autonomous original-song quality claim, or new model architecture as a prerequisite. No requirement to preprocess larger raw corpora into full MCFlow annotation format.

## 5. Research in parallel

Corpus scaling, blind quality evaluation, R0–R4 ablations, and concept-first non-LLM generation are separate research tracks. Preserve the E0–E2 baseline. Integrate new capabilities only when independent evidence supports them. A useful artist tool and a better autonomous generator are distinct outcomes; neither should block the other unnecessarily.
