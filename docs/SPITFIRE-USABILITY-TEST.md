# Spitfire P0: microphone and artist usability test protocol

Status: ready to run. Nothing in this protocol has been run with a real microphone or a real artist yet.
Scope is P0 only: [SPITFIRE-P0-STATUS.md](SPITFIRE-P0-STATUS.md). No new features are tested.

## 1. Setup (operator)

1. Use the approved builtin corpus. Do not use a research-only corpus with artists.
   `SPITFIRE_CORPUS=builtin npm start`. The start log must NOT say "LOCAL RESEARCH SERVER".
2. Open `/spitfire.html` in desktop Chrome or Edge (they have Web Speech recognition). Also try Safari
   on iOS and Firefox to record "unsupported" behaviour.
3. Speech goes to the browser vendor for transcription. Tell the artist this before they start, and get
   consent for that and for the observer notes. Hum stores no audio and no draft on the server.
4. Clear the draft (Clear) between participants. The draft is in the browser's localStorage only.
5. Record: browser and version, OS, microphone type, room noise (quiet / some / loud).

## 2. Microphone acceptance checks (operator, before artists)

Record pass or fail and a note for each.

| # | Check | Pass when |
|---|---|---|
| M1 | Start mic, permission prompt, allow | State shows "listening"; button says "Stop mic" |
| M2 | Say a line | Transcript appears; rhymes for its last word appear within about 1 s of the final result |
| M3 | Insert spoken line | It goes into the active line if empty, else a new line below; no typed text changes |
| M4 | Use as anchor | The anchor field gets the last spoken word; rhymes update |
| M5 | Stop mic | State "stopped"; no further transcript or edits |
| M6 | Permission denied (block the mic in site settings) | Message "microphone permission denied; type instead"; typing still works |
| M7 | Unsupported browser (Firefox) | Mic button disabled with a message; typing works |
| M8 | Silence for 10 s | "no speech heard" or stays listening; no edit to the draft |
| M9 | Speak, then type in a line before the rhymes arrive | Typed text is never replaced; stale rhymes do not apply |
| M10 | Speak while Generate is running | Generate is cancelled or applies nothing if the draft changed (B2 rule) |

Automated tests already cover the stale-answer rules with a real headless browser
(`test/spitfire-browser.test.js`, run with `HUM_PLAYWRIGHT=<path to playwright> npm test`). They do not
use a real microphone.

## 3. Artist session (20 to 30 minutes, one artist, one observer)

Think aloud. The observer does not help unless the artist is stuck for 60 s (record it as an assist).

| Task | Instruction to the artist | Record |
|---|---|---|
| T1 | "Write two lines about something from your week, speaking or typing." | time, mic or typing, errors |
| T2 | "Get a suggestion for the next line and use one if you like it." | used Refresh? picked? why / why not |
| T3 | "Get a line that rhymes with your last line." | anchor understood? quality comment |
| T4 | "Add two keywords and get suggestions again." | did keywords show up? message about unmatched keywords understood? |
| T5 | "Fill the empty lines, then change anything you want." | confirmed that own lines did not change? |
| T6 | "Copy or save your verse." | success |

After the session ask, on a 1 to 5 scale: ease of use; usefulness of suggestions; trust that it does not
change their words; would they use it again. Then one open question: "What would you change first?"

## 4. What to log

The observer writes a session sheet (no audio). Per task: start and end time, success (yes, with
assist, no), errors seen on screen, quotes. Per suggestion list: picked (yes/no), Refresh count. Never copy
the artist's lyrics into the sheet without separate consent.

## 5. Latency

Measured 2026-12-12 on this host, builtin corpus (48 lines), private server, HTTP round trip, 200
calls per endpoint (`bench/spitfire/latency.js`, result in `bench/spitfire/results/`):

| Endpoint | p50 ms | p95 ms | max ms |
|---|---|---|---|
| rhymes | 46.8 | 129.8 | 235.2 |
| candidates | 77.3 | 190.0 | 268.6 |
| candidates (rhyme) | 26.8 | 71.4 | 146.5 |
| fill (50 calls) | 35.6 | 105.2 | 140.5 |

The host was under other load (load average about 4). Measure again on the test machine with
`node bench/spitfire/latency.js --base <url> --rounds 200` and record it with the session sheets. Speech
recognition latency is the browser's and is not in these numbers.

## 6. Pass criteria for P0 acceptance

- M1 to M10 all pass in Chrome desktop. M6 and M7 pass with their messages.
- Across at least 3 artists: no case where the app changed text the artist wrote; T1, T5 and T6 done
  without assist by every artist.
- p95 under 500 ms for every endpoint on the test machine.
Suggestion quality is recorded but is not a P0 pass criterion.
