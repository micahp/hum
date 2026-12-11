#!/usr/bin/env node
// Build a blind pairwise comparison page from a benchmark run.
//
//   node bench/blind.js bench/runs/<run> [--systems v0,v3,ref:suno] [--n 60] [--seed 1]
//
// Writes <run>/blind.html (lyrics only: no system names, titles shown, sides
// randomized) and <run>/blind-key.json (which system is A and B for each pair).
// Send raters the HTML only. Each rater downloads a votes file at the end;
// `node bench/tally.js <run>/blind-key.json votes-*.json` scores them.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        systems: { type: 'string' },
        n: { type: 'string', default: '60' },
        seed: { type: 'string', default: '1' },
    },
});
const run = positionals[0];
if (!run) {
    console.error('usage: node bench/blind.js <run-dir> [--systems a,b,c] [--n 60]');
    process.exit(1);
}

const rows = fs.readFileSync(path.join(run, 'results.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => !r.error && !r.seed_idx);  // seed 0 only: one blind item per prompt and system
const latest = new Map(rows.map((r) => [`${r.id}|${r.system}`, r]));
const systems = args.systems ? args.systems.split(',') : [...new Set(rows.map((r) => r.system))];
const benchDir = path.dirname(new URL(import.meta.url).pathname);
const prompts = ['prompts.json', 'prompts-semantic.json'].flatMap((f) => JSON.parse(fs.readFileSync(path.join(benchDir, f), 'utf8')));
const promptText = new Map(prompts.map((p) => [p.id, p]));

let seed = Number(args.seed) || 1;
const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const shuffle = (xs) => { for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; } return xs; };

// Every system pair on every prompt where both exist, then sample n balanced across pairs.
const combos = [];
for (let i = 0; i < systems.length; i++) for (let j = i + 1; j < systems.length; j++) combos.push([systems[i], systems[j]]);
const byCombo = combos.map(([a, b]) => shuffle([...new Set(rows.map((r) => r.id))].filter((id) => latest.has(`${id}|${a}`) && latest.has(`${id}|${b}`)).map((id) => ({ id, a, b }))));
const chosen = [];
for (let k = 0; chosen.length < Number(args.n) && byCombo.some((c) => c[k]); k++) {
    for (const c of byCombo) if (c[k] && chosen.length < Number(args.n)) chosen.push(c[k]);
}
shuffle(chosen);

const key = [];
const items = chosen.map(({ id, a, b }, i) => {
    const flip = rand() < 0.5;
    const [left, right] = flip ? [b, a] : [a, b];
    const pid = `p${String(i + 1).padStart(3, '0')}`;
    const p = promptText.get(id) || {};
    key.push({ pair: pid, id, genre: p.genre || latest.get(`${id}|${a}`).genre, A: left, B: right });
    const side = (s) => ({ title: latest.get(`${id}|${s}`).title, lyrics: latest.get(`${id}|${s}`).lyrics });
    return { pair: pid, prompt: p.prompt || id, genre: p.genre || '', A: side(left), B: side(right) };
});

fs.writeFileSync(path.join(run, 'blind-key.json'), JSON.stringify({ created: new Date().toISOString(), pairs: key }, null, 2));
fs.writeFileSync(path.join(run, 'blind.html'), page(items));
console.log(`${items.length} pairs over ${systems.join(', ')} → ${path.join(run, 'blind.html')} (+ blind-key.json; keep the key private)`);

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
.side h2 { margin: 0 0 2px; font-size: 13px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
.side h3 { margin: 0 0 10px; font-size: 18px; }
.side pre { white-space: pre-wrap; font: inherit; margin: 0; }
.side label { display: flex; gap: 8px; align-items: center; margin-top: 12px; color: var(--muted); font-size: 14px; }
.vote { display: flex; gap: 10px; justify-content: center; margin: 20px 0; flex-wrap: wrap; }
button { font: inherit; padding: 10px 18px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); cursor: pointer; }
button.primary { background: var(--accent); color: #fff; border-color: var(--accent); }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.nav { display: flex; justify-content: space-between; color: var(--muted); font-size: 14px; }
.done { text-align: center; padding: 40px 0; }
input[type=text] { font: inherit; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; }
</style>
</head>
<body>
<main>
  <h1>Which lyric is better?</h1>
  <p class="sub">Read both as songs you might hear. Pick the one you'd rather listen to; "tie" if you truly can't choose. Keys: <kbd>A</kbd>, <kbd>B</kbd>, <kbd>T</kbd>.</p>
  <div class="bar"><i id="progress"></i></div>
  <div id="app"></div>
</main>
<script>
const DATA = ${json};
const STORE = 'blind-votes-' + DATA.length + '-' + (DATA[0] ? DATA[0].pair + DATA[0].A.title : '');
const state = JSON.parse(localStorage.getItem(STORE) || '{"rater":"","votes":{}}');
let i = DATA.findIndex((d) => !state.votes[d.pair]);
if (i < 0) i = DATA.length;
const app = document.getElementById('app');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function save() { localStorage.setItem(STORE, JSON.stringify(state)); }
function render() {
  document.getElementById('progress').style.width = (100 * Object.keys(state.votes).length / DATA.length) + '%';
  if (i >= DATA.length) {
    app.innerHTML = '<div class="done"><h2>All done, thank you.</h2><p><label>Your name or initials <input type="text" id="rater" value="' + esc(state.rater) + '"></label></p><p><button class="primary" id="dl">Download votes</button></p><p class="sub">Send the downloaded file back. You can also <a href="#" id="back">go back</a> and change answers.</p></div>';
    document.getElementById('rater').oninput = (e) => { state.rater = e.target.value; save(); };
    document.getElementById('dl').onclick = download;
    document.getElementById('back').onclick = (e) => { e.preventDefault(); i = DATA.length - 1; render(); };
    return;
  }
  const d = DATA[i];
  const v = state.votes[d.pair] || {};
  const side = (k) => '<section class="side"><h2>Lyric ' + k + '</h2><h3>' + esc(d[k].title) + '</h3><pre>' + esc(d[k].lyrics) + '</pre>' +
    '<label><input type="checkbox" data-sing="' + k + '"' + (v.unsingable && v.unsingable.includes(k) ? ' checked' : '') + '> Hard to sing as written</label></section>';
  app.innerHTML = '<div class="brief"><b>' + esc(d.genre) + '</b><div>' + esc(d.prompt) + '</div></div>' +
    '<div class="pair">' + side('A') + side('B') + '</div>' +
    '<div class="vote"><button data-v="A"' + (v.choice === 'A' ? ' class="primary"' : '') + '>A is better</button><button data-v="tie"' + (v.choice === 'tie' ? ' class="primary"' : '') + '>Tie</button><button data-v="B"' + (v.choice === 'B' ? ' class="primary"' : '') + '>B is better</button></div>' +
    '<div class="nav"><span>' + (i + 1) + ' of ' + DATA.length + '</span><span>' + (i > 0 ? '<a href="#" id="prev">← previous</a>' : '') + '</span></div>';
  app.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => vote(b.dataset.v)));
  app.querySelectorAll('[data-sing]').forEach((c) => (c.onchange = () => {
    const cur = state.votes[d.pair] || {};
    const set = new Set(cur.unsingable || []);
    c.checked ? set.add(c.dataset.sing) : set.delete(c.dataset.sing);
    state.votes[d.pair] = { ...cur, unsingable: [...set] }; save();
  }));
  const prev = document.getElementById('prev');
  if (prev) prev.onclick = (e) => { e.preventDefault(); i--; render(); };
  window.scrollTo(0, 0);
}
function vote(choice) {
  const d = DATA[i];
  state.votes[d.pair] = { ...(state.votes[d.pair] || {}), choice, at: new Date().toISOString() };
  save(); i++; render();
}
function download() {
  const votes = DATA.filter((d) => state.votes[d.pair] && state.votes[d.pair].choice).map((d) => ({ pair: d.pair, ...state.votes[d.pair] }));
  const blob = new Blob([JSON.stringify({ rater: state.rater, votes }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'votes-' + (state.rater || 'anon').replace(/[^a-z0-9]+/gi, '_') + '.json';
  a.click();
}
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || i >= DATA.length) return;
  const k = e.key.toLowerCase();
  if (k === 'a') vote('A'); else if (k === 'b') vote('B'); else if (k === 't') vote('tie');
});
render();
</script>
</body>
</html>
`;
}
