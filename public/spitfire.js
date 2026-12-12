// Spitfire P0: one lyric workspace. Speech (browser recognizer) or typing -> Hum rhymes -> candidate lines.
// Suggestions never overwrite text the user wrote; listening never edits lyrics on its own.
const $ = (id) => document.getElementById(id);
const STORE = 'spitfire-draft-v1';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const lastWord = (s) => (String(s).toLowerCase().match(/[a-z']+/g) || []).at(-1) || '';

const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
// Every line has a stable id; every change to the draft bumps rev. An answer that was asked for an older
// rev, or for a line id that no longer exists, is never applied (audit B2).
let nextId = 1;
const newId = () => `l${nextId++}`;
const initial = saved?.lines?.length ? saved.lines : ['', '', '', ''];
const state = { lines: initial, ids: initial.map(newId), keywords: saved?.keywords || [], active: 0, spoken: '', rev: 0 };
const persist = () => { state.rev++; draftChanged(); localStorage.setItem(STORE, JSON.stringify({ lines: state.lines, keywords: state.keywords })); };
const idx = (id) => state.ids.indexOf(id);
const status = (msg, err = false) => { $('status').textContent = msg || ''; $('status').className = `status${err ? ' err' : ''}`; };

async function api(path, body, signal) {
    const res = await fetch(`/api${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal } : { signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
}

// ---------- provenance ----------
api('/spitfire/info').then((d) => {
    if (d.error) { $('prov').textContent = d.error; return; }
    const p = d.provenance;
    $('prov').textContent = `Experimental engine: ${p.engine}, corpus "${p.corpus}" (${p.lines} lines, ${p.publication === 'allowed' ? 'approved' : 'RESEARCH-ONLY, private'}). No external AI. Candidates are recombined corpus lines, not original songwriting.`;
}).catch((e) => { $('prov').textContent = `Engine unavailable: ${e.message}`; });

// ---------- lines ----------
function renderLines() {
    $('lines').innerHTML = state.lines.map((l, i) => `<li class="${i === state.active ? 'active' : ''}"><div class="ln"><input data-i="${i}" value="${esc(l)}" aria-label="Line ${i + 1}" maxlength="300"><button type="button" data-rm="${i}" aria-label="Remove line ${i + 1}">×</button></div></li>`).join('');
    for (const el of $('lines').querySelectorAll('input')) {
        el.addEventListener('focus', () => { setActive(Number(el.dataset.i)); });
        el.addEventListener('input', () => { state.lines[Number(el.dataset.i)] = el.value; persist(); updateAnchorHint(); });
    }
    for (const b of $('lines').querySelectorAll('[data-rm]')) b.addEventListener('click', () => removeLine(Number(b.dataset.rm)));
    updateAnchorHint();
}
function setActive(i) {
    if (state.active === i) return;
    state.active = i;
    for (const [j, li] of [...$('lines').children].entries()) li.classList.toggle('active', j === i);
    updateAnchorHint();
}
function updateAnchorHint() {
    let a = '';
    for (let i = state.active - 1; i >= 0; i--) { a = lastWord(state.lines[i]); if (a) break; }
    $('anchor').placeholder = a ? `${a} (line above)` : 'line above';
}
function removeLine(i) {
    if (state.lines[i].trim() && !confirm(`Remove line ${i + 1}?`)) return;
    state.lines.splice(i, 1); state.ids.splice(i, 1);
    if (!state.lines.length) { state.lines.push(''); state.ids.push(newId()); }
    state.active = Math.min(state.active, state.lines.length - 1);
    persist(); renderLines();
}
$('addLine').onclick = () => { state.lines.splice(state.active + 1, 0, ''); state.ids.splice(state.active + 1, 0, newId()); state.active++; persist(); renderLines(); $('lines').querySelectorAll('input')[state.active].focus(); };

/** Put text in the given line (default: active) if it is empty; otherwise in a new line under it. Never overwrites. */
function placeLine(text, at = state.active) {
    state.active = at;
    if (!state.lines[at].trim()) state.lines[at] = text;
    else { state.lines.splice(at + 1, 0, text); state.ids.splice(at + 1, 0, newId()); state.active = at + 1; }
    persist(); renderLines();
}
function appendToActive(word) {
    const cur = state.lines[state.active];
    state.lines[state.active] = cur.trim() ? `${cur.replace(/\s+$/, '')} ${word}` : word;
    persist(); renderLines();
}

// ---------- rhymes (stale responses discarded) ----------
let rhymeSeq = 0;
let rhymeCtl = null;
async function showRhymes(word) {
    word = lastWord(word);
    const seq = ++rhymeSeq;
    rhymeCtl?.abort();
    if (!word) { $('rhymeList').innerHTML = ''; return; }
    rhymeCtl = new AbortController();
    try {
        const d = await api(`/lyrics/rhymes?word=${encodeURIComponent(word)}`, null, rhymeCtl.signal);
        if (seq !== rhymeSeq) return; // a newer word was asked for
        $('rhymeList').innerHTML = d.rhymes.length
            ? d.rhymes.slice(0, 24).map((r) => `<button type="button" class="chip" data-w="${esc(r.word)}" title="score ${r.score?.toFixed?.(2) ?? ''}">${esc(r.word)}</button>`).join('')
            : `<span class="muted small">No rhymes found for "${esc(word)}".</span>`;
        $('rhymeWord').value = word;
        for (const b of $('rhymeList').querySelectorAll('[data-w]')) b.onclick = () => appendToActive(b.dataset.w);
    } catch (e) {
        if (e.name === 'AbortError' || seq !== rhymeSeq) return;
        $('rhymeList').innerHTML = `<span class="muted small">${esc(e.message)}</span>`;
    }
}
let typeTimer = null;
$('rhymeWord').addEventListener('input', () => { clearTimeout(typeTimer); typeTimer = setTimeout(() => showRhymes($('rhymeWord').value), 200); });

// ---------- candidates ----------
// A request carries the draft rev and the slot's line id. Refresh asks for the next lines (exclude = all
// lines already shown for this slot, mode, anchor and keywords at this rev). When the draft changes, any
// open list is marked stale and cannot be applied; an in-flight answer for an older rev is discarded.
let candCtl = null;
let cand = null; // { rev, slotId, rhyme, anchor, key, shown: [], list: [] }
function draftChanged() {
    if (candCtl && cand && cand.rev !== state.rev) { candCtl.abort(); candCtl = null; }
    if (cand && cand.rev !== state.rev && $('cands').innerHTML) {
        for (const li of $('cands').querySelectorAll('li')) li.classList.add('stale');
        const n = $('cands').querySelector('.stale-note');
        if (!n) $('cands').insertAdjacentHTML('afterbegin', '<p class="muted small stale-note">The draft changed. These lines were found for the old draft. Press Suggest again.</p>');
    }
    if (genCtl && genRev !== state.rev) { genCtl.abort(); }
}
async function suggest(rhyme, { refresh = false } = {}) {
    candCtl?.abort();
    candCtl = new AbortController();
    const slotId = refresh && cand ? cand.slotId : state.ids[state.active];
    const slot = idx(slotId);
    if (slot < 0) { $('cands').innerHTML = '<p class="status err">That line was removed.</p>'; return; }
    const anchor = rhyme ? (refresh && cand ? cand.anchor : $('anchor').value.trim() || null) : null;
    const key = JSON.stringify([state.rev, slotId, rhyme, anchor, state.keywords]);
    const shown = refresh && cand?.key === key ? cand.shown : [];
    const rev = state.rev;
    $('cands').innerHTML = '<p class="muted small">Finding lines…</p>';
    try {
        const d = await api('/spitfire/candidates', { lines: state.lines, slot, keywords: state.keywords, rhyme, anchor, exclude: shown, request_id: `${rev}:${slotId}` }, candCtl.signal);
        if (rev !== state.rev || idx(slotId) < 0) { $('cands').innerHTML = '<p class="muted small">The draft changed while searching. Nothing was applied. Press Suggest again.</p>'; return; }
        cand = { rev, slotId, rhyme, anchor, key, shown: [...shown, ...d.candidates.map((c) => c.text)], list: d.candidates };
        const note = [];
        if (d.reason) note.push(esc(d.reason));
        if (shown.length && d.candidates.length) note.push(`Next ${d.candidates.length} (${shown.length} shown before).`);
        if (d.keywords_unmatched?.length) note.push(`No candidate contains: ${d.keywords_unmatched.map(esc).join(', ')}.`);
        $('cands').innerHTML = `<div class="row"><b>${rhyme ? `Rhymes with "${esc(d.anchor)}"` : 'Next line'} for line ${slot + 1}</b><button type="button" id="refresh" ${d.exhausted ? 'disabled' : ''}>Refresh</button><button type="button" id="dismiss">Dismiss</button></div>`
            + (note.length ? `<p class="muted small">${note.join(' ')}</p>` : '')
            + `<ul>${d.candidates.map((c, i) => `<li tabindex="0" data-i="${i}">${esc(c.text)}<div class="why">${c.components.rhyme != null ? `rhyme ${c.components.rhyme} · ` : ''}${c.components.keywords_matched.length ? `keywords ${c.components.keywords_matched.map(esc).join(', ')} · ` : ''}context ${c.components.context_overlap} · ${c.components.syllables} syll · ${c.origin}</div></li>`).join('')}</ul>`;
        $('refresh').onclick = () => suggest(rhyme, { refresh: true });
        $('dismiss').onclick = () => { $('cands').innerHTML = ''; cand = null; };
        for (const li of $('cands').querySelectorAll('li')) {
            const pick = () => {
                const at = idx(slotId);
                if (cand?.rev !== state.rev || at < 0) { status('The draft changed after these lines were found. Nothing was inserted. Press Suggest again.', true); return; }
                const text = d.candidates[Number(li.dataset.i)].text;
                $('cands').innerHTML = ''; cand = null;
                placeLine(text, at);
            };
            li.onclick = pick;
            li.onkeydown = (e) => { if (e.key === 'Enter') pick(); };
        }
    } catch (e) {
        if (e.name === 'AbortError') return;
        $('cands').innerHTML = `<p class="status err">${esc(e.message)}</p>`;
    }
}
$('suggest').onclick = () => suggest(false);
$('suggestRhyme').onclick = () => suggest(true);

// ---------- keywords ----------
function renderKeywords() {
    $('kwList').innerHTML = state.keywords.map((k, i) => `<button type="button" class="chip" data-k="${i}" aria-label="Remove keyword ${esc(k)}">${esc(k)}<small>×</small></button>`).join('');
    for (const b of $('kwList').querySelectorAll('[data-k]')) b.onclick = () => { state.keywords.splice(Number(b.dataset.k), 1); persist(); renderKeywords(); };
}
$('kwInput').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const k = $('kwInput').value.trim().toLowerCase();
    if (k && !state.keywords.includes(k) && state.keywords.length < 12) { state.keywords.push(k); persist(); renderKeywords(); }
    $('kwInput').value = '';
});

// ---------- generate (fill empty lines only) ----------
let genCtl = null;
let genRev = -1;
$('generate').onclick = async () => {
    genCtl = new AbortController();
    genRev = state.rev;
    const sentIds = [...state.ids];
    $('generate').disabled = true; $('cancel').hidden = false;
    status('Filling empty lines…');
    const sent = [...state.lines];
    try {
        const d = await api('/spitfire/fill', { lines: sent, keywords: state.keywords }, genCtl.signal);
        // the fills were computed for the draft as sent: if it changed since (typed, added, removed, cleared),
        // none is applied; otherwise each goes to the line with the same id, and only if it is still empty
        if (genRev !== state.rev) { status('The draft changed during Generate. Nothing was applied. Press Generate again.'); return; }
        let n = 0;
        for (const f of d.filled) { const at = idx(sentIds[f.slot]); if (at >= 0 && !sent[f.slot].trim() && !state.lines[at].trim()) { state.lines[at] = f.text; n++; } }
        persist(); renderLines();
        const fails = d.failed.length ? ` ${d.failed.length} line(s) left empty: ${d.failed.map((x) => `line ${x.slot + 1}: ${x.reason}`).join(' ')}` : '';
        status(`Filled ${n} empty line(s). Your lines were not changed.${fails}`);
    } catch (e) {
        status(e.name === 'AbortError' ? (genRev !== state.rev ? 'The draft changed, so Generate stopped. Nothing was applied.' : 'Cancelled. Draft unchanged.') : `Generate failed: ${e.message}. Draft unchanged.`, e.name !== 'AbortError');
    } finally { $('generate').disabled = false; $('cancel').hidden = true; genCtl = null; }
};
$('cancel').onclick = () => genCtl?.abort();

// ---------- copy / save / clear ----------
const plain = () => state.lines.join('\n').replace(/\n+$/, '');
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(plain()); status('Copied.'); } catch { status('Copy is blocked here. Use Save .txt.', true); } };
$('save').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`${plain()}\n`], { type: 'text/plain' })); a.download = 'spitfire-verse.txt'; a.click(); status('Saved.'); };
$('clear').onclick = () => {
    if (state.lines.some((l) => l.trim()) && !confirm('Clear all lines? This cannot be undone.')) return;
    state.lines = ['', '', '', '']; state.ids = state.lines.map(newId); state.active = 0; persist(); renderLines(); $('cands').innerHTML = ''; cand = null; status('Cleared.');
};

// ---------- microphone ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
let listening = false;
let interimTimer = null;
function micState(s, cls = '') { $('micState').textContent = s; $('micState').className = `state ${cls}`; }
function setSpoken(text) {
    state.spoken = text.trim();
    $('transcript').textContent = state.spoken;
    $('insertSpoken').disabled = $('anchorSpoken').disabled = !state.spoken;
}
if (!SR) {
    $('micBtn').disabled = true;
    micState('speech not supported in this browser; type instead', 'error');
} else {
    $('micBtn').onclick = () => {
        if (listening) { rec?.stop(); return; }
        rec = new SR();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = navigator.language || 'en-US';
        rec.onstart = () => { listening = true; $('micBtn').textContent = 'Stop mic'; $('micBtn').classList.add('on'); micState('listening', 'listening'); };
        rec.onresult = (ev) => {
            let finalText = '';
            let interim = '';
            for (let i = ev.resultIndex; i < ev.results.length; i++) {
                if (ev.results[i].isFinal) finalText += ev.results[i][0].transcript; else interim += ev.results[i][0].transcript;
            }
            clearTimeout(interimTimer);
            if (finalText) { setSpoken(finalText); showRhymes(finalText); }
            else if (interim) {
                $('transcript').textContent = interim;
                // stable interim: unchanged for 700 ms
                interimTimer = setTimeout(() => { setSpoken(interim); showRhymes(interim); }, 700);
            }
        };
        rec.onerror = (ev) => {
            const msg = ev.error === 'not-allowed' || ev.error === 'service-not-allowed' ? 'microphone permission denied; type instead' : ev.error === 'no-speech' ? 'no speech heard' : `error: ${ev.error}`;
            micState(msg, 'error');
        };
        rec.onend = () => { listening = false; clearTimeout(interimTimer); $('micBtn').textContent = 'Start mic'; $('micBtn').classList.remove('on'); if ($('micState').textContent === 'listening') micState('stopped'); };
        try { rec.start(); } catch (e) { micState(`could not start: ${e.message}`, 'error'); }
    };
}
$('insertSpoken').onclick = () => { if (state.spoken) placeLine(state.spoken); };
$('anchorSpoken').onclick = () => { const w = lastWord(state.spoken); if (w) { $('anchor').value = w; showRhymes(w); } };

renderLines();
renderKeywords();
