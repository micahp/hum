#!/usr/bin/env node
// Build a blind pairwise human-evaluation page from one or more benchmark runs.
//
//   node bench/blind.js <run-dir> [<run-dir> ...] [--systems a,b,c] [--n 60] [--seed 1]
//                       [--reference bench/reference/llm-cohort.jsonl --reference-name ref:llm]
//
// Writes <out>/blind.html (lyrics only: no system names, NO titles, sides randomized) and
// <out>/blind-key.json (which system is A and B for each pair). Send raters the HTML only.
// Each rater downloads a votes file; `node bench/tally.js <key> votes-*.json` scores them.
//
// Raters judge six dimensions separately plus overall preference, so a system that wins on
// structure but loses on meaning shows up as exactly that, not as one blended number:
//   meaning, coherence, originality, wordplay, cadence, overall.
//
// Pair design:
//  * seed 0 of every system, one item per (prompt, system pair), balanced across pairs;
//  * left/right order randomized per pair; the order is recorded only in the key;
//  * every pair appears once; a fraction (--repeat, default 0.1) is re-shown flipped later
//    as a rater-consistency check (reported by tally.js).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const DIMENSIONS = ['meaning', 'coherence', 'originality', 'wordplay', 'cadence', 'overall'];

const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        systems: { type: 'string' },
        n: { type: 'string', default: '60' },
        seed: { type: 'string', default: '1' },
        repeat: { type: 'string', default: '0.1' },
        out: { type: 'string' },
        reference: { type: 'string', multiple: true, default: [] },
    },
});


function main() {
    if (!positionals.length) {
        console.error('usage: node bench/blind.js <run-dir> [...] [--systems a,b,c] [--n 60] [--out dir] [--reference file.jsonl]');
        process.exit(1);
    }
    const benchDir = path.dirname(fileURLToPath(import.meta.url));
    const promptList = ['prompts.json', 'prompts-semantic.json'].flatMap((f) => JSON.parse(fs.readFileSync(path.join(benchDir, f), 'utf8')));
    const promptText = new Map(promptList.map((p) => [p.id, p]));

    // latest[`${id}|${system}`] -> row (seed 0 only). With several run dirs, systems are namespaced
    // `<corpus>:<system>` so two corpora of the same composer remain distinguishable in the key.
    const latest = new Map();
    for (const dir of positionals) {
        const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
        const tag = positionals.length > 1 ? `${manifest.corpus}:` : '';
        const rows = fs.readFileSync(path.join(dir, 'results.jsonl'), 'utf8').split('\n').filter(Boolean)
            .map((l) => JSON.parse(l)).filter((r) => !r.error && !r.seed_idx && r.config_hash === manifest.config_hash);
        for (const r of rows) latest.set(`${r.id}|${tag}${r.system}`, { ...r, system: `${tag}${r.system}` });
    }
    for (const ref of args.reference) {
        const name = `ref:${path.basename(ref).replace(/\.jsonl?$/, '')}`;
        for (const l of fs.readFileSync(ref, 'utf8').split('\n').filter(Boolean)) {
            const row = JSON.parse(l);
            if (!row.id || !row.lyrics) throw new Error(`reference ${ref}: every row needs id and lyrics`);
            if (!promptText.has(row.id)) throw new Error(`reference ${ref}: unknown prompt id ${row.id}`);
            latest.set(`${row.id}|${name}`, { id: row.id, system: name, lyrics: row.lyrics, genre: promptText.get(row.id).genre });
        }
    }
    const rows = [...latest.values()];
    const systems = args.systems ? args.systems.split(',') : [...new Set(rows.map((r) => r.system))].sort();
    for (const s of systems) if (!rows.some((r) => r.system === s)) throw new Error(`system "${s}" has no rows`);

    let seed = Number(args.seed) || 1;
    const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    const shuffle = (xs) => { for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; } return xs; };

    const ids = [...new Set(rows.map((r) => r.id))];
    const combos = [];
    for (let i = 0; i < systems.length; i++) for (let j = i + 1; j < systems.length; j++) combos.push([systems[i], systems[j]]);
    const byCombo = combos.map(([a, b]) => shuffle(ids.filter((id) => latest.has(`${id}|${a}`) && latest.has(`${id}|${b}`)).map((id) => ({ id, a, b }))));
    const chosen = [];
    for (let k = 0; chosen.length < Number(args.n) && byCombo.some((c) => c[k]); k++) {
        for (const c of byCombo) if (c[k] && chosen.length < Number(args.n)) chosen.push(c[k]);
    }
    if (!chosen.length) throw new Error('no comparable (prompt, system pair) items found');

    // Consistency repeats: same pair, sides flipped, shown later.
    const nRepeat = Math.round(chosen.length * Number(args.repeat));
    const repeats = shuffle([...chosen]).slice(0, nRepeat).map((c) => ({ ...c, repeatOf: true }));
    const all = shuffle([...chosen, ...repeats]);

    const key = [];
    const firstSide = new Map(); // `${id}|${a}|${b}` -> left system when first shown
    const items = all.map(({ id, a, b, repeatOf }, i) => {
        const pk = `${id}|${a}|${b}`;
        let flip = rand() < 0.5;
        if (repeatOf && firstSide.has(pk)) flip = firstSide.get(pk) === a; // flip relative to first showing
        const [left, right] = flip ? [b, a] : [a, b];
        if (!firstSide.has(pk)) firstSide.set(pk, left);
        const pid = `p${String(i + 1).padStart(3, '0')}`;
        const p = promptText.get(id) || {};
        const rowA = latest.get(`${id}|${left}`);
        key.push({ pair: pid, id, genre: p.genre || rowA.genre, A: left, B: right, repeat_of_flipped: Boolean(repeatOf) });
        return { pair: pid, prompt: p.prompt || id, genre: p.genre || '', A: { lyrics: rowA.lyrics }, B: { lyrics: latest.get(`${id}|${right}`).lyrics } };
    });

    // Randomized model labels: the key names each system only by an opaque code, and the
    // code -> system map sits in a separate `unblind` block. An analyst can tally by code
    // (bench/tally.js prints codes unless --unblind) without learning which system is which.
    const codes = new Map(shuffle([...systems]).map((s, i) => [s, `S${String.fromCharCode(65 + i)}${Math.floor(rand() * 90 + 10)}`]));
    for (const k of key) { k.A = codes.get(k.A); k.B = codes.get(k.B); }

    const outDir = path.resolve(args.out || positionals[0]);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'blind-key.json'), JSON.stringify({ created: new Date().toISOString(), dimensions: DIMENSIONS, runs: positionals, references: args.reference, seed: Number(args.seed) || 1, pairs: key, unblind: Object.fromEntries([...codes].map(([s, c]) => [c, s])) }, null, 2));
    fs.writeFileSync(path.join(outDir, 'blind.html'), page(items));
    console.log(`${items.length} items (${chosen.length} pairs + ${repeats.length} flipped repeats) over ${systems.join(', ')} → ${path.join(outDir, 'blind.html')} (+ blind-key.json; keep the key private)`);
}

const QUESTIONS = {
    meaning: 'Which communicates the idea in the brief more clearly?',
    coherence: 'Which holds together better from line to line (a thread you can follow)?',
    originality: 'Which feels less like recycled or stitched-together phrases?',
    wordplay: 'Which has the more skilled sound play (internal rhyme, multisyllabic rhyme, puns)?',
    cadence: 'Which would you rather perform: natural rhythm, easy to deliver?',
    overall: 'Overall, which would you rather hear as a song?',
};

function page(data) {
    const json = JSON.stringify(data).replace(/</g, '\\u003c');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Which lyric is better?</title>
<style>
:root { --bg: #faf7f2; --ink: #1d1a16; --muted: #6f675d; --line: #e6dfd3; --accent: #e8590c; --card: #fff; }
* { box-sizing: border-box; }
body { margin: 0; font: 16px/1.5 system-ui, -apple-system, Segoe UI, sans-serif; background: var(--bg); color: var(--ink); }
main { max-width: 1100px; margin: 0 auto; padding: 24px 16px 80px; }
h1 { font-size: 22px; margin: 0 0 4px; }
.sub { color: var(--muted); margin: 0 0 20px; }
.bar { height: 6px; background: var(--line); border-radius: 3px; overflow: hidden; margin-bottom: 20px; }
.bar > i { display: block; height: 100%; background: var(--accent); transition: width .2s; }
.brief { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px 16px; margin-bottom: 16px; }
.brief b { color: var(--muted); font-weight: 600; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
@media (max-width: 760px) { .pair { grid-template-columns: 1fr; } }
.side { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 16px; }
.side h2 { margin: 0 0 8px; font-size: 13px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
.side pre { white-space: pre-wrap; font: inherit; margin: 0; }
.side label { display: flex; gap: 8px; align-items: center; margin-top: 12px; color: var(--muted); font-size: 14px; }
.q { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; margin: 12px 0; }
.q p { margin: 0 0 8px; }
.q .opts { display: flex; gap: 8px; flex-wrap: wrap; }
button, .opt { font: inherit; padding: 6px 16px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); cursor: pointer; }
.opt.on { background: var(--accent); color: #fff; border-color: var(--accent); }
button.primary { background: var(--accent); color: #fff; border-color: var(--accent); padding: 10px 18px; }
.nav { display: flex; justify-content: space-between; align-items: center; color: var(--muted); font-size: 14px; margin-top: 16px; }
.done { text-align: center; padding: 40px 0; }
input[type=text] { font: inherit; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; }
</style>
</head>
<body>
<main>
  <h1>Which lyric is better?</h1>
  <p class="sub">For each pair, answer every question. "Tie" is allowed. You are rating the words on the page as lyrics, not guessing who or what wrote them.</p>
  <div class="bar"><i id="progress"></i></div>
  <div id="app"></div>
</main>
<script>
const DATA = ${json};
const DIMS = ${JSON.stringify(DIMENSIONS)};
const Q = ${JSON.stringify(QUESTIONS)};
const STORE = 'blind-votes-' + DATA.length + '-' + (DATA[0] ? DATA[0].pair + DATA[0].prompt.slice(0, 12) : '');
const state = JSON.parse(localStorage.getItem(STORE) || '{"rater":"","votes":{}}');
const complete = (v) => v && v.choices && DIMS.every((d) => v.choices[d]);
let i = DATA.findIndex((d) => !complete(state.votes[d.pair]));
if (i < 0) i = DATA.length;
const app = document.getElementById('app');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function save() { localStorage.setItem(STORE, JSON.stringify(state)); }
function render() {
  document.getElementById('progress').style.width = (100 * DATA.filter((d) => complete(state.votes[d.pair])).length / DATA.length) + '%';
  if (i >= DATA.length) {
    app.innerHTML = '<div class="done"><h2>All done, thank you.</h2><p><label>Your name or initials <input type="text" id="rater" value="' + esc(state.rater) + '"></label></p><p><button class="primary" id="dl">Download votes</button></p><p class="sub">Send the downloaded file back. You can also <a href="#" id="back">go back</a> and change answers.</p></div>';
    document.getElementById('rater').oninput = (e) => { state.rater = e.target.value; save(); };
    document.getElementById('dl').onclick = download;
    document.getElementById('back').onclick = (e) => { e.preventDefault(); i = DATA.length - 1; render(); };
    return;
  }
  const d = DATA[i];
  const v = state.votes[d.pair] || { choices: {} };
  const side = (k) => '<section class="side"><h2>Lyric ' + k + '</h2><pre>' + esc(d[k].lyrics) + '</pre>' +
    '<label><input type="checkbox" data-sing="' + k + '"' + (v.unsingable && v.unsingable.includes(k) ? ' checked' : '') + '> Hard to sing as written</label></section>';
  const qs = DIMS.map((dim) => '<div class="q"><p>' + esc(Q[dim]) + '</p><div class="opts">' +
    ['A', 'tie', 'B'].map((o) => '<span class="opt' + (v.choices[dim] === o ? ' on' : '') + '" data-dim="' + dim + '" data-o="' + o + '">' + (o === 'tie' ? 'Tie' : 'Lyric ' + o) + '</span>').join('') + '</div></div>').join('');
  app.innerHTML = '<div class="brief"><b>' + esc(d.genre) + ' brief</b><div>' + esc(d.prompt) + '</div></div><div class="pair">' + side('A') + side('B') + '</div>' + qs +
    '<div class="nav"><span>' + (i + 1) + ' of ' + DATA.length + (i > 0 ? ' · <a href="#" id="prev">previous</a>' : '') + '</span><button class="primary" id="next"' + (complete(v) ? '' : ' disabled') + '>Next</button></div>';
  app.querySelectorAll('[data-dim]').forEach((el) => (el.onclick = () => {
    const cur = state.votes[d.pair] || { choices: {} };
    cur.choices = { ...cur.choices, [el.dataset.dim]: el.dataset.o };
    state.votes[d.pair] = cur; save(); render();
  }));
  app.querySelectorAll('[data-sing]').forEach((c) => (c.onchange = () => {
    const cur = state.votes[d.pair] || { choices: {} };
    const set = new Set(cur.unsingable || []);
    c.checked ? set.add(c.dataset.sing) : set.delete(c.dataset.sing);
    state.votes[d.pair] = { ...cur, unsingable: [...set] }; save();
  }));
  const next = document.getElementById('next');
  next.onclick = () => { const cur = state.votes[d.pair]; cur.at = new Date().toISOString(); save(); i++; render(); window.scrollTo(0, 0); };
  const prev = document.getElementById('prev');
  if (prev) prev.onclick = (e) => { e.preventDefault(); i--; render(); };
}
function download() {
  const votes = DATA.filter((d) => complete(state.votes[d.pair])).map((d) => ({ pair: d.pair, ...state.votes[d.pair] }));
  const blob = new Blob([JSON.stringify({ rater: state.rater, votes }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'votes-' + (state.rater || 'anon').replace(/[^a-z0-9]+/gi, '_') + '.json';
  a.click();
}
render();
</script>
</body>
</html>
`;
}

// Run last: main() reads QUESTIONS and page(), which are defined above.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
