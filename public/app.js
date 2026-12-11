// hum client: a small single-page app. Views: Create, Library, Explore, Song.
// The player (mini bar + full-screen Now Playing) is carried over from gppls daily.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PENDING = new Set(['queued', 'writing', 'generating']);
const isPending = (s) => PENDING.has(s.status);
const isReady = (s) => s.status === 'ready';
const PREFS_KEY = 'hum';
const DRAFT_KEY = 'hum-draft';

const els = {
    view: $('view'),
    credits: $('creditsCount'),
    mini: $('mini'), miniOpen: $('miniOpen'), miniArt: $('miniArt'), miniTitle: $('miniTitle'), miniSub: $('miniSub'), miniProgress: $('miniProgress'),
    np: $('np'), npBg: $('npBg'), npArt: $('npArt'), npTitle: $('npTitle'), npSub: $('npSub'), npContext: $('npContext'),
    npClose: $('npClose'), npMore: $('npMore'), npLike: $('npLike'), npRemix: $('npRemix'), npShare: $('npShare'),
    npLyricsSection: $('npLyricsSection'), npLyrics: $('npLyrics'),
    seek: $('seek'), currentTime: $('currentTime'), duration: $('duration'),
    repeat: $('repeatButton'), shuffle: $('shuffleButton'), mute: $('muteButton'), volume: $('volume'),
    upNext: $('upNext'), upNextSection: $('upNextSection'),
    scrim: $('scrim'), sheet: $('sheet'),
    handleDialog: $('handleDialog'), handleInput: $('handleInput'), handleError: $('handleError'), handleCancel: $('handleCancel'),
    toast: $('toast'),
};

// ---------- Preferences ----------

const prefs = (() => {
    try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; }
})();

function savePrefs(patch) {
    Object.assign(prefs, patch);
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* private mode */ }
}

// ---------- State ----------

const state = {
    me: null,
    songs: new Map(),          // every song we've seen, by id
    mine: [],                  // ids of my songs, newest first
    refresh: null,             // re-render hook for the current view's lists
    route: null,
    // player
    queue: [], index: -1, current: null, loadedId: null, context: 'hum',
    shuffle: Boolean(prefs.shuffle), repeat: prefs.repeat || 'off', seeking: false, pendingSeek: 0,
    // lyrics engine
    showRhymes: false, analyses: new Map(),
};

const audio = new Audio();
audio.preload = 'auto';
if (typeof prefs.volume === 'number') audio.volume = prefs.volume;

// ---------- Helpers ----------

async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch(`/api${path}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
    });
    if (res.status === 204) return null;
    let data = {};
    try { data = await res.json(); } catch { /* empty */ }
    if (!res.ok) {
        const err = new Error(data.error || `Request failed (${res.status})`);
        err.status = res.status;
        throw err;
    }
    return data;
}

function remember(songs) {
    for (const s of songs) state.songs.set(s.id, s);
    return songs;
}

function formatTime(t) {
    if (!Number.isFinite(t) || t < 0) return '0:00';
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
}

function shuffled(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

let toastTimer;
function toast(message, action) {
    els.toast.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
    if (action) els.toast.querySelector('button').addEventListener('click', () => { action.run(); els.toast.classList.remove('is-visible'); });
    els.toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('is-visible'), action ? 6000 : 2400);
}

const tags = (style) => style.split(',').map((t) => t.trim()).filter(Boolean);

function statusText(s) {
    if (s.status === 'queued') return 'Waiting…';
    if (s.status === 'writing') return 'Writing…';
    if (s.status === 'generating') return s.take > 1 ? `Recording take ${s.take}…` : 'Recording…';
    if (s.status === 'failed') return s.error || 'Failed';
    return '';
}

function subtitle(s, { withAuthor = false } = {}) {
    if (s.status !== 'ready') return statusText(s);
    const parts = [];
    if (withAuthor && s.author) parts.push(`@${s.author}`);
    const t = tags(s.style).slice(0, 2).join(', ');
    if (t) parts.push(t);
    parts.push(formatTime(s.duration));
    return parts.join(' · ');
}

function artHtml(s, { label = true } = {}) {
    const angle = (s.hue * 7) % 180;
    const overlay = isPending(s)
        ? `<span class="status"><span class="status-spinner"></span><span>${esc(statusText(s))}</span></span>`
        : s.status === 'failed' ? `<span class="status"><span>Didn’t work</span></span>` : '';
    return `<span class="art" style="--hue:${s.hue};--angle:${angle}">
        <span class="art-brand">hum</span>
        ${s.take ? `<span class="art-take">${s.take}</span>` : ''}
        ${label ? `<span class="art-label">${esc(s.title)}</span>` : ''}
        <span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>
        ${overlay}
    </span>`;
}

function cardHtml(s, { withAuthor = false } = {}) {
    const cls = ['card', isPending(s) && 'is-pending', s.status === 'failed' && 'is-failed', state.current?.id === s.id && 'is-current'].filter(Boolean).join(' ');
    const badges = [s.isPublic && s.mine && 'Public', s.kind === 'remix' && 'Remix', !s.instrumental && s.lyrics && !s.hasVocals && isReady(s) && 'Inst.'].filter(Boolean);
    return `<div class="card-wrap">
        <a class="${cls}" href="/song/${s.id}" data-link data-song="${s.id}">
            ${artHtml(s)}
            <span class="hover-play"><svg><use href="#i-play"/></svg></span>
            <span class="card-text">
                <span class="card-title">${esc(s.title)}${s.liked ? ' <span class="liked-dot" aria-label="Liked">♥</span>' : ''}${badges.length ? `<span class="badges">${badges.map((b) => `<span class="badge">${esc(b)}</span>`).join('')}</span>` : ''}</span>
                <span class="card-sub${s.status === 'failed' ? ' is-error' : ''}">${esc(subtitle(s, { withAuthor }))}</span>
            </span>
        </a>
        <button class="icon-btn more-btn" data-more="${s.id}" aria-label="More actions for ${esc(s.title)}"><svg><use href="#i-more"/></svg></button>
    </div>`;
}

// Licence obligations inherited from the generation corpus (server/songs.js toClient: credits).
function creditsHtml(c) {
    if (!c || (!c.attribution?.length && !c.output_license)) return '';
    const items = (c.attribution || []).map((a) => `${a.url ? `<a href="${esc(a.url)}" rel="noopener" target="_blank">${esc(a.title)}</a>` : esc(a.title)} by ${esc(a.author)} (${esc(a.license)})`);
    return `<p class="section-meta credits">Lyrics recombined from: ${items.join('; ') || 'see licence'}${c.output_license ? `. These lyrics are licensed ${esc(c.output_license.toUpperCase())}.` : ''}</p>`;
}

function lyricsHtml(text, analysis) {
    // Section markers become small headings; blank lines around them collapse into the heading's margin.
    // With an analysis, words in the same rhyme family share a highlight color.
    const lines = analysis ? analysis.sections.flatMap((sec) => sec.lines) : [];
    const families = analysis ? Object.keys(analysis.rhyme_families) : [];
    let next = 0;
    let out = '';
    for (const line of text.split('\n')) {
        const t = line.trim();
        const m = t.match(/^\[(.+)\]$/);
        if (m) { out = `${out.replace(/\n+$/, '')}<span class="lyric-section">${esc(m[1])}</span>`; continue; }
        const a = t && lines[next]?.text === t ? lines[next++] : null;
        out += `${a ? highlightLine(a, families) : esc(line)}\n`;
    }
    return out.trim();
}

function highlightLine(a, families) {
    let html = '';
    let at = 0;
    for (const tok of a.tokens) {
        if (!tok.family) continue;
        const n = families.indexOf(tok.family) % 8;
        html += `${esc(a.text.slice(at, tok.start))}<mark class="rf rf${n}">${esc(a.text.slice(tok.start, tok.end))}</mark>`;
        at = tok.end;
    }
    return html + esc(a.text.slice(at));
}

function renderCredits() {
    if (state.me) els.credits.textContent = state.me.credits;
}

// ---------- Router ----------

function navigate(url, { replace = false } = {}) {
    if (url !== location.pathname + location.search) {
        history[replace ? 'replaceState' : 'pushState']({}, '', url);
    }
    route();
}

function route() {
    const path = location.pathname;
    const params = new URLSearchParams(location.search);
    state.refresh = null;
    let name;
    if (path === '/' || path === '/create') { name = 'create'; renderCreate(params); }
    else if (path === '/library') { name = 'library'; renderLibrary(params); }
    else if (path === '/explore') { name = 'explore'; renderExplore(params); }
    else if (path.startsWith('/song/')) { name = 'song'; renderSong(decodeURIComponent(path.slice(6))); }
    else { name = 'missing'; renderMissing(); }
    state.route = name;
    document.querySelectorAll('[data-nav]').forEach((a) => {
        if (a.dataset.nav === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (!state.current || audio.paused) document.title = { create: 'hum — make a song', library: 'Library · hum', explore: 'Explore · hum' }[name] || 'hum';
}

function view(html, { fresh = true } = {}) {
    els.view.innerHTML = `<div class="${fresh ? 'view' : ''}">${html}</div>`;
    if (fresh) window.scrollTo(0, 0);
}

function renderMissing() {
    view(`<div class="empty"><strong>Nothing here</strong>That page doesn’t exist.<br><a class="pill" href="/" data-link>Make a song</a></div>`);
}

// ---------- Create ----------

const IDEAS = [
    'a sunny surf-rock song about skipping work',
    'lo-fi beat for studying on a rainy night',
    'an 80s synthwave anthem about driving at midnight',
    'a country ballad about a dog named Biscuit',
    'a hype trap song about finishing my taxes',
    'an acoustic lullaby for a newborn',
    'a disco track about leftovers in the fridge',
    'a cinematic orchestral piece for a sunrise',
];

const STYLE_TAGS = ['pop', 'indie', 'hip hop', 'lo-fi', 'r&b', 'rock', 'synthwave', 'house', 'trap', 'country', 'folk', 'jazz', 'ambient', 'cinematic', 'funk', 'punk', 'acoustic', 'upbeat', 'melancholy', 'dreamy', 'female vocals', 'male vocals'];
const DURATIONS = [[30, '0:30'], [60, '1:00'], [120, '2:00'], [180, '3:00']];

function loadDraft() {
    try { return { mode: 'simple', instrumental: false, duration: 120, ...JSON.parse(sessionStorage.getItem(DRAFT_KEY)) }; } catch { return { mode: 'simple', instrumental: false, duration: 120 }; }
}

function saveDraft(d) {
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* private mode */ }
}

async function renderCreate(params) {
    const draft = loadDraft();
    const remixId = params.get('remix');
    let parent = remixId ? state.songs.get(remixId) : null;
    if (remixId && !parent) {
        try { parent = remember([(await api(`/songs/${encodeURIComponent(remixId)}`)).song])[0]; } catch { parent = null; }
    }
    const caps = state.me?.capabilities || {};
    const cost = state.me?.costPerCreate ?? 10;
    const takes = state.me?.takesPerCreate ?? 2;
    const durations = DURATIONS.filter(([d]) => d <= (state.me?.maxDuration ?? 240));

    const modeSeg = `<div class="segmented" role="group" aria-label="Mode">
        <button type="button" data-mode="simple" aria-pressed="${draft.mode === 'simple'}">Simple</button>
        <button type="button" data-mode="custom" aria-pressed="${draft.mode === 'custom'}">Custom</button>
    </div>`;

    // A remix starts at the original's length; a new song at the draft's.
    const nearest = (sec) => durations.reduce((best, [d]) => (Math.abs(d - sec) < Math.abs(best - sec) ? d : best), durations[0][0]);
    let duration = parent ? nearest(parent.duration) : Number(draft.duration);
    const durationSeg = `<div class="segmented" role="group" aria-label="Length">
        ${durations.map(([d, l]) => `<button type="button" data-duration="${d}" aria-pressed="${duration === d}">${l}</button>`).join('')}
    </div>`;

    const notices = [];
    if (caps.demo) notices.push('<strong>Demo mode.</strong> No audio model keys are set, so hum is using its built-in synth (up to a minute). Add a Stable Audio or ElevenLabs key on the server for real songs.');
    else if (!caps.vocals && !parent) notices.push('<strong>Instrumental only.</strong> This server makes music with Stable Audio, which doesn’t sing. Lyrics are kept with the song; add an ElevenLabs key for vocals.');

    const remixBlock = parent ? `
        <div class="remix-of">
            ${artHtml(parent, { label: false })}
            <span class="card-text"><span class="eyebrow">Remixing</span><span class="card-title">${esc(parent.title)}</span><span class="card-sub">${esc(parent.style)}</span></span>
            <a class="icon-btn" href="/" data-link aria-label="Cancel remix"><svg><use href="#i-close"/></svg></a>
        </div>
        <label class="field"><span class="field-label">New style</span>
            <input class="input" id="fStyle" value="${esc(parent.style)}" placeholder="e.g. slowed, reverb, jazz trio" maxlength="200"></label>
        <label class="field"><span class="field-label">What should change? <span class="field-hint">optional</span></span>
            <input class="input" id="fDescription" placeholder="e.g. make it a late-night jazz version" maxlength="500"></label>
        ${caps.stability ? `<div class="field"><span class="field-label">How far to take it</span>
            <div class="range-row"><span>Close</span><input type="range" id="fStrength" min="30" max="95" value="70" aria-label="Remix strength"><span>Reimagined</span></div></div>` : ''}
    ` : '';

    const simpleBlock = `
        <label class="field"><span class="field-label">Describe your song <span class="field-hint counter" id="descCount"></span></span>
            <textarea class="textarea big" id="fDescription" maxlength="500" placeholder="A song about…">${esc(draft.description || '')}</textarea></label>
        <div class="chips scroll" aria-label="Ideas">${IDEAS.map((i) => `<button type="button" class="chip" data-idea="${esc(i)}"><svg><use href="#i-sparkle"/></svg>${esc(i)}</button>`).join('')}</div>`;

    const customBlock = `
        <div class="field" id="lyricsField" ${draft.instrumental ? 'hidden' : ''}>
            <span class="field-label"><span>Lyrics</span>
                <button type="button" class="pill pill-soft pill-sm" id="writeLyrics"><svg><use href="#i-sparkle"/></svg>Write for me</button></span>
            <input class="input" id="fAbout" maxlength="500" placeholder="What’s it about? (for Write for me)" value="${esc(draft.description || '')}">
            <textarea class="textarea lyrics" id="fLyrics" maxlength="4000" placeholder="[Verse 1]&#10;Write your own lyrics, or leave blank and hum will write them&#10;&#10;[Chorus]&#10;…">${esc(draft.lyrics || '')}</textarea>
            <div class="rhyme-helper" id="rhymeHelper" hidden></div>
            <div class="lyric-check" id="lyricCheck" hidden aria-live="polite"></div>
        </div>
        <label class="field"><span class="field-label">Style</span>
            <input class="input" id="fStyle" maxlength="200" placeholder="e.g. dreamy indie pop, female vocals, 100 bpm" value="${esc(draft.style || '')}"></label>
        <div class="chips" id="styleChips">${STYLE_TAGS.map((t) => `<button type="button" class="chip" data-tag="${esc(t)}" aria-pressed="false">${esc(t)}</button>`).join('')}</div>
        <label class="field"><span class="field-label">Title <span class="field-hint">optional</span></span>
            <input class="input" id="fTitle" maxlength="80" placeholder="Leave blank and hum will name it" value="${esc(draft.title || '')}"></label>`;

    view(`
        <header class="page-head">
            <h1 class="page-title">${parent ? 'Remix it' : 'Make a song'}</h1>
            <p class="page-sub">${parent ? `hum records ${takes} new takes in the style you pick.` : `Describe it, or bring your own lyrics. hum writes the rest and records ${takes} takes.`}</p>
        </header>
        <form class="composer" id="composer" novalidate>
            ${parent ? '' : `<div class="composer-top">${modeSeg}</div>`}
            ${parent ? remixBlock : draft.mode === 'custom' ? customBlock : simpleBlock}
            ${notices.map((n) => `<p class="notice">${n}</p>`).join('')}
            <div class="options">
                ${parent ? '' : `<label class="switch"><input type="checkbox" id="fInstrumental" ${draft.instrumental ? 'checked' : ''}>Instrumental</label>`}
                ${durationSeg}
            </div>
            <div class="create-bar">
                <button class="pill" id="createButton" type="submit"><svg><use href="#i-sparkle"/></svg>${parent ? 'Remix' : 'Create'}</button>
                <span class="cost">${cost} credits · ${takes} takes</span>
            </div>
        </form>
        <section class="section" aria-labelledby="recentTitle">
            <div class="section-head">
                <div><h2 class="section-title" id="recentTitle">Recent</h2></div>
                <a class="pill pill-soft pill-sm" href="/library" data-link>See all</a>
            </div>
            <div class="library list" id="recent"></div>
        </section>`);

    const form = $('composer');
    const sync = () => {
        const d = loadDraft();
        if (parent) return d;
        const desc = $('fDescription') || $('fAbout');
        if (desc) d.description = desc.value;
        if ($('fLyrics')) d.lyrics = $('fLyrics').value;
        if ($('fStyle')) d.style = $('fStyle').value;
        if ($('fTitle')) d.title = $('fTitle').value;
        if ($('fInstrumental')) d.instrumental = $('fInstrumental').checked;
        saveDraft(d);
        return d;
    };

    const updateCount = () => {
        const el = $('descCount');
        if (el) el.textContent = `${$('fDescription').value.length}/500`;
    };
    updateCount();

    const markTags = () => {
        const current = new Set(tags($('fStyle')?.value || '').map((t) => t.toLowerCase()));
        document.querySelectorAll('[data-tag]').forEach((c) => c.setAttribute('aria-pressed', String(current.has(c.dataset.tag))));
    };
    markTags();

    form.addEventListener('input', (e) => {
        sync();
        if (e.target.id === 'fDescription') updateCount();
        if (e.target.id === 'fStyle') markTags();
        if (e.target.id === 'fInstrumental' && $('lyricsField')) $('lyricsField').hidden = e.target.checked;
    });

    form.addEventListener('click', async (e) => {
        const modeBtn = e.target.closest('[data-mode]');
        if (modeBtn) {
            const d = sync();
            d.mode = modeBtn.dataset.mode;
            saveDraft(d);
            renderCreate(params);
            return;
        }
        const dBtn = e.target.closest('[data-duration]');
        if (dBtn) {
            duration = Number(dBtn.dataset.duration);
            if (!parent) {
                const d = sync();
                d.duration = duration;
                saveDraft(d);
            }
            document.querySelectorAll('[data-duration]').forEach((b) => b.setAttribute('aria-pressed', String(b === dBtn)));
            return;
        }
        const idea = e.target.closest('[data-idea]');
        if (idea) {
            $('fDescription').value = idea.dataset.idea;
            sync();
            updateCount();
            $('fDescription').focus();
            return;
        }
        const tag = e.target.closest('[data-tag]');
        if (tag) {
            const input = $('fStyle');
            const list = tags(input.value);
            const i = list.findIndex((t) => t.toLowerCase() === tag.dataset.tag);
            if (i >= 0) list.splice(i, 1); else list.push(tag.dataset.tag);
            input.value = list.join(', ');
            sync();
            markTags();
            return;
        }
        if (e.target.closest('#writeLyrics')) {
            const btn = $('writeLyrics');
            const d = sync();
            if (!d.description?.trim() && !d.title?.trim() && !d.style?.trim()) {
                toast('Say what it’s about first');
                $('fAbout').focus();
                return;
            }
            btn.classList.add('is-busy');
            btn.lastChild.textContent = 'Writing…';
            try {
                const out = await api('/write', { method: 'POST', body: { idea: d.description, title: d.title, style: d.style, duration: d.duration } });
                $('fLyrics').value = out.lyrics;
                if (!$('fStyle').value.trim()) $('fStyle').value = out.style;
                if (!$('fTitle').value.trim()) $('fTitle').value = out.title;
                sync();
                markTags();
                if (out.source === 'template') toast('Used a starter template (Claude isn’t configured on this server)');
            } catch (err) {
                toast(err.message);
            } finally {
                btn.classList.remove('is-busy');
                btn.lastChild.textContent = 'Write for me';
            }
        }
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = $('createButton');
        const d = sync();
        let body;
        if (parent) {
            body = {
                parentId: parent.id,
                style: $('fStyle').value,
                description: $('fDescription').value,
                duration,
                remixStrength: $('fStrength') ? Number($('fStrength').value) / 100 : undefined,
            };
        } else if (d.mode === 'custom') {
            body = { mode: 'custom', title: d.title, style: d.style, lyrics: d.instrumental ? '' : d.lyrics, description: d.description, instrumental: d.instrumental, duration: d.duration };
            if (!body.style?.trim() && !body.lyrics?.trim() && !body.description?.trim()) {
                toast('Add a style or some lyrics');
                $('fStyle').focus();
                return;
            }
        } else {
            body = { mode: 'simple', description: d.description, instrumental: d.instrumental, duration: d.duration };
            if (!body.description?.trim()) {
                toast('Describe your song first');
                $('fDescription').focus();
                return;
            }
        }
        btn.classList.add('is-busy');
        try {
            const out = await api('/songs', { method: 'POST', body });
            remember(out.songs);
            state.mine = [...out.songs.map((s) => s.id), ...state.mine.filter((id) => !out.songs.some((s) => s.id === id))];
            state.me.credits = out.credits;
            renderCredits();
            if (!parent) saveDraft({ mode: d.mode, instrumental: d.instrumental, duration: d.duration, style: d.mode === 'custom' ? d.style : '' });
            if (parent) navigate('/', { replace: true }); else renderCreate(new URLSearchParams());
            schedulePoll(200);
            toast(parent ? 'Remixing…' : 'Writing your song…');
        } catch (err) {
            toast(err.message);
        } finally {
            btn.classList.remove('is-busy');
        }
    });

    const renderRecent = () => {
        const list = $('recent');
        if (!list) return;
        const songs = state.mine.slice(0, 8).map((id) => state.songs.get(id)).filter(Boolean);
        list.innerHTML = songs.length
            ? songs.map((s) => cardHtml(s)).join('')
            : '<p class="empty">Your songs will show up here.</p>';
    };
    state.refresh = renderRecent;
    renderRecent();
    if ($('fLyrics')) setupLyricCheck();
}

// ---------- Lyric check (custom mode) ----------

const SCHEME_KINDS = { perfect: 'perfect', near: 'near', slant: 'slant' };

function setupLyricCheck() {
    const area = $('fLyrics');
    const panel = $('lyricCheck');
    const helper = $('rhymeHelper');
    let timer = 0;
    let seq = 0;
    const run = () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
            const lyrics = area.value;
            if (lyrics.trim().split('\n').filter((l) => l.trim() && !/^\[.*\]$/.test(l.trim())).length < 2) { panel.hidden = true; return; }
            const mine = ++seq;
            try {
                const { analysis } = await api('/lyrics/analyze', { method: 'POST', body: { lyrics, style: $('fStyle')?.value || '', title: $('fTitle')?.value || '' } });
                if (mine !== seq) return;
                panel.innerHTML = lyricCheckHtml(analysis);
                panel.hidden = false;
            } catch { panel.hidden = true; }
        }, 450);
    };

    // Rhymes for the line you're answering: the end word of the line above the caret.
    const rhymeCache = new Map();
    let shownFor = '';
    const updateHelper = () => {
        const before = area.value.slice(0, area.selectionStart).split('\n');
        before.pop();
        const prev = before.reverse().find((l) => l.trim() && !/^\[.*\]$/.test(l.trim()));
        const word = prev ? (prev.replace(/\([^)]*\)/g, '').toLowerCase().match(/[a-z']+(?=[^a-z']*$)/) || [])[0] : null;
        if (!word || document.activeElement !== area) { helper.hidden = true; shownFor = ''; return; }
        if (word === shownFor) return;
        shownFor = word;
        const show = (rhymes) => {
            if (shownFor !== word) return;
            if (!rhymes.length) { helper.hidden = true; return; }
            helper.innerHTML = `<span class="rh-label">Rhymes with <b>${esc(word)}</b></span>${rhymes.slice(0, 14).map((r) => `<button type="button" class="rh-word rh-${SCHEME_KINDS[r.kind] || 'slant'}" data-rhyme="${esc(r.word)}" title="${r.kind} rhyme">${esc(r.word)}</button>`).join('')}`;
            helper.hidden = false;
        };
        if (rhymeCache.has(word)) return show(rhymeCache.get(word));
        api(`/lyrics/rhymes?word=${encodeURIComponent(word)}`).then((r) => { rhymeCache.set(word, r.rhymes); show(r.rhymes); }).catch(() => {});
    };

    helper.addEventListener('mousedown', (e) => e.preventDefault()); // keep the caret in the textarea
    helper.addEventListener('click', (e) => {
        const b = e.target.closest('[data-rhyme]');
        if (!b) return;
        const { selectionStart: a, selectionEnd: z, value } = area;
        const pad = a > 0 && !/\s$/.test(value.slice(0, a)) ? ' ' : '';
        area.setRangeText(pad + b.dataset.rhyme, a, z, 'end');
        area.dispatchEvent(new Event('input', { bubbles: true }));
        area.focus();
    });
    area.addEventListener('input', () => { run(); updateHelper(); });
    for (const ev of ['keyup', 'click', 'focus']) area.addEventListener(ev, updateHelper);
    area.addEventListener('blur', () => setTimeout(updateHelper, 150));
    $('fStyle')?.addEventListener('input', run);
    run();
}

function lyricCheckHtml(a) {
    const s = a.summary;
    const tips = [];
    for (const sec of a.sections) for (const l of sec.lines) for (const c of l.cliches) tips.push(`“${esc(c)}” is a stock phrase. Can you say it a way nobody has?`);
    for (const sec of a.sections) {
        const rhymed = sec.lines.filter((l) => l.rhymed).length;
        if (sec.lines.length >= 4 && rhymed / sec.lines.length < 0.5) tips.push(`${esc(sec.name)} barely rhymes (${esc(sec.rhyme_scheme)}).`);
    }
    if (!a.composition.has_chorus && !a.composition.hooks.length && s.lines >= 8) tips.push('No chorus or repeated hook yet. Add a [Chorus] that comes back.');
    if (a.composition.title && a.composition.has_chorus && a.composition.title_in_chorus === false) tips.push('The title never appears in the chorus.');
    if (a.composition.duplicate_verses) tips.push('Two verses are identical. Verse 2 should move the story on.');
    const fams = Object.values(a.rhyme_families).slice(0, 4).map((f) => f.words.slice(0, 4).join(' / '));
    return `
        <div class="lc-head">
            <span class="lc-score" title="Form score against the ${esc(a.genre)} profile">${Math.round(a.score.total)}</span>
            <div class="lc-schemes">${a.sections.map((sec) => `<span class="lc-scheme"><b>${esc(sec.name)}</b> ${esc(sec.rhyme_scheme)}</span>`).join('')}</div>
        </div>
        <p class="lc-stats">${s.syllables_per_line} syllables a line · ${Math.round(s.end_rhyme_rate * 100)}% end rhymes · ${s.internal_rhymes} internal · ${s.multisyllabic_rhymes} multisyllabic${s.cliche_count ? ` · ${s.cliche_count} cliché${s.cliche_count > 1 ? 's' : ''}` : ''}</p>
        ${fams.length ? `<p class="lc-fams">${fams.map((f) => `<span>${esc(f)}</span>`).join('')}</p>` : ''}
        ${tips.length ? `<ul class="lc-tips">${tips.slice(0, 3).map((t) => `<li>${t}</li>`).join('')}</ul>` : ''}`;
}

// ---------- Library ----------

function renderLibrary(params) {
    const filter = params.get('filter') || 'all';
    const layout = prefs.layout || 'grid';
    view(`
        <header class="page-head"><h1 class="page-title">Library</h1></header>
        <div class="section-head">
            <div>
                <div class="segmented" role="group" aria-label="Filter">
                    ${[['all', 'All'], ['liked', 'Liked'], ['public', 'Public']].map(([k, l]) => `<button data-filter="${k}" aria-pressed="${filter === k}">${l}</button>`).join('')}
                </div>
                <p class="section-meta" id="libCount"></p>
            </div>
            <div class="section-tools">
                <button class="pill pill-sm" id="playAllButton"><svg><use href="#i-play"/></svg>Play</button>
                <button class="pill pill-outline pill-sm" id="shuffleAllButton"><svg><use href="#i-shuffle"/></svg>Shuffle</button>
                <div class="segmented" role="group" aria-label="Layout">
                    <button data-layout="grid" aria-pressed="${layout === 'grid'}" aria-label="Grid view"><svg><use href="#i-grid"/></svg></button>
                    <button data-layout="list" aria-pressed="${layout === 'list'}" aria-label="List view"><svg><use href="#i-list"/></svg></button>
                </div>
            </div>
        </div>
        <div class="library ${layout}" id="library"></div>`);

    let liked = [];
    const current = () => {
        if (filter === 'liked') return liked.map((id) => state.songs.get(id)).filter(Boolean).filter((s) => s.liked);
        const mine = state.mine.map((id) => state.songs.get(id)).filter(Boolean);
        return filter === 'public' ? mine.filter((s) => s.isPublic) : mine;
    };

    const render = () => {
        const songs = current();
        const lib = $('library');
        if (!lib) return;
        $('libCount').textContent = songs.length ? `${songs.length} song${songs.length === 1 ? '' : 's'}` : '';
        const ready = songs.filter(isReady);
        $('playAllButton').disabled = $('shuffleAllButton').disabled = !ready.length;
        if (!songs.length) {
            lib.innerHTML = {
                all: '<div class="empty"><strong>No songs yet</strong>Make your first one in a few seconds.<br><a class="pill" href="/" data-link>Make a song</a></div>',
                liked: '<div class="empty"><strong>Nothing liked yet</strong>Tap the heart on any song to keep it here.<br><a class="pill" href="/explore" data-link>Explore</a></div>',
                public: '<div class="empty"><strong>Nothing published</strong>Publish a song from its menu to share it on Explore.</div>',
            }[filter];
            return;
        }
        lib.innerHTML = songs.map((s) => cardHtml(s, { withAuthor: filter === 'liked' })).join('');
    };
    state.refresh = render;
    render();

    if (filter === 'liked') {
        api('/songs?scope=liked').then(({ songs }) => { liked = remember(songs).map((s) => s.id); render(); }).catch((err) => toast(err.message));
    }

    els.view.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => {
        navigate(b.dataset.filter === 'all' ? '/library' : `/library?filter=${b.dataset.filter}`, { replace: true });
    }));
    els.view.querySelectorAll('[data-layout]').forEach((b) => b.addEventListener('click', () => {
        savePrefs({ layout: b.dataset.layout });
        $('library').className = `library ${b.dataset.layout}`;
        els.view.querySelectorAll('[data-layout]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }));
    const label = { all: 'Your library', liked: 'Liked songs', public: 'Your public songs' }[filter];
    $('playAllButton').addEventListener('click', () => playList(current().filter(isReady).map((s) => s.id), label));
    $('shuffleAllButton').addEventListener('click', () => playList(current().filter(isReady).map((s) => s.id), label, { shuffle: true }));
}

// ---------- Explore ----------

function renderExplore(params) {
    const sort = params.get('sort') === 'new' ? 'new' : 'trending';
    const q = params.get('q') || '';
    view(`
        <header class="page-head">
            <h1 class="page-title">Explore</h1>
            <p class="page-sub">Songs people have published on hum.</p>
        </header>
        <div class="section-head">
            <div class="segmented" role="group" aria-label="Sort">
                <button data-sort="trending" aria-pressed="${sort === 'trending'}">Trending</button>
                <button data-sort="new" aria-pressed="${sort === 'new'}">New</button>
            </div>
            <div class="section-tools" style="flex:1;max-width:360px">
                <input class="input" type="search" id="exploreSearch" placeholder="Search titles, styles, handles" value="${esc(q)}" style="height:38px;border-radius:10px;font-size:15px">
            </div>
        </div>
        <div class="library grid" id="explore"></div>`);

    let ids = [];
    const render = () => {
        const lib = $('explore');
        if (!lib) return;
        const songs = ids.map((id) => state.songs.get(id)).filter(Boolean);
        lib.innerHTML = songs.length
            ? songs.map((s) => cardHtml(s, { withAuthor: true })).join('')
            : `<div class="empty"><strong>${q ? 'No matches' : 'Quiet in here'}</strong>${q ? 'Try a different search.' : 'Publish a song and it’ll show up here.'}</div>`;
    };
    $('explore').innerHTML = Array.from({ length: 8 }, () => '<div class="card skeleton"><span class="art shimmer"></span><span class="bar"></span><span class="bar"></span></div>').join('');
    const load = () => api(`/explore?sort=${sort}&q=${encodeURIComponent(q)}`)
        .then(({ songs }) => { ids = remember(songs).map((s) => s.id); render(); })
        .catch((err) => { $('explore').innerHTML = `<div class="error"><strong>Couldn’t load Explore</strong>${esc(err.message)}</div>`; });
    load();
    state.refresh = render;

    els.view.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
        const p = new URLSearchParams({ sort: b.dataset.sort });
        if (q) p.set('q', q);
        navigate(`/explore?${p}`, { replace: true });
    }));
    let t;
    $('exploreSearch').addEventListener('input', (e) => {
        clearTimeout(t);
        t = setTimeout(() => {
            const p = new URLSearchParams({ sort });
            if (e.target.value.trim()) p.set('q', e.target.value.trim());
            history.replaceState({}, '', `/explore?${p}`);
            renderExplore(p);
            const input = $('exploreSearch');
            input.focus();
            input.setSelectionRange(input.value.length, input.value.length);
        }, 300);
    });
}

// ---------- Song page ----------

async function renderSong(id) {
    let song = state.songs.get(id);
    if (!song) {
        view('<div class="hero is-loading"><div class="hero-art"></div><div class="hero-body"><p class="hero-sub">Loading…</p></div></div>');
        try {
            song = remember([(await api(`/songs/${encodeURIComponent(id)}`)).song])[0];
        } catch {
            view('<div class="empty"><strong>Song not found</strong>It may be private or deleted.<br><a class="pill" href="/explore" data-link>Explore</a></div>');
            return;
        }
        if (state.route !== 'song' || location.pathname !== `/song/${id}`) return;
    }

    const render = (fresh = true) => {
        const s = state.songs.get(id);
        if (!s) return;
        const siblings = s.mine ? state.mine.map((x) => state.songs.get(x)).filter((x) => x && x.batchId === s.batchId && x.id !== s.id) : [];
        const eyebrow = [s.kind === 'remix' ? 'Remix' : 'Song', s.take && siblings.length ? `Take ${s.take}` : '', s.isPublic ? 'Public' : s.mine ? 'Private' : ''].filter(Boolean).join(' · ');
        const sub = [s.author ? `@${s.author}` : s.mine ? 'You' : '', isReady(s) ? formatTime(s.duration) : statusText(s)].filter(Boolean).join(' · ');
        const details = [
            ['Style', esc(s.style) || '—'],
            s.description && ['Prompt', esc(s.description)],
            s.parentId && ['Remix of', `<a href="/song/${s.parentId}" data-link>${esc(s.parentTitle || 'original')}</a>`],
            s.lyrics && !s.instrumental && !s.hasVocals && isReady(s) && ['Vocals', 'Not sung — this take was made by an instrumental model'],
            s.provider && ['Made with', { stability: 'Stable Audio 3', elevenlabs: 'ElevenLabs Music', demo: 'hum demo synth' }[s.provider] || esc(s.provider)],
            ['Created', new Date(s.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })],
            s.isPublic && ['Plays', `${s.plays} · ${s.likes} like${s.likes === 1 ? '' : 's'}`],
        ].filter(Boolean);

        view(`
            <section class="hero">
                <div class="hero-art">${artHtml(s)}</div>
                <div class="hero-body">
                    <p class="eyebrow">${esc(eyebrow)}</p>
                    <div class="hero-title-row" id="titleRow">
                        <h1 class="hero-title">${esc(s.title)}</h1>
                        ${s.mine ? '<button class="icon-btn" id="renameButton" aria-label="Rename"><svg><use href="#i-edit"/></svg></button>' : ''}
                    </div>
                    <p class="hero-sub${s.status === 'failed' ? ' is-error' : ''}">${esc(sub)}</p>
                </div>
                <div class="hero-actions">
                    <button class="pill" id="songPlay" ${isReady(s) ? '' : 'disabled'}><svg><use href="#i-play"/></svg>Play</button>
                    <button class="pill pill-outline" id="songRemix" ${isReady(s) ? '' : 'disabled'}><svg><use href="#i-remix"/></svg>Remix</button>
                    <button class="icon-btn${s.liked ? ' is-liked' : ''}" id="songLike" aria-label="${s.liked ? 'Unlike' : 'Like'}" aria-pressed="${s.liked}" ${isReady(s) ? '' : 'disabled'}><svg><use href="#${s.liked ? 'i-heart' : 'i-heart-outline'}"/></svg></button>
                    <button class="icon-btn" data-more="${s.id}" aria-label="More actions"><svg><use href="#i-more"/></svg></button>
                </div>
            </section>
            <div class="song-layout">
                <section>
                    <div class="section-head lyrics-head"><h2 class="section-title">${s.instrumental ? 'Instrumental' : 'Lyrics'}</h2>
                        ${!s.instrumental && s.lyrics ? `<button class="pill pill-soft pill-sm" id="rhymeToggle" aria-pressed="${Boolean(state.showRhymes)}">Rhymes</button>` : ''}</div>
                    ${s.instrumental || !s.lyrics ? `<p class="section-meta">${s.status === 'writing' ? 'Writing…' : 'No lyrics on this one.'}</p>` : `<div class="lyrics" id="songLyrics">${lyricsHtml(s.lyrics, state.showRhymes ? state.analyses.get(s.id) : null)}</div><p class="section-meta" id="rhymeLegend"></p>${creditsHtml(s.credits)}`}
                </section>
                <aside>
                    ${siblings.length ? `<h2 class="section-title">Other take${siblings.length > 1 ? 's' : ''}</h2><div class="library list takes">${siblings.map((x) => cardHtml(x)).join('')}</div><div style="height:28px"></div>` : ''}
                    <h2 class="section-title">Details</h2>
                    <dl class="details">${details.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
                </aside>
            </div>`, { fresh });

        $('songPlay').addEventListener('click', () => {
            if (state.current?.id === s.id) togglePlay();
            else playList([s.id, ...siblings.filter(isReady).map((x) => x.id)], s.title);
        });
        $('songRemix').addEventListener('click', () => navigate(`/create?remix=${s.id}`));
        $('songLike').addEventListener('click', () => like(s.id));
        $('renameButton')?.addEventListener('click', () => startRename(s));
        $('rhymeToggle')?.addEventListener('click', async () => {
            state.showRhymes = !state.showRhymes;
            if (state.showRhymes && !state.analyses.has(s.id)) {
                try {
                    state.analyses.set(s.id, (await api('/lyrics/analyze', { method: 'POST', body: { lyrics: s.lyrics, style: s.style, title: s.title } })).analysis);
                } catch (err) { toast(err.message); state.showRhymes = false; }
            }
            render(false);
        });
        if (state.showRhymes && state.analyses.has(s.id)) {
            const a = state.analyses.get(s.id);
            $('rhymeLegend').textContent = `Scheme ${a.sections.map((x) => `${x.name} ${x.rhyme_scheme}`).join(' · ')} · rhyme density ${a.summary.rhyme_density}`;
        }
        if (state.current?.id === s.id) $('songPlay').innerHTML = `<svg><use href="#${audio.paused ? 'i-play' : 'i-pause'}"/></svg>${audio.paused ? 'Play' : 'Pause'}`;
    };
    state.refresh = () => {
        // Don't clobber an in-progress rename.
        if (!document.querySelector('.title-input')) render(false);
    };
    render();
    document.title = `${song.title} · hum`;
}

function startRename(s) {
    const row = $('titleRow');
    row.innerHTML = `<input class="title-input" id="titleInput" maxlength="80" value="${esc(s.title)}" aria-label="Song title">`;
    const input = $('titleInput');
    input.focus();
    input.select();
    let done = false;
    const finish = async (save) => {
        if (done) return;
        done = true;
        const title = input.value.trim();
        if (save && title && title !== s.title) {
            try {
                remember([(await api(`/songs/${s.id}`, { method: 'PATCH', body: { title } })).song]);
                if (state.current?.id === s.id) { state.current = state.songs.get(s.id); renderNowPlaying(); }
            } catch (err) { toast(err.message); }
        }
        state.refresh?.();
    };
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
}

// ---------- Song actions ----------

async function like(id) {
    try {
        const { song } = await api(`/songs/${id}/like`, { method: 'POST' });
        remember([song]);
        toast(song.liked ? 'Added to Liked' : 'Removed from Liked');
        refreshAll();
    } catch (err) { toast(err.message); }
}

async function setPublic(id, isPublic) {
    try {
        const { song } = await api(`/songs/${id}`, { method: 'PATCH', body: { isPublic } });
        remember([song]);
        toast(isPublic ? 'Published to Explore' : 'Now private');
        refreshAll();
    } catch (err) {
        if (err.status === 428) {
            const handle = await askHandle();
            if (handle) setPublic(id, isPublic);
        } else toast(err.message);
    }
}

async function remove(id) {
    const s = state.songs.get(id);
    if (!confirm(`Delete “${s.title}”? This can’t be undone.`)) return;
    try {
        await api(`/songs/${id}`, { method: 'DELETE' });
        state.songs.delete(id);
        state.mine = state.mine.filter((x) => x !== id);
        state.queue = state.queue.filter((x) => x !== id);
        if (state.current?.id === id) { audio.pause(); state.current = null; els.mini.hidden = true; document.body.classList.remove('has-player'); }
        toast('Deleted');
        if (state.route === 'song') navigate('/library', { replace: true }); else refreshAll();
    } catch (err) { toast(err.message); }
}

function reusePrompt(s) {
    saveDraft({
        mode: 'custom',
        title: '',
        style: s.style,
        lyrics: s.instrumental ? '' : s.lyrics,
        description: s.description,
        instrumental: s.instrumental,
        duration: DURATIONS.reduce((best, [d]) => (Math.abs(d - s.duration) < Math.abs(best - s.duration) ? d : best), 120),
    });
    navigate('/');
    toast('Loaded into Create');
}

async function share(s) {
    const url = `${location.origin}/song/${s.id}`;
    try {
        if (navigator.share) await navigator.share({ title: s.title, text: `${s.title} — made on hum`, url });
        else {
            await navigator.clipboard.writeText(url);
            toast(s.isPublic || !s.mine ? 'Link copied' : 'Link copied — publish it so others can listen');
        }
    } catch { /* dismissed */ }
}

// Bottom action sheet for a song
let sheetFocus = null;
function openSheet(id) {
    const s = state.songs.get(id);
    if (!s) return;
    const ready = isReady(s);
    const items = [
        ready && ['play', 'i-play', state.current?.id === s.id ? 'Playing' : 'Play'],
        ready && ['like', s.liked ? 'i-heart' : 'i-heart-outline', s.liked ? 'Unlike' : 'Like'],
        ready && ['remix', 'i-remix', 'Remix'],
        ['reuse', 'i-reuse', 'Reuse prompt'],
        s.mine && ready && (s.isPublic ? ['private', 'i-lock', 'Make private'] : ['publish', 'i-globe', 'Publish to Explore']),
        s.mine && ['rename', 'i-edit', 'Rename'],
        ready && ['share', 'i-share', 'Share'],
        ready && ['download', 'i-download', 'Download'],
        s.mine && !isPending(s) && ['delete', 'i-trash', 'Delete', 'is-danger'],
    ].filter(Boolean);
    els.sheet.innerHTML = `<div class="sheet-head">${artHtml(s)}<span class="card-text"><span class="card-title">${esc(s.title)}</span><span class="card-sub">${esc(subtitle(s, { withAuthor: true }))}</span></span></div>
        ${items.map(([act, icon, label, cls]) => `<button class="sheet-item ${cls || ''}" role="menuitem" data-act="${act}"><svg><use href="#${icon}"/></svg>${label}</button>`).join('')}`;
    els.sheet.dataset.song = id;
    sheetFocus = document.activeElement;
    els.scrim.hidden = false;
    els.sheet.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => { els.scrim.classList.add('is-open'); els.sheet.classList.add('is-open'); }));
    els.sheet.querySelector('.sheet-item')?.focus({ preventScroll: true });
}

function closeSheet() {
    els.scrim.classList.remove('is-open');
    els.sheet.classList.remove('is-open');
    setTimeout(() => {
        if (!els.sheet.classList.contains('is-open')) { els.sheet.hidden = true; if (els.handleDialog.hidden) els.scrim.hidden = true; }
    }, 320);
    sheetFocus?.focus?.({ preventScroll: true });
}

els.sheet.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const s = state.songs.get(els.sheet.dataset.song);
    closeSheet();
    if (!s) return;
    if (!els.np.hidden && ['remix', 'reuse', 'rename'].includes(btn.dataset.act)) closeNowPlaying();
    ({
        play: () => (state.current?.id === s.id ? audio.paused && togglePlay() : playList([s.id], s.title)),
        like: () => like(s.id),
        remix: () => navigate(`/create?remix=${s.id}`),
        reuse: () => reusePrompt(s),
        publish: () => setPublic(s.id, true),
        private: () => setPublic(s.id, false),
        rename: () => {
            if (state.route === 'song' && location.pathname === `/song/${s.id}`) startRename(s);
            else { navigate(`/song/${s.id}`); setTimeout(() => startRename(state.songs.get(s.id)), 0); }
        },
        share: () => share(s),
        download: () => { location.href = `${s.audioUrl}?download=1`; },
        delete: () => remove(s.id),
    })[btn.dataset.act]?.();
});

// Handle picker dialog; resolves to the handle or null
let handleResolve = null;
function askHandle() {
    els.handleError.textContent = '';
    els.handleInput.value = state.me?.handle || '';
    els.scrim.hidden = false;
    els.handleDialog.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => { els.scrim.classList.add('is-open'); els.handleDialog.classList.add('is-open'); }));
    setTimeout(() => els.handleInput.focus(), 50);
    return new Promise((resolve) => { handleResolve = resolve; });
}

function closeHandle(value) {
    els.handleDialog.classList.remove('is-open');
    els.scrim.classList.remove('is-open');
    setTimeout(() => { els.handleDialog.hidden = true; if (els.sheet.hidden) els.scrim.hidden = true; }, 250);
    handleResolve?.(value);
    handleResolve = null;
}

els.handleDialog.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
        const { handle } = await api('/me', { method: 'POST', body: { handle: els.handleInput.value } });
        state.me.handle = handle;
        closeHandle(handle);
    } catch (err) {
        els.handleError.textContent = err.message;
    }
});
els.handleCancel.addEventListener('click', () => closeHandle(null));
els.scrim.addEventListener('click', () => { if (!els.handleDialog.hidden) closeHandle(null); else closeSheet(); });

// ---------- Polling for generations in progress ----------

let pollTimer = null;
const announced = new Set();

function schedulePoll(ms = 2500) {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(poll, ms);
}

async function poll() {
    const pending = state.mine.map((id) => state.songs.get(id)).filter((s) => s && isPending(s));
    if (!pending.length) return;
    try {
        const { songs } = await api(`/songs?ids=${pending.map((s) => s.id).join(',')}`);
        let changed = false;
        for (const s of songs) {
            const before = state.songs.get(s.id);
            if (!before || before.status !== s.status || before.title !== s.title) changed = true;
            state.songs.set(s.id, s);
            if (s.status === 'ready' && before?.status !== 'ready' && !announced.has(s.batchId)) {
                announced.add(s.batchId);
                toast(`“${s.title}” is ready`, { label: 'Play', run: () => playList(state.mine.filter((id) => state.songs.get(id)?.batchId === s.batchId && isReady(state.songs.get(id))), s.title) });
            }
            if (s.status === 'failed' && before?.status !== 'failed') {
                toast(s.error || 'A take didn’t work. Credits refunded.');
                refreshMe();
            }
        }
        if (changed) refreshAll();
    } catch { /* try again next tick */ }
    schedulePoll();
}

function refreshAll() {
    state.refresh?.();
    if (state.current) {
        state.current = state.songs.get(state.current.id) || state.current;
        renderNowPlaying();
    }
}

async function refreshMe() {
    try { state.me = await api('/me'); renderCredits(); } catch { /* offline */ }
}

// ---------- Player ----------

function markCurrent() {
    document.querySelectorAll('.card[data-song]').forEach((card) => {
        const on = card.dataset.song === state.current?.id;
        card.classList.toggle('is-current', on);
        if (on) card.setAttribute('aria-current', 'true'); else card.removeAttribute('aria-current');
    });
}

function renderNowPlaying() {
    const s = state.current;
    if (!s) return;
    document.body.classList.add('has-player');
    els.mini.hidden = false;
    els.miniArt.innerHTML = artHtml(s, { label: false });
    els.miniTitle.textContent = s.title;
    els.miniSub.textContent = subtitle(s, { withAuthor: !s.mine });
    els.npArt.innerHTML = artHtml(s);
    els.npTitle.textContent = s.title;
    els.npSub.textContent = [s.author && !s.mine ? `@${s.author}` : '', s.style].filter(Boolean).join(' · ');
    els.npContext.textContent = state.context;
    els.npBg.style.background = `radial-gradient(70% 60% at 30% 30%, hsl(${s.hue} 70% 60%), transparent), hsl(${(s.hue + 50) % 360} 60% 40%)`;
    els.npLike.classList.toggle('is-liked', s.liked);
    els.npLike.querySelector('use').setAttribute('href', s.liked ? '#i-heart' : '#i-heart-outline');
    els.npLike.setAttribute('aria-label', s.liked ? 'Unlike' : 'Like');
    const showLyrics = s.lyrics && !s.instrumental;
    els.npLyricsSection.hidden = !showLyrics;
    if (showLyrics) els.npLyrics.innerHTML = lyricsHtml(s.lyrics);
    if (!audio.paused) document.title = `${s.title} · hum`;
    markCurrent();
    renderUpNext();
    renderModes();
}

function renderUpNext() {
    const ids = upcoming();
    els.upNextSection.hidden = ids.length === 0;
    els.upNext.innerHTML = ids.map((id) => {
        const s = state.songs.get(id);
        return s ? `<li><button class="row" data-queue="${id}">${artHtml(s, { label: false })}
            <span class="card-text"><span class="card-title">${esc(s.title)}</span><span class="card-sub">${esc(subtitle(s, { withAuthor: !s.mine }))}</span></span></button></li>` : '';
    }).join('');
}

function upcoming() {
    if (state.index < 0) return [];
    const after = state.queue.slice(state.index + 1, state.index + 13);
    if (state.repeat === 'all' && after.length < 12) after.push(...state.queue.slice(0, Math.min(state.index, 12 - after.length)));
    return after;
}

function renderModes() {
    els.shuffle.classList.toggle('is-on', state.shuffle);
    els.shuffle.setAttribute('aria-pressed', String(state.shuffle));
    els.repeat.classList.toggle('is-on', state.repeat !== 'off');
    els.repeat.setAttribute('aria-label', `Repeat: ${state.repeat === 'one' ? 'this song' : state.repeat}`);
    els.repeat.querySelector('use').setAttribute('href', state.repeat === 'one' ? '#i-repeat-one' : '#i-repeat');
}

function renderPlayState() {
    const playing = !audio.paused;
    document.body.classList.toggle('is-playing', playing);
    document.querySelectorAll('.play-btn').forEach((btn) => {
        btn.querySelector('use').setAttribute('href', playing ? '#i-pause' : '#i-play');
        btn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    });
    const songPlay = $('songPlay');
    if (songPlay && state.current && location.pathname === `/song/${state.current.id}`) {
        songPlay.innerHTML = `<svg><use href="#${playing ? 'i-pause' : 'i-play'}"/></svg>${playing ? 'Pause' : 'Play'}`;
    }
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
}

function setBuffering(on) {
    document.querySelectorAll('.play-btn').forEach((btn) => btn.classList.toggle('is-buffering', on));
}

function renderProgress() {
    const d = Number.isFinite(audio.duration) ? audio.duration : state.current?.duration || 0;
    const t = state.seeking ? (els.seek.value / 1000) * d : audio.currentTime;
    const ratio = d > 0 ? t / d : 0;
    els.miniProgress.style.transform = `scaleX(${ratio})`;
    if (!state.seeking) els.seek.value = Math.round(ratio * 1000);
    els.seek.style.setProperty('--p', `${ratio * 100}%`);
    els.currentTime.textContent = formatTime(t);
    els.duration.textContent = formatTime(d);
}

/** Play a list of song ids, starting with the first one. */
function playList(ids, context = 'hum', { shuffle = false } = {}) {
    const ready = ids.filter((id) => isReady(state.songs.get(id) || {}));
    if (!ready.length) return toast('Nothing ready to play yet');
    state.context = context;
    if (shuffle) state.queue = shuffled(ready);                         // "Shuffle" button: random start
    else if (state.shuffle) state.queue = [ready[0], ...shuffled(ready.slice(1))];
    else state.queue = ready;
    state.index = 0;
    playAt(0);
}

function playAt(i) {
    state.index = i;
    state.current = state.songs.get(state.queue[i]);
    if (!state.current) return;
    state.pendingSeek = 0;
    loadAndPlay();
    renderNowPlaying();
    updateMediaSession();
    api(`/songs/${state.current.id}/play`, { method: 'POST' }).catch(() => {});
}

function loadAndPlay() {
    const s = state.current;
    if (state.loadedId !== s.id) {
        audio.src = s.audioUrl;
        state.loadedId = s.id;
        setBuffering(true);
    }
    audio.play().catch((err) => {
        if (err.name === 'NotAllowedError') { setBuffering(false); renderPlayState(); }
        else if (err.name !== 'AbortError') console.error('Playback failed:', err);
    });
}

function togglePlay() {
    if (!state.current) {
        const ids = state.mine.filter((id) => isReady(state.songs.get(id) || {}));
        if (ids.length) playList(ids, 'Your library');
    } else if (audio.paused) loadAndPlay();
    else audio.pause();
}

function next({ auto = false } = {}) {
    if (!state.queue.length) return;
    if (auto && state.repeat === 'one') { audio.currentTime = 0; audio.play(); return; }
    let i = state.index + 1;
    if (i >= state.queue.length) {
        if (auto && state.repeat === 'off') { audio.pause(); audio.currentTime = 0; return; }
        i = 0;
    }
    playAt(i);
}

function prev() {
    if (!state.queue.length) return;
    if (audio.currentTime > 3 || (state.index <= 0 && state.repeat !== 'all')) {
        audio.currentTime = 0;
        if (audio.paused) togglePlay();
        return;
    }
    playAt(state.index - 1 < 0 ? state.queue.length - 1 : state.index - 1);
}

function setShuffle(on) {
    state.shuffle = on;
    savePrefs({ shuffle: on });
    if (state.current) {
        const rest = state.queue.filter((id) => id !== state.current.id);
        state.queue = [state.current.id, ...(on ? shuffled(rest) : rest)];
        state.index = 0;
        renderUpNext();
    }
    renderModes();
    toast(on ? 'Shuffle on' : 'Shuffle off');
}

function cycleRepeat() {
    state.repeat = { off: 'all', all: 'one', one: 'off' }[state.repeat];
    savePrefs({ repeat: state.repeat });
    renderModes();
    renderUpNext();
    toast({ off: 'Repeat off', all: 'Repeating all', one: 'Repeating this song' }[state.repeat]);
}

function seekBy(sec) {
    if (Number.isFinite(audio.duration)) audio.currentTime = Math.min(Math.max(0, audio.currentTime + sec), audio.duration);
}

function updateMediaSession() {
    if (!('mediaSession' in navigator) || !state.current) return;
    const s = state.current;
    navigator.mediaSession.metadata = new MediaMetadata({
        title: s.title,
        artist: s.author ? `@${s.author}` : 'hum',
        album: tags(s.style)[0] || 'hum',
        artwork: [{ src: new URL('/icon.svg', location.href).href, sizes: '512x512', type: 'image/svg+xml' }],
    });
}

if ('mediaSession' in navigator) {
    const handlers = {
        play: () => togglePlay(), pause: () => audio.pause(), previoustrack: () => prev(), nexttrack: () => next(),
        seekbackward: () => seekBy(-10), seekforward: () => seekBy(10), seekto: (d) => { audio.currentTime = d.seekTime; },
    };
    for (const [a, fn] of Object.entries(handlers)) {
        try { navigator.mediaSession.setActionHandler(a, fn); } catch { /* unsupported */ }
    }
}

audio.addEventListener('loadedmetadata', () => {
    if (state.pendingSeek && state.pendingSeek < audio.duration - 1) audio.currentTime = state.pendingSeek;
    state.pendingSeek = 0;
    renderProgress();
});
audio.addEventListener('play', () => { renderPlayState(); if (state.current) document.title = `${state.current.title} · hum`; });
audio.addEventListener('pause', renderPlayState);
audio.addEventListener('waiting', () => setBuffering(true));
audio.addEventListener('playing', () => setBuffering(false));
audio.addEventListener('canplay', () => setBuffering(false));
audio.addEventListener('timeupdate', renderProgress);
audio.addEventListener('durationchange', renderProgress);
audio.addEventListener('ended', () => next({ auto: true }));
audio.addEventListener('error', () => {
    setBuffering(false);
    if (state.current) toast(`Couldn’t load “${state.current.title}”`);
});

// Now Playing sheet
let npFocus = null;
function openNowPlaying() {
    if (!state.current) return;
    npFocus = document.activeElement;
    els.np.hidden = false;
    document.body.classList.add('np-open');
    requestAnimationFrame(() => requestAnimationFrame(() => els.np.classList.add('is-open')));
    els.npClose.focus({ preventScroll: true });
}

function closeNowPlaying() {
    els.np.classList.remove('is-open');
    document.body.classList.remove('np-open');
    setTimeout(() => { if (!els.np.classList.contains('is-open')) els.np.hidden = true; }, 420);
    npFocus?.focus?.({ preventScroll: true });
}

els.miniOpen.addEventListener('click', openNowPlaying);
els.npClose.addEventListener('click', closeNowPlaying);
els.npMore.addEventListener('click', () => state.current && openSheet(state.current.id));
els.npLike.addEventListener('click', () => state.current && like(state.current.id));
els.npRemix.addEventListener('click', () => { if (state.current) { closeNowPlaying(); navigate(`/create?remix=${state.current.id}`); } });
els.npShare.addEventListener('click', () => state.current && share(state.current));
els.shuffle.addEventListener('click', () => setShuffle(!state.shuffle));
els.repeat.addEventListener('click', cycleRepeat);
els.seek.addEventListener('input', () => { state.seeking = true; renderProgress(); });
els.seek.addEventListener('change', () => {
    if (Number.isFinite(audio.duration)) audio.currentTime = (els.seek.value / 1000) * audio.duration;
    state.seeking = false;
});

function renderVolume() {
    const v = audio.muted ? 0 : audio.volume;
    els.volume.value = Math.round(v * 100);
    els.volume.style.setProperty('--p', `${v * 100}%`);
    els.mute.querySelector('use').setAttribute('href', v === 0 ? '#i-volume-off' : '#i-volume');
    els.mute.setAttribute('aria-label', v === 0 ? 'Unmute' : 'Mute');
}
els.volume.addEventListener('input', () => {
    audio.muted = false;
    audio.volume = els.volume.value / 100;
    savePrefs({ volume: audio.volume });
    renderVolume();
});
els.mute.addEventListener('click', () => {
    if (audio.volume === 0) audio.volume = 1;
    audio.muted = !audio.muted;
    renderVolume();
});
renderVolume();

// ---------- Global events ----------

document.addEventListener('click', (e) => {
    const more = e.target.closest('[data-more]');
    if (more) {
        e.preventDefault();
        openSheet(more.dataset.more);
        return;
    }
    const control = e.target.closest('[data-action]');
    if (control) {
        ({ toggle: togglePlay, next: () => next(), prev })[control.dataset.action]();
        return;
    }
    const queued = e.target.closest('[data-queue]');
    if (queued) {
        playAt(state.queue.indexOf(queued.dataset.queue));
        return;
    }
    // Tapping a ready song's artwork plays it; the title text opens its page.
    const card = e.target.closest('.card[data-song]');
    if (card && (e.target.closest('.art') || e.target.closest('.hover-play'))) {
        const s = state.songs.get(card.dataset.song);
        if (s && isReady(s) && !e.metaKey && !e.ctrlKey) {
            e.preventDefault();
            if (state.current?.id === s.id) { togglePlay(); return; }
            const list = [...card.closest('.library')?.querySelectorAll('.card[data-song]') || []].map((c) => c.dataset.song);
            const start = list.indexOf(s.id);
            const ordered = start >= 0 ? [...list.slice(start), ...list.slice(0, start)] : [s.id];
            const label = { create: 'Recent', library: 'Your library', explore: 'Explore', song: s.title }[state.route] || 'hum';
            playList(ordered, label);
            return;
        }
        if (s && isPending(s)) { e.preventDefault(); return; }
    }
    const link = e.target.closest('a[data-link]');
    if (link && !e.metaKey && !e.ctrlKey && !e.shiftKey && link.origin === location.origin) {
        e.preventDefault();
        if (!els.np.hidden) closeNowPlaying();
        navigate(link.pathname + link.search);
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (!els.handleDialog.hidden) return closeHandle(null);
        if (!els.sheet.hidden) return closeSheet();
        if (!els.np.hidden) return closeNowPlaying();
    }
    if (e.target.matches('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === ' ' && !e.target.matches('button, a')) { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowRight') e.shiftKey ? next() : seekBy(5);
    else if (e.key === 'ArrowLeft') e.shiftKey ? prev() : seekBy(-5);
});

window.addEventListener('popstate', route);

// ---------- Boot ----------

async function boot() {
    renderModes();
    try {
        const [me, { songs }] = await Promise.all([api('/me'), api('/songs')]);
        state.me = me;
        state.mine = remember(songs).map((s) => s.id);
        for (const s of songs) if (!isPending(s)) announced.add(s.batchId);
        renderCredits();
    } catch (err) {
        els.view.innerHTML = `<div class="error"><strong>Couldn’t reach hum</strong>${esc(err.message)}<br><button class="pill" onclick="location.reload()">Try again</button></div>`;
        return;
    }
    route();
    schedulePoll(500);
}

boot();
