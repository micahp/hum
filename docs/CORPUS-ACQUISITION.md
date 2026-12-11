# Corpus acquisition (Workstream B)

Status as of 2026-12-10. Scope: find larger ORDERED-TEXT lyric corpora with documented usage
rights, ingest the rights-clear ones without MCFlow-style annotation, and set up nested corpus
scaling experiments that separate corpus SIZE from corpus COMPOSITION.

## 1. Result in short

- No rights-clear rap corpus exists among the sources checked. Every large rap or modern lyric
  set found (Genius, Kaggle and Hugging Face scrapes) holds copyrighted lyrics that the uploader
  cannot license. The only rap text in the experiments is MCFlow, under the same local,
  research-only terms the repo already uses.
- Two sources are rights-clear and were downloaded and ingested:
  - **Project Gutenberg, 9 song books published 1860 to 1922** (US public domain): 1,414 songs,
    30,077 usable lines, 215,079 words, source line breaks kept. Genres: folk (African American
    folk rhyme and song, cowboy ballads), 1860s popular song, hymns. **None of it is rap.**
  - **UVA Public Domain Song Anthology** (CC0 deposit of pre-1925 songs): 322 songs with lyrics,
    18,810 words. Ordered text, but **the source has no lyric line breaks** (one syllable per
    note in MusicXML), and it is mostly refrains. It is ingested and kept, but excluded from the
    scaling ladders by default.
- Nested ladders are built and verified: `rap` (1.3k to 5k lines), `mixed` (50% rap,
  1.3k to 10k lines), `nonrap` (1.3k to 20k lines). The 5k-line rung of each ladder is the
  fixed-size composition arm.
- Smoke run: `nonrap-S1` (65 songs, 1,316 lines) loads and runs end to end in `bench/run.js`.

## 2. What I measured versus what sources claim

All counts in this document marked **measured** were taken by me on 2026-12-10 from the files I
downloaded, with the scripts in `corpus/`. Counts marked **claimed** come from the source's own
page and were not checked unless stated.

| Quantity | Measured | Claimed by source |
|---|---|---|
| UVA PDSA songs | 348 MusicXML files listed by the Dataverse API (1,048 files total: 349 pdf, 348 sib, 348 xml, 3 rtf); 322 have lyric elements; 26 have none | "348 songs" (UVA/Aperio announcement); "370 tunes" (MLA announcement, per search result, not opened) |
| UVA PDSA license | API field `license.name = "CC0 1.0"`, dataset version 1.1, released 2023-09-22 | "free of copyright restrictions" |
| Gutenberg catalog | 79,769 rows in `pg_catalog.csv.gz`; 344 English text books with a song, ballad, hymn or nursery-rhyme subject | n/a |
| Gutenberg 9 books | 1,414 songs, 30,077 usable lines (table in section 5) | tables of contents (compared in section 5) |
| MCFlow train export | 95 songs, 5,227 usable lines via `jsonl:` (equal to the built-in `mcflow-train` loader since the section 9 fix) | 95 train songs |
| rajtripathi/5M-Songs-Lyrics | not downloaded; HF API `usedStorage` = 11,683,316,506 bytes | "50 million rows" (card) |

"Usable line" means a line that `lyrics/corpus.js` keeps: not blank, not a section marker, at
least 4 words. It is the size unit everywhere below.

## 3. Source audit

Verdict key: **clear** = I found a primary rights statement and the underlying lyrics are
public domain (US) or openly licensed by the rights holder. **unclear** = rights cannot be
settled per item without more work. **not usable** = copyrighted lyrics without a license from
the rights holder, or terms forbid this use.

| Source | Size | Format | Ordered text | Line breaks kept | Provenance | License evidence (quoted, URL) | Verdict | Genre fit |
|---|---|---|---|---|---|---|---|---|
| UVA Public Domain Song Anthology (Berger and Israels, Aperio / UVA Library 2020) | measured: 322 songs with lyrics, 18,810 words | MusicXML 3.0 lead sheets (also PDF, Sibelius) | yes | **no**: syllable-per-note underlay; verses only, no line ends | Editors' new arrangements of songs they selected as US public domain; files exported from Sibelius 2019-11 | Dataverse API, `https://dataverse.lib.virginia.edu/api/datasets/:persistentId/?persistentId=doi:10.18130/V3/C4RD06`: `"license":{"name":"CC0 1.0","uri":"http://creativecommons.org/publicdomain/zero/1.0"}`. Announcement, `https://aperio.press/news/2020-03-17-public-domain-song-anthology/`: "The original songs and the anthology itself are in the public domain." | **clear (US)**; unclear outside the US (see 4.1) | Tin Pan Alley, early jazz and blues, hymns, parlor songs, pre-1925. Not rap. Short (median 54 words per song) |
| PubDomainOnly | not found | n/a | n/a | n/a | Two web searches for "PubDomainOnly" and "Pub Domain Only" returned no such site or dataset | none found | **not assessed**: I could not identify it. If the person has a URL, it can be audited the same way | n/a |
| Project Gutenberg song books (9 ingested, listed in section 5) | measured: 1,414 songs, 30,077 usable lines | plain text eBooks | yes | **yes** (source lines and stanza breaks) | Volunteer transcriptions (Distributed Proofreaders) of printed books, 1860 to 1922 | Each file: "This eBook is for the use of anyone anywhere at no cost and with almost no restrictions whatsoever." License 1.C: "Nearly all the individual works in the collection are in the public domain in the United States." 1.E.2: a work "derived from the public domain (does not contain a notice indicating that it is posted with permission of the copyright holder) ... can be copied and distributed to anyone in the United States". None of the 9 files carries a permission notice (checked by grep). `https://www.gutenberg.org/policy/license.html` | **clear (US)**: book publication years read from each title page are 1860 to 1922 (section 5) | Folk, 1860s popular song, hymns. Not rap. The Talley and Thomas books (African American folk rhyme and song, collected about 1900 to 1920) are the closest to rap in rhythm and rhyme density |
| Other Gutenberg song books (candidates, raw text downloaded, NOT ingested) | 14 books, 11 MB raw | plain text | yes | yes | Child-tradition ballads (Sidgwick 4 series, Bell, Old Ballads), Paterson Old Bush Songs 1905, Musa Pedestris (canting songs and slang rhymes 1536-1896), Newcastle Song Book 1842, St. Gregory Hymnal 1920, Anti-Slavery Harp 1848, Liberty Minstrel 1844, Slavery's Passed Away, Crosland English Songs and Ballads | same PG license | **clear (US)**, pending per-book title-page check | Ballad and folk; each needs its own split rule, so they were left for a later pass |
| Child, English and Scottish Popular Ballads (Gutenberg #44969, #47692, ...) | not measured | plain text | yes | yes | Child 1882-1898 | PG license as above; published before 1931 | **clear (US)**, not ingested | Ballad. Heavy scholarly apparatus (variants A, B, C, notes) makes splitting costly |
| Janis Ian items on Gutenberg (#3001, #36567) | not measured | text | yes | yes | Posted by the author | Copyrighted works posted with permission (PG license 1.E.3 applies: "any additional terms imposed by the copyright holder") | **unclear**: not public domain; extra terms not reviewed | Singer-songwriter. Not rap |
| Mudcat Digital Tradition (DigiTrad) | claimed about 9,000 songs (search summary) | web pages; old downloadable database | yes | yes | Volunteer collection by Dick Greenhaus and others | Mudcat notice, as quoted by search results: "The fact that a song appears in the Digital Tradition does NOT guarantee that it's not copyrighted." `https://mudcat.org/AboutDigiTrad.cfm` (the page timed out for me after 30 s, so this quote is second-hand) | **not usable** as a bulk corpus: mixed rights, no per-song license | Folk |
| Library of Congress sheet music and By the People transcriptions | not measured | page images; crowd transcriptions released as CSV per completed campaign | yes | partly (transcribers follow the page, lyrics mixed with title-page and advertisement text) | LoC digitized sheet music; volunteer transcriptions | Collection statement (per search result): the Library "is not aware of any U.S. copyright protection" for Music for the Nation items, "but there may be content protected by copyright". By the People datasets: free to use and reuse, with a warning on some that "some of the contents of this dataset may be subject to copyright protection". `https://www.loc.gov/collections/historic-sheet-music/`, `https://blogs.loc.gov/thesignal/2024/04/explore-transcription-datasets/` | **unclear**: per-item rights; I did not find a published CSV for the sheet music campaigns | 19th to early 20th century popular song. Not rap |
| Wikisource (song and hymn texts) | not measured | wiki pages | yes | yes | Transcriptions of scans | `https://en.wikisource.org/wiki/Wikisource:Copyright_policy`: "All works on Wikisource must be in the public domain or released under the Creative Commons Attribution-ShareAlike 4.0 Unported License." "You can copy public domain material without additional restrictions." | **clear for PD texts, per page** (CC BY-SA 4.0 for editor additions); not ingested: no bulk song set, each page needs its own date check | Mixed. Not rap |
| Hugging Face rajtripathi/5M-Songs-Lyrics | claimed 50 M rows; HF storage 11.7 GB | CSV (instruction, label) | partly (snippets up to 20,000 chars) | unknown; lowercased | "sourced from a public Kaggle dataset" (card) | Card: "The dataset contains copyrighted song lyrics. Use is intended for research and educational purposes only." No `license:` field. `https://huggingface.co/datasets/rajtripathi/5M-Songs-Lyrics` | **not usable**: copyrighted, no rights holder license; also above the 2 GB budget | Many genres, including rap |
| Hugging Face theelderemo/genius-lyrics-cleaned | HF storage 2.56 GB | parquet | yes | unknown | Genius scrape via carlosgdcj/genius-song-lyrics-with-language-information | Card YAML `license: mit`. The uploader does not hold the lyric copyrights, so MIT covers at most the uploader's work, not the lyrics. `https://huggingface.co/datasets/theelderemo/genius-lyrics-cleaned` | **not usable** | Includes rap |
| Hugging Face sebastiandizon/spotify-million-song | HF storage 341 MB | CSV | yes | unknown | Kaggle "Spotify Million Song Dataset" | Card: "License: CC0 PUBLIC DOMAIN". Same problem: a CC0 label from a non-owner does not make the lyrics public domain. `https://huggingface.co/datasets/sebastiandizon/spotify-million-song` | **not usable** | Pop, rock, some rap |
| Hugging Face bigdata-pw/Lyrics1M | unknown | unknown | unknown | unknown | unknown | HF API returned no license or tags on 2026-12-10; card not read | **not assessed** | unknown |
| WASABI, musiXmatch (MSD), LyricFind | n/a | n/a | WASABI full lyrics restricted; musiXmatch and LyricFind released as bag-of-words | no | n/a | per the brief | **not usable** for ordered text | n/a |
| MCFlow (already in repo) | measured: 124 songs; train 95 songs, 5,227 usable lines | Humdrum | yes | yes | Condit-Schultz 2016 transcriptions of Billboard rap | copyrighted commercial lyrics; repo README gives no license | **research-only, local** (status quo; not redistributable) | Rap |

## 4. Rights evidence for the ingested sources

### 4.1 UVA Public Domain Song Anthology

- License: the Dataverse API record (above) states CC0 1.0. The three README files in the deposit
  (Dataverse file ids 3828, 3989, 4618) only describe formats; they contain no other terms.
- What CC0 covers: the editors' arrangements and files. It does not by itself make the
  underlying songs public domain; that rests on publication date.
- Independent date check: the anthology was released in early 2020, when the US cutoff was
  publication before 1925. Every song public domain in the US then is still public domain now
  (on 2026-01-01 the US line moved to works published in 1930 and earlier). I spot-checked
  creators in the measured files: 37 of 322 rows matched a check for Berlin, Kern, Gershwin,
  Handy, Joplin, Cohan, Donaldson or Kahn. Titles seen include "Give My Regards to Broadway"
  (1904), "Alexander's Ragtime Band" (1911), "Carolina in the Morning" (1922) and "Do It Again"
  (1922). These
  dates are from general knowledge, not from copyright registration records.
- Outside the US: life-plus-70 countries still protect some lyricists (for example Irving
  Berlin, died 1989; W. C. Handy, died 1958). So the verdict is **clear for US use only**.
- Transcription rights: the lyric underlay was typed by the editors and released with the CC0
  files, so no third-party transcription right applies.

### 4.2 Project Gutenberg books

- Underlying texts: each book's own title or copyright page gives its US publication year
  (section 5). All are 1922 or earlier, so all are US public domain. "Copied by permission of
  FIRTH, POND & CO., ... owners of the copyright" notes inside the Beadle books refer to
  1850s-1860s copyrights, which expired long ago.
- Transcriptions: US law gives no new copyright to a faithful transcription of a public domain
  text. PG claims only a compilation copyright in its collection (license 1.C) and a trademark.
  We strip the PG header and footer and do not use the PG name in the data, so the trademark
  terms (1.E) do not apply to our rows.
- Outside the US: most authors died before 1956. Exceptions among attributed poets in the
  Lomax 1919 book include Charles Badger Clark (died 1957), protected in life-plus-70 countries
  until the end of 2027. Clear for US use.
- Download terms: `https://www.gutenberg.org/policy/robot_access.html` says the website "is
  intended for human users only" and points robots to mirrors. I used the PGLAF mirror
  `gutenberg.pglaf.org`, one request every 2 s.

## 5. What was downloaded

All raw files are under `data/corpora/raw/` (gitignored). Total 32 MB raw, well under the 2 GB
budget. User-Agent: `hum-corpus-research/0.1 (offline research script)`. No personal data sent.

| Source | Requests | Rate | Bytes | Files |
|---|---|---|---|---|
| Gutenberg catalog feed | 1 | n/a | 5.6 MB | `raw/gutenberg/pg_catalog.csv.gz` |
| Gutenberg books (23 downloaded, 9 ingested) | about 35 (some 404s while finding the file name) | 1 per 2 s | about 5.5 MB | `raw/gutenberg/<id>*.txt` |
| UVA Dataverse metadata + 348 MusicXML | 349 | 1 per 1 s | 21 MB | `raw/uva-pdsa/` |

Ingested Gutenberg books (**measured** counts; "TOC" = the book's own table of contents or index):

| PG # | Book | Published | Genre / subgenre | Songs | Usable lines | Check against the book |
|---|---|---|---|---:|---:|---|
| 27195 | Talley, Negro Folk Rhymes | 1922 | folk / African American folk rhyme | 349 | 3,370 | index lists 345 Part I entries; differences are naming in the index |
| 35592 | Thomas, Some Current Folk-Songs of the Negro | 1912 | folk / African American folk song | 15 | 184 | no TOC; songs are embedded in an essay, prose dropped by indent rule |
| 21300 | Lomax, Cowboy Songs (1916 ed.) | 1910/1916 | folk / cowboy ballad | 153 | 6,272 | TOC titles all matched except 2 spelling variants |
| 21723 | Lomax, Songs of the Cattle Trail | 1919 | folk / cowboy verse | 74 | 3,069 | TOC 73 + 1 untitled-in-TOC song ("The Road to Ruin") |
| 48494 | Beadle's Dime Song Book No. 1 | 1866 | popular / parlor, minstrel, comic | 67 | 1,806 | TOC matched |
| 49628 | Beadle's Dime Union Song Book No. 2 | 1861 | popular / Civil War Union songs | 67 | 1,686 | TOC 68; "Hail Columbia" (p. 77) is listed but not in the PG text |
| 49629 | Beadle's Dime Song Book No. 3 | 1860 | popular | 70 | 1,935 | TOC 69 unique titles; remaining differences are spelling |
| 50041 | Beadle's Dime Song Book No. 4 | 1860 | popular | 71 | 1,960 | TOC matched (spelling variants only) |
| 16455 | The Otterbein Hymnal | 1890 (c. 1886) | hymn / Protestant hymn | 548 | 9,790 | 548 numbered hymns in the text, 548 rows |
| | **Total** | | | **1,414** | **30,077** | |

### 5.1 Ingest rules (what was changed in the text)

- Rows keep the source line breaks and stanza breaks (`line_breaks: "source"`). Only these
  edits are made, and each row lists them in `edits`: inline footnote markers like `[1]` are
  removed; page numbers printed at the right edge of a verse line are removed; editorial
  stanza numbers ("2 See where ...") are removed in the hymnal.
- Prose (introductions, notes, footnotes) is dropped by a per-book verse-indent rule. Page
  furniture (running heads, "Copied by permission ..." notes, "AIR--" tune lines, dedications)
  is dropped. Author by-lines go to `artist`.
- Refrain cues like `_Chorus._--Shall we never more, &c.` are kept as printed.
- UVA PDSA rows join syllables into words and put one verse per paragraph. No line breaks are
  invented. Rows carry `line_breaks: "none-in-source"`.

### 5.2 Content warning (measured)

These are historical texts. A small slur lexicon (n-word variants, "darky", "coon",
"pickaninny") matches 214 lines in 109 Gutenberg rows (Talley 83 rows, Beadle books 19,
Thomas 4, Lomax 3). The same lexicon matches 90 lines in 29 of the 95 MCFlow train songs.
The composer copies sub-line phrases, so it can reproduce these words. The builder does not
filter them. Whether to filter is a product decision for the person, not made here.

## 6. Nested scaling design

### 6.1 Questions

1. SIZE: with composition held fixed, does more text change the metrics (structural
   conformance, syllable accuracy, end-rhyme rate, internal rhymes, keyword coverage,
   n-gram copy rate)?
2. COMPOSITION: at a fixed size, does rap-only text differ from mixed or non-rap text?

The earlier result (48 lines to 95 songs gave most of the gain; 95 to 124 songs gave almost
nothing) changed size and nothing else, but over a narrow range (5.2k to 6.8k lines). The
ladders below cover 1.3k to 20k lines.

### 6.2 Construction (corpus/nested.js)

- Unit: usable lines, counted with `lyricLines` imported from `lyrics/corpus.js`, so the
  manifest count equals what the loader reports (checked for every subset; section 7).
- Strata: rows are grouped by `genre` (rap, folk, popular, hymn). Target shares per stratum
  are given by `--mix` (or `auto` = the pool's own shares).
- Ranking: inside each stratum, rows are ranked by `sha256(seed + ":" + song_id)`. The rank
  does not depend on input order.
- Each subset takes, per stratum, the shortest ranked prefix whose line total reaches
  `share x size`. Because quotas grow with size and every subset is a prefix of the same
  ranking, S1 ⊂ S2 ⊂ S3 ⊂ ... holds by construction; `assertNested` checks it and throws.
- Composition is constant up to one song per stratum (realized shares below).
- Duplicate lyrics (same normalization as `corpus.js`) and rows without source line breaks are
  removed before sampling, so the loader never drops a row silently.
- Infeasible sizes fail with the largest feasible size in the message.
- Same seed and same ranking across ladders: the rap rows of `mixed-Sk` are a prefix of the
  rap ranking, so they are contained in the `rap` ladder rungs of equal or larger size.

### 6.3 Ladders built (measured, seed 2027; rebuilt after the lyricLines fix in section 9)

| Ladder | Mix (line share) | Rung | Songs | Usable lines | Realized shares | sha256 (first 16) |
|---|---|---|---:|---:|---|---|
| `rap` | rap 100% (MCFlow train) | S1 | 26 | 1,283 | rap 100% | 1bfc0c1dc4bcb595 |
|  |  | S2 | 48 | 2,524 |  | 072dc9dca70962dc |
|  |  | S3 | 92 | 5,045 |  | 05d52b751588eb97 |
| `mixed` | rap 50, folk 20, popular 15, hymn 15 | S1 | 47 | 1,321 | 47.5 / 21.7 / 15.9 / 14.9 | 82bc73292a524e76 |
|  |  | S2 | 91 | 2,599 | 49.4 / 21.0 / 14.7 / 15.0 | c5204c334e3147ae |
|  |  | S3 | 181 | 5,047 | 50.0 / 20.0 / 15.0 / 15.0 | 0ffe0d71264adcad |
|  |  | S4 | 333 | 10,116 | 49.9 / 20.2 / 15.0 / 14.9 | d4ed50e04d56dc7c |
| `nonrap` | folk 40, popular 30, hymn 30 | S1 | 65 | 1,316 | 41.4 / 29.0 / 29.6 | 24ff1e807c84ce79 |
|  |  | S2 | 133 | 2,523 | 40.0 / 30.0 / 30.0 | c3644e6e002b74ab |
|  |  | S3 | 241 | 5,071 | 40.3 / 30.0 / 29.7 | d52a27ca6a94b72a |
|  |  | S4 | 461 | 10,090 | 40.2 / 30.0 / 29.8 | 889e46d1f629da18 |
|  |  | S5 | 917 | 20,009 | 40.0 / 30.0 / 30.0 | 19789e6ffd51e6be |

Limits: the rap ladder stops at 5k lines (MCFlow train has 5,227). The mixed ladder stops at
10k (50% rap). The non-rap ladder stops near 24.6k (popular has 7,387 lines at a 30% share).

- **SIZE arm**: each ladder on its own (`rap` S1-S3, `mixed` S1-S4, `nonrap` S1-S5).
- **COMPOSITION arm at fixed size (about 5,000 lines)**: `rap-S3` (5,044) vs `mixed-S3`
  (5,046) vs `nonrap-S3` (5,069). These are the same files as the ladder rungs, so the two arms
  share runs.

### 6.4 Exact commands

Build (deterministic; re-running gives the same sha256 values):

```bash
cd /root/hum
node corpus/ingest-gutenberg.js                      # -> data/corpora/gutenberg-songs.jsonl
node corpus/ingest-uva-pdsa.js                       # -> data/corpora/uva-pdsa.jsonl (not used in ladders)
node corpus/export-mcflow.js --split train           # -> data/corpora/mcflow-train.jsonl
node corpus/build-nested.js --name rap    --in data/corpora/mcflow-train.jsonl --strata genre --sizes 1250,2500,5000 --seed 2027
node corpus/build-nested.js --name mixed  --in data/corpora/mcflow-train.jsonl,data/corpora/gutenberg-songs.jsonl --strata genre --mix rap=0.5,folk=0.2,popular=0.15,hymn=0.15 --sizes 1250,2500,5000,10000 --seed 2027
node corpus/build-nested.js --name nonrap --in data/corpora/gutenberg-songs.jsonl --strata genre --mix folk=0.4,popular=0.3,hymn=0.3 --sizes 1250,2500,5000,10000,20000 --seed 2027
```

Run (not run yet; same flags as E0-E2 so results are comparable with `bench/runs/compare.md`):

```bash
for L in rap-S1 rap-S2 rap-S3 mixed-S1 mixed-S2 mixed-S3 mixed-S4 nonrap-S1 nonrap-S2 nonrap-S3 nonrap-S4 nonrap-S5; do
  node bench/run.js --corpus jsonl:data/corpora/nested/$L.jsonl --seeds 10 --out bench/runs/N-$L
done
```

Each manifest (`data/corpora/nested/<ladder>.manifest.json`) also prints the exact
`bench_command` per rung, plus input sha256, per-stratum counts and drop counts.

Cost estimate: the smoke run (1.3k lines, 23 prompts, 1 seed, 4 systems) took 38 s wall time
with pool build 2.7 s and peak RSS 378 MB. Pool build grows with lines; a 20k-line rung at 10
seeds will take tens of minutes. Check load before running the full set.

### 6.5 Analysis plan

- Per metric and system, plot the value against log2(lines) for each ladder. Report the
  paired bootstrap (over prompts, as `bench/run.js` already does) for each rung against the
  ladder's S1 and for adjacent rungs.
- Size effect = slope within a ladder (composition fixed). Composition effect = difference
  between `rap-S3`, `mixed-S3` and `nonrap-S3` (size fixed).
- Expectations to test, not assume: copy rate should fall and keyword coverage should rise
  with size if the gain is lexical; hip-hop prompt metrics should drop in `nonrap` if genre
  matters more than size.
- For the full MCFlow sanity anchor, `rap-S3` (5,044 lines) is close to the existing E1
  `mcflow-train` run (5,227 lines).

## 7. Verification performed

- Every subset file loads through `loadCorpus('jsonl:...')` with songs and lines equal to the
  manifest (12 of 12 rungs; 0 duplicate songs dropped by the loader).
- `test/corpus-nested.test.js` (9 tests): nesting, constant composition, determinism and
  order independence, a new seed changes the draw, loud failures (infeasible size, unknown
  stratum, duplicate ids, non-ascending sizes), duplicate and no-line-break rows removed,
  loader count agreement, MusicXML syllable joining, Gutenberg splitter. A mutation that broke
  the prefix rule made the nesting test fail, so the test can catch the defect it targets.
- `npm test`: 56 of 56 pass.
- Smoke run: `node bench/run.js --corpus jsonl:data/corpora/nested/nonrap-S1.jsonl --limit 3
  --seeds 1 --out bench/runs/smoke-nonrap-S1` finished; output in `bench/runs/smoke-nonrap-S1/`
  (summary.md, summary.json, results.jsonl, lyrics.md, manifest.json). Corpus 65 songs,
  1,316 lines, pool 1,264 lines / 3,559 phrases, 23 prompts.

## 8. Not done, by design

- No MCFlow-style annotation was reconstructed for any new source.
- The full scaling runs were not run at that date; they ran on 2026-12-11 (section 11).
- Candidate Gutenberg books in section 3 were downloaded but not split; each needs its own
  title rule and a TOC check like section 5.

## 9. Changes suggested for lyrics/corpus.js

Status: items 1 and 3 are fixed in `lyrics/corpus.js` (bare section labels only; a row with more
than 40 words and no line break is refused, so `jsonl:data/corpora/uva-pdsa.jsonl` now fails
loudly). After the fix, `gutenberg-songs.jsonl` gives 30,077 lines and the MCFlow export 5,227,
and the ladders in 6.3 were rebuilt. Item 2 is open: `heldout_valid` stays false for every
`jsonl:` corpus, which is conservative (it can under-claim, never over-claim).

1. **Section-marker regex drops real lyric lines.** `lyricLines` uses
   `/^\(?(chorus|verse|bridge|hook|intro|outro)[^)]*\)?:?$/i`, which matches any line that
   starts with one of those words and has no ")". Measured: it drops the MCFlow line
   "introduce myself as loc" (that is why `jsonl:mcflow-train.jsonl` gave 5,226 lines and the
   built-in loader gave 5,227) and 5 Gutenberg lines that start with "Chorus.--" followed by
   lyric text. Suggested fix: require the marker word to be the whole line, for example
   `/^\(?(chorus|verse|bridge|hook|intro|outro)(\s*\d+)?\)?:?$/i`, or `\b` plus a short
   length cap.
2. **`heldout_valid` is always false for `jsonl:` corpora.** A jsonl corpus with no MCFlow
   rows (`nonrap-*`) or only MCFlow train-split rows (`rap-*`, `mixed-*`) does not contain the
   9 held-out artists, so its transfer results are held-out valid. The smoke summary reports
   "held out from the generation corpus: no" for `nonrap-S1`. Suggested: set `heldout_valid`
   true when no row has `source: "mcflow"` outside the train split (export rows carry a
   `split` field), or accept a flag.
3. Optional: pass through and record `line_breaks` so a corpus of rows without source line
   breaks (UVA PDSA) is refused or flagged instead of being loaded as one long line per verse.

## 10. Update 2026-12-11: publication class, content policy, new sources

### 10.1 Publication class (P0, tightened 2026-12-11 second audit)

Publication is decided by `lyrics/rights.js` (rights v2.0.0) from REVIEWED metadata in
`corpus/rights-review.json`, never from a row's free-text `usage_rights` string. A corpus is publishable only if
every row's `source` has a review with status `approved`, a named approver and a date; the licence permits
publishing adaptations (no NC, no ND); and the row meets the licence's obligations:

- CC BY / BY-SA and contributor grants: attribution (author, title, and a URL for CC). The attribution list is
  stored with every song and shown with its lyrics (`credits`).
- BY-SA: generated lyrics carry the share-alike licence (`output_license`; BY-SA 3.0 rows output 4.0).
- Contributor grant: the row's `grant_sha256` equals the reviewed grant's hash.
- `public-domain-us`: publishable only when the deployment sets `PUBLICATION_TERRITORY=US`.
- Per-row licences (`license_from_row`): the row's `license` field must name the licence with its version.

Status now: every review in the registry is `proposed` (agent-written) or `rejected` (JamendoLyrics: no licence
versions). **No jsonl corpus is publishable until the owner approves a review.** `builtin` stays allowed; MCFlow
is never listed. Songs made under the old prefix rule from a jsonl corpus have no reviewed rights block and now
fail closed. The app still renders research-only songs with the local demo provider only, and remixes inherit
the parent's corpus provenance and obligations. Tests: `test/research-guard.test.js`,
`test/research-mode-e2e.test.js` (computational writer on, real corpus-derived output, remixes, configuration
changes, territory; a mutation of the rights check or of remix inheritance makes them fail).

### 10.2 Corpora stay unfiltered; content controls act at generation time (P0)

No corpus file is edited for content. `lyrics/content.js` filters the composition POOL when a
song is generated (`LYRICS_CONTENT_POLICY`, default `slurs` in the app; `--content-policy`, default
`off` in `bench/run.js`, recorded in the manifest and the config hash). The research files keep the
historical text, including the slurs in the 1922 folk collections, so a measurement can always be
made on the unfiltered source.

### 10.3 Opt-in contributions from independent lyricists (P1)

- Terms: `corpus/contributions/GRANT-v1.md`. The lyricist keeps copyright and grants storage,
  generation, overlap measurement and publication of generated lyrics; the source text is published
  only with `publish_source: true`. Withdrawal by `contributor_id` removes the rows at the next build.
- Format: `corpus/contributions/example.json` (never ingested). Open licences also accepted:
  `cc0-1.0`, `cc-by-4.0`, `cc-by-sa-4.0` (publishable) and `cc-by-nc-4.0` (research-only).
- Validator and build: `node corpus/ingest-contributions.js <dir> [--withdrawn ids.txt]`. It refuses,
  and writes nothing, on: unknown grant, grant hash not equal to the grant file's sha256, any missing
  attestation, fewer than 4 lines or a line over 40 words (line breaks lost), duplicate text, or the
  example file. Test: `test/contributions.test.js`.
- Not done: no intake channel (form, email) and no contributions yet. Who collects them and how
  identity is checked is a decision for the project owner.

### 10.4 JamendoLyrics (contemporary, CC per song)

Source: `github.com/f90/jamendolyrics` (master). 79 songs in 4 languages; the repo's MIT licence
excludes the lyrics, which carry the song's CC licence (`LicenseType` column). Measured from the CSV:
20 English songs, 13 of them NoDerivatives (`BY-ND`, `BY-NC-ND`). Ingested: the 7 English songs whose
licence allows adaptation (2 BY, 1 BY-SA, 1 BY-NC, 3 BY-NC-SA), 347 lines with source line breaks,
`data/corpora/jamendolyrics-en.jsonl` (sha256 `586636c3...`), by `corpus/ingest-jamendolyrics.js`.
The CSV does not state the licence VERSION, so the rights strings carry none and the corpus loads
as `research-only`. Promote a row only after reading the licence on its Jamendo track page. One
song is hip-hop. It is too small to change any ladder; it is kept as a contemporary held-aside set.

Searched and rejected (2026-12-11): Hugging Face rap and lyric scrapes (no licence from the rights
holders), `lyric-to-3genre` (CC BY-NC on scraped text the uploader cannot license), LIND (LyricFind
text under a signed agreement, CC BY-NC-ND), RapCor (CC BY 4.0, but French and Czech in the main,
and full-text redistribution not confirmed).

## 11. Ladder results (2026-12-11)

All 12 rungs ran: `bench/run.js --corpus jsonl:data/corpora/nested/<ladder>-S<k>.jsonl --limit 30
--seeds 10 --k 64`, systems line-random, deepbeat, subline, template; 50 briefs; 2,000 rows per rung,
0 errors; outputs `bench/runs/L-*` (gitignored). Analysis: `node bench/experiments/ladders.js
[--system subline|deepbeat]` (writes `bench/runs/ladders-<system>.json`). Differences are paired over
briefs with a 95% bootstrap interval; `*` = interval excludes 0. Copy rates are measured against each
rung's own corpus. Gold theme coverage uses the 20 meaning briefs.

Size, subline (rung minus S1 of the same ladder):

| rung | lines | structure score | rhyme density | gold theme cov | distinctive 4-gram copy |
|---|---|---|---|---|---|
| rap S1 / S2 / S3 | 1,283 / 2,524 / 5,045 | 90.9 / -0.25 / -0.22 | 0.449 / -0.017* / -0.030* | 0.068 / +0.011 / +0.010 | 0.250 / +0.004 / +0.002 |
| mixed S1 / S2 / S3 / S4 | 1,321 / 2,599 / 5,047 / 10,116 | 90.9 / +0.29 / +0.29 / +0.21 | 0.465 / -0.023* / -0.029* / -0.035* | 0.063 / +0.012 / +0.003 / -0.000 | 0.284 / -0.012* / -0.009* / -0.012* |
| nonrap S1 ... S5 | 1,316 ... 20,009 | 91.7 / -0.37 / -0.54 / -0.53 / -0.37 | 0.465 / -0.014 / -0.010 / -0.008 / -0.018* | 0.061 / -0.008 / -0.008 / -0.011 / -0.001 | 0.312 / -0.013* / -0.014* / -0.019* / -0.026* |

Composition at about 5,000 lines (S3 of each ladder), subline:

| contrast | structure score | rhyme density | gold theme cov | distinctive 4-gram copy |
|---|---|---|---|---|
| rap - mixed | -0.59 | -0.016* | +0.012 | -0.024* |
| rap - nonrap | -0.53 | -0.035* | +0.024* | -0.045* |
| mixed - nonrap | +0.06 | -0.019* | +0.013 | -0.021* |

For deepbeat the composition effect is larger: rap - nonrap structure score -1.59*, pattern accuracy
-0.075*, end rhyme rate -0.050*, distinctive copy -0.160*, substantial copy -0.078*.

What it says:
- **Size** from 1.3k to 20k lines barely changes anything subline is scored on. Structure score moves
  by less than 0.6 points (no interval excludes 0), rhyme density falls slightly as the pool grows
  (more candidates of weaker sound match per sampled slot), and distinctive copying falls slightly in
  the mixed and non-rap ladders. **Meaning does not improve with size**: gold theme coverage stays
  near 0.06 at every rung, up to 20k lines. Corpus growth of this order does not fix the meaning gap
  that R1 retrieval closes in part (0.07 to 0.43, `docs/REFERENTIAL-SPEC.md` 13.3).
- **Composition** matters more than size at this scale, and mostly for structure and copying: rap
  pools give lower rhyme density and lower distinctive copy rates than folk, popular and hymn pools,
  and slightly higher theme coverage (+0.024 vs non-rap). For deepbeat, a rap pool lowers structure
  and pattern scores clearly.
- Caveats: "distinctive" is defined with MCFlow line frequency, so rap 4-grams are more often classed
  common; part of the rap copy gap is that definition, not less copying. The rap ladder stops at 5k
  lines (all of MCFlow train). The 1860-1922 non-rap text differs from rap in era as well as genre, so
  "composition" here is genre and era together. Human preference was not measured on any rung.

## 12. Files

- `corpus/lib.js`: polite cached GET, jsonl writer with contract checks.
- `corpus/ingest-gutenberg.js`: 9-book ingest with per-book split rules.
- `corpus/ingest-uva-pdsa.js`: Dataverse API ingest, MusicXML lyric extraction, license check.
- `corpus/export-mcflow.js`: MCFlow lyrics to jsonl (rap arm), local research use only.
- `corpus/nested.js`, `corpus/build-nested.js`: nested subset builder and CLI.
- `test/corpus-nested.test.js`: tests for the above.
- `corpus/ingest-contributions.js`, `corpus/contributions/`: opt-in intake (10.3).
- `corpus/ingest-jamendolyrics.js`: JamendoLyrics English non-ND ingest (10.4).
- Data (gitignored): `data/corpora/*.jsonl`, `data/corpora/nested/`, `data/corpora/raw/`.
