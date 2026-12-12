# hum

**A computational linguistic creativity research engine, using rap as its primary benchmark.**

Rap is the experimental environment. Computational linguistic creativity is the research subject. Hum is the research engine. [Spitfire](docs/SPITFIRE-ROADMAP.md) is the practical application.

Hum investigates whether explicitly modeling sound, rhythm, meaning and conceptual relationships can produce original, controllable creative language. The goal is not simply to generate songs, but to understand and test the mechanisms that make linguistic expression creative.

## Research and product documentation

| Document | Purpose |
|---|---|
| [Computational Linguistic Creativity Benchmark](docs/CREATIVITY-BENCHMARK.md) | Overarching research direction, eight benchmark dimensions, escalating creative constraints, competitive baselines and evaluation protocol |
| [Research Specification](docs/RESEARCH-SPEC.md) | Research mission, phonological modeling, sub-line composition, empirical results and reproducible experiments |
| [Referential Grounding Specification](docs/REFERENTIAL-SPEC.md) | Subjects, entities, attributes, conceptual relationships, metaphor/simile mappings and concept-first generation experiments |
| [Corpus Acquisition](docs/CORPUS-ACQUISITION.md) | Data provenance, usage rights, corpus construction and scaling experiments |
| [Spitfire 2.0 Roadmap](docs/SPITFIRE-ROADMAP.md) | Initial Spitfire + DeepBeat PoC requirements and subsequent artist-facing capabilities |
| [Creativity Development Pilot](docs/CREATIVITY-PILOT.md) | C03/C08 development experiments and limitations |
| [Creativity Pilot & Spitfire P0 Audit](docs/CREATIVITY-PILOT-AUDIT.md) | Open audit findings, pinned source references and required verification |
| [Spitfire P0 Status](docs/SPITFIRE-P0-STATUS.md) | Implementation status and outstanding acceptance tests |
| [Lyrics Engine](lyrics/README.md) | Engine modules, CLI and technical documentation |

## Research direction

The standalone engine is non-LLM. DeepBeat-inspired retrieval and Hum's sub-line composer are preserved as baselines; concept-first generation is an experimental alternative, not an established replacement. Contemporary LLMs and human lyricists provide competitive references, with hybrid constraint experiments also in scope. The benchmark distinguishes phonological, prosodic, analogical, lexical, cultural, extended-metaphor, discourse and joint creativity. Structural performance alone is not evidence of originality or good songwriting; human evaluation and architectural comparisons remain necessary.

Spitfire's initial PoC is deliberately narrow: microphone-driven rhyme suggestions plus an editable DeepBeat-style lyric workspace. The broader writing studio and semantic features are roadmap items, not prerequisites for the PoC.

## Existing demo application

The repository also contains an existing prompt-to-song demo, described below. This is distinct from the planned Spitfire PoC.

Make a song from a sentence. Describe it (or bring your own lyrics), and hum composes structured lyrics locally with its computational sub-line phonological engine (zero external LLM dependency), then records two takes with Stable Audio 3, or with ElevenLabs Music when you want sung vocals.

The look is borrowed from [gppls daily](https://micahp.github.io/gppls-daily/): white canvas, grey chrome, heavy black type, black pill buttons, rounded artwork, a floating mini player and a full-screen Now Playing sheet.

```
npm install
npm start            # http://localhost:3000
npm test
```

It runs with **no keys at all**: a built-in demo synth makes placeholder audio and a template writes placeholder lyrics, so you can try every flow locally. Add keys to `.env` (see `.env.example`) for real songs.

## User flows

**Create** (home)
- **Simple**: one box, "A song about…", with idea chips to start from. Toggle *Instrumental*, pick a length (0:30 to 3:00), press **Create**. hum spends 10 credits and starts **2 takes** of the same song. They appear right away under *Recent* with live status (*Writing…*, then *Recording…*). When the first is ready, a toast offers **Play**.
- **Custom**: Lyrics (type your own, or **Write for me** from a one-line "what's it about"), Style (free text plus tag chips), optional Title. Blank fields get filled in by the writer.
- The draft is kept per tab, so leaving and coming back doesn't lose your lyrics.

**Library**
- All / Liked / Public filters, grid or list view (as in gppls daily), Play and Shuffle for the whole list.
- Tap the artwork to play; tap the title to open the song.
- Every song has a **⋯** menu: Play, Like, Remix, Reuse prompt, Publish/Make private, Rename, Share, Download, Delete.

**Song page** (`/song/:id`)
- Cover, title (pencil to rename inline), Play / Remix / Like.
- Lyrics with section headings, the other take(s) from the same batch, and details (style, prompt, remix-of link, which model made it, plays and likes when public).

**Remix** (`/create?remix=:id`)
- Start from any finished song, yours or a public one. Change the style, say what should change, and with Stable Audio set how far to take it (*Close* ↔ *Reimagined*, which maps to audio-to-audio `strength`). It makes 2 new takes linked back to the original.

**Explore**
- Public songs, *Trending* (likes and plays, decayed by age) or *New*, with search across titles, styles and handles.

**Publishing and accounts**
- Everyone starts anonymous: a random id in an httpOnly cookie, 50 credits a day, no sign-up.
- The first time you publish, hum asks for a handle (3–20 characters). Public songs show `@handle`.

**Credits**
- 5 credits per take (10 per Create), 50 a day by default. Failed takes are refunded automatically, including takes interrupted by a server restart.

**Now Playing**
- The gppls daily player: queue, shuffle, repeat, seek, volume, media keys and lock-screen controls. It adds Like, Remix and Share buttons, and the song's lyrics.

## How generation works

```
POST /api/songs ──► credits deducted, 2 takes inserted (status: queued)
                    │
                    ▼  background queue (3 batches at a time)
              writing     computational sub-line composer (or template) → title, style tags, lyrics, sound prompt
                    │     one plan is shared by both takes, like two takes of one song
                    ▼
              generating  provider per take, each with its own seed
                    │
                    ▼
              ready | failed (credits refunded)
```

The client polls `GET /api/songs?ids=…` every 2.5s while anything is pending.

**Which model makes the audio** (`server/providers/index.js`):

| Request | Stable Audio key only | ElevenLabs key only | Both | Neither |
|---|---|---|---|---|
| Song with lyrics | Stable Audio (instrumental; lyrics kept, UI says "not sung") | ElevenLabs, sung | ElevenLabs, sung | demo synth |
| Instrumental | Stable Audio | ElevenLabs (`force_instrumental`) | Stable Audio | demo synth |
| Remix | Stable Audio audio-to-audio | ElevenLabs (new take) | Stable Audio audio-to-audio | demo synth |

Stable Audio 3 doesn't sing. That's why there's a separate vocals provider: with Stable Audio alone you get instrumentals plus the written lyrics.

- **Stable Audio 3**: `POST /v2beta/audio/stable-audio/text-to-audio` (or `audio-to-audio`) as multipart, then poll `GET /v2beta/audio/results/{id}` until it returns 200. Moderation (403) and copyright (422) rejections turn into friendly messages. 8 Stability credits per generation; failures aren't charged.
- **ElevenLabs Music**: `POST /v1/music` with a `composition_plan`. Lyrics are split on `[Section]` markers into sections, each sized by its line count, within the API limits (3–120s per section, 30 lines, 200 characters per line).
- **Computational Songwriter** (`server/writer.js`): Runs 100% locally using the sub-line prosodic & phonological graph composer (`LYRICS_SYSTEM=subline`, or `deepbeat` / `template`) with zero external LLM API keys, recording full generation provenance (`writerMeta`) on every song record.

## Lyrics engine & Computational Linguistics Research

`lyrics/` is a standalone, zero-LLM computational linguistics and phonology engine (see [`lyrics/README.md`](lyrics/README.md) and [`docs/RESEARCH-SPEC.md`](docs/RESEARCH-SPEC.md)).

- **Phonology & Empirical Rhyme Model**: CMUdict + slang/morphology/G2P + Hirjee & Brown (2009, 2010) symmetric phoneme $\log_2$-odds matrices fitted on **MCFlow** (Condit-Schultz 2016; 95 train songs / 36 artists, validated on 29 held-out songs across 9 unseen artists).
- **6-Scale Sub-Line Lyrical Graph**: Represents phonemes, syllables, words, sub-line prosodic phrases (caesurae), lines, and sections with typed phonetic, cross-word mosaic compound rhyme, alliteration, and metrical parallelism edges.
- **Composition & Structural Transfer**: Compares `line-random`, `deepbeat` (Malmi et al. 2016 line-level baseline), `subline` (sub-line prosodic-phrase graph composition), and `structural-transfer` (0% content-word overlap skeleton transfer).
- **Benchmark** (`bench/`): Immutable SHA-256 configuration manifests, paired nonparametric bootstrap 95% confidence intervals, and cluster-robust human preference tallying.
- **In the app**: Custom mode shows a live structural conformance check under the lyrics and offers phonological rhymes; the song page has a **Rhymes** toggle that colors rhyme families.

```
npm run lyrics -- analyze song.txt --genre hip-hop
npm run lyrics -- graph song.txt --genre hip-hop
npm run lyrics -- rhymes decision
npm run lyrics -- eval-mcflow data/mcflow/Humdrum
npm run bench -- --limit 30 --k 24
```

## Project layout

```
server/
  index.js          boot, refunds interrupted takes
  app.js            Express routes, anonymous cookie identity, writer rate limit
  songs.js          users, credits, songs, likes, explore ranking, the job queue
  writer.js         computational sub-line songwriter + offline template
  db.js             SQLite schema (node:sqlite, no native deps)
  providers/
    stability.js    Stable Audio 3
    elevenlabs.js   ElevenLabs Music (vocals)
    demo.js         deterministic offline synth (WAV)
    index.js        provider routing
public/
  index.html        shell, icon sprite, mini player, Now Playing, sheet, dialog
  app.css           gppls daily styles + hum components
  app.js            router, views, polling, player
lyrics/             6-scale phonological/prosodic lyric graph, MCFlow ingest, sub-line composer, CLI
bench/              benchmark prompts, runner, blind comparison page, vote tally
test/               node:test — API flows, provider request shapes, writer, lyrics engine
```

## API

| Method | Path | |
|---|---|---|
| GET | `/api/me` | credits, handle, server capabilities |
| POST | `/api/me` | `{ handle }` |
| POST | `/api/write` | `{ idea, title?, style? }` → `{ title, style, lyrics, lyricsInfo }` (free, 6/min) |
| POST | `/api/lyrics/analyze` | `{ lyrics, style?, title? }` → `{ analysis }` (rhyme scheme, families, syllables, devices, score) |
| GET | `/api/lyrics/rhymes` | `?word=door&syllables=1` → ranked rhymes (perfect, near, slant) |
| POST | `/api/songs` | simple `{ mode, description, instrumental, duration }`, custom `{ mode: "custom", title, style, lyrics }`, remix `{ parentId, style, description, remixStrength }` |
| GET | `/api/songs` | mine; `?scope=liked`; `?ids=a,b` for polling |
| GET/PATCH/DELETE | `/api/songs/:id` | PATCH `{ title }` or `{ isPublic }` (428 if you have no handle yet) |
| POST | `/api/songs/:id/like` | toggle |
| POST | `/api/songs/:id/play` | counts plays by other people |
| GET | `/api/songs/:id/audio` | range requests; `?download=1` |
| GET | `/api/explore` | `?sort=trending\|new&q=` |

## Deploying

It's one Node process with a SQLite file and an audio folder under `DATA_DIR`. Any host with a persistent disk works (Fly.io volume, Railway, Render disk, a VPS). Requires Node 22.13+.

## Existing demo application backlog

These are historical demo-app enhancement ideas, not Spitfire PoC requirements or the research roadmap. See [Spitfire roadmap](docs/SPITFIRE-ROADMAP.md) and [creativity benchmark](docs/CREATIVITY-BENCHMARK.md) for current direction.

- Real accounts (email magic link or OAuth) so libraries survive cleared cookies and work across devices, plus abuse limits per IP.
- Buying credits (Stripe), since each take costs real money upstream.
- Object storage (S3/R2) for audio instead of local disk.
- **Extend**: continue a song from its last 30 seconds (Stable Audio inpaint).
- Train a specialized lyrics model from annotated, licensed lyrics (see `lyrics/README.md`) and add it to the benchmark.
- Generated cover art; today covers are colour gradients seeded from the title.
- Stems and WAV export.
- Server-sent events instead of polling.
