# Spitfire P0 — failed first-use writing workflow

Date: 2026-12-12. Owner feedback: UI is poor and writing a line followed by asking for another line did not work. P0 is NOT accepted. Supersedes the prior usability protocol's assumption that the typed workflow is satisfactory; preserve the research experiments.

## Blocking source defect

The natural first-use path is type into line 1, then press Suggest line or Suggest rhyming line, without moving focus. In public/spitfire.js (suggest, lines 116–128), the selected row is sent as the target slot even when it contains text. In lyrics/nextline.js (defaultAnchor, lines 15–18; nextLineCandidates, lines 65–75), context is drawn exclusively from rows BEFORE slot. Thus slot 0 has no context and no default rhyme anchor. The selection handler inserts a candidate below a nonempty target, so the destination and generation context are inconsistent. The previous browser tests (test/spitfire-browser.test.js lines 63–67, 139–146) explicitly focus the next blank row first, masking the defect.

Fix: resolve the continuation destination before requesting candidates. If a user selects a nonempty line, use that line as the final context line and target the following position (reuse the next empty row or insert below the selected row without overwriting any existing row). If the selected row is empty, use preceding nonempty context. Handle last-row continuation by creating a virtual target or appending on acceptance. Derive default rhyme anchor from the same final context line. Use stable identities and draft revisions, preserve stale-response guards, and do not mutate text before acceptance. Make the requested action and destination clear in the UI. Keep existing fill semantics distinct.

## Engine limitation

server/spitfire.js defaults to a composition pool from the configured corpus (default builtin, 48 source lines); lyrics/nextline.js:35–56 and 82–95 retrieve/recombine source fragments and rank them by word overlap, meter and rhyme. This is not semantic continuation. A larger approved corpus may improve coverage, but is not a proven remedy for relevance. Do not substitute unrelated rhymes or claim original generation. Evaluate next-line usefulness independently of research song-form scores. Compare the current engine with a simple baseline and any proposed alternative using user-authored first lines spanning everyday topics, unfamiliar names, and diverse rhyme endings. Keep approved corpus restrictions and no external LLM dependency for this PoC unless owner explicitly changes scope.

## UX revision (proposed within existing P0 scope)

Writing is the primary surface. Put the verse editor first with a prominent Continue line and Continue with rhyme action adjacent to the line being written. Show the selected rhyme word automatically and editable when needed. Display a small set of selectable suggestions immediately beneath the source line, not in a disconnected control panel. One click accepts a candidate, advances focus, and keeps the previous text. Refresh and dismiss must be obvious. Compact microphone control and live rhyme words remain available without pushing the editor below the fold. Keywords, provenance, score diagnostics, export and clear are secondary controls. Preserve all existing POC requirements; no additional studio features.

## Required acceptance before reporting P0 complete

1. Start with a clean page. Type a novel first line. Without clicking a blank row, press Continue line. Verify via network trace that the exact first line is included in context, a candidate is visible, and accepting it fills the next line without altering the first.
2. Repeat with Continue with rhyme. Verify that the anchor is the last word of the written line, that returned candidates rhyme according to Hum, and that they are semantically useful or explicitly no match. Repeat with a manually chosen anchor.
3. Repeat with a selected middle nonempty row, existing following text, an empty row, and the final row. Verify no overwrite or stale results, correct destination and focus, and preservation of local draft.
4. Exercise the actual deployed browser UI at desktop and narrow mobile widths. Record screenshots and a screen recording of the natural workflow, plus actual generated outputs for at least 20 diverse, independently written lines. Measure useful suggestion rate, no-result rate, acceptance/rejection and time to useful result. Proposed pilot goal: at least one relevant, coherent, usable suggestion among top five for 80% of ordinary test prompts, assessed independently; calibrate and agree this target with owner before confirmatory testing. No claim based merely on candidate count.
5. Verify speech workflow with real microphone separately. Keep research-only corpora inaccessible to public users.
6. Return working URL, deployed commit, browser evidence and remaining limitations. Do not call the PoC accepted until owner can complete the workflow.

Source audit only: observed source proves context/destination mismatch but the user's exact line, deployed build and network response were not inspected. No runtime reproduction or implementation changes by the reviewer. Do not infer that this is the only cause of the user's reported experience.
