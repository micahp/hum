// An offline stand-in for the Claude client, for tests and `--mock` dry runs of
// the benchmark. It recognizes which structured output is requested from the
// schema's fields and returns plausible (deliberately imperfect) content, so
// the whole pipeline — planning, reranking, critique, revision — can run
// without credentials. Its lyrics are not meant to be good.

const POOLS = [
    ['I keep the porch light burning low', 'and every car is you, I know', 'the kettle sings the way you used to go', 'I let the morning take it slow'],
    ['your jacket hanging on the chair', 'the radio still playing there', 'a little dust upon the stair', 'I swear I smell you in the air'],
    ['the river does not hold a name', 'and every winter looks the same', 'I wrote you letters in the flame', 'we were the weather and the blame'],
    ['tonight the city hums in blue', 'the subway carries me to you', 'a paper cup, a borrowed view', 'the neon says it isn\'t true'],
    ['you set me free and broke my heart', 'we used to dance the night apart', 'I chase my dreams right from the start', 'the summer air is falling far'],
];

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];

function lyrics(user) {
    const title = (user.match(/Title: "?([^"\n]+)"?/) || [])[1]?.replace(/ \(keep it\)\.?$/, '') || pick(['Porch Light', 'Blue Hour', 'Weather', 'Paper Cup']);
    const verse = () => {
        const a = pick(POOLS);
        const b = pick(POOLS);
        return [a[0], b[0], a[1], b[1]].map((l) => l[0].toUpperCase() + l.slice(1));
    };
    const chorus = [`${title}, ${title.toLowerCase()}`, 'I keep the porch light burning low', `${title}, don't you go`, 'and every car is you, I know'];
    const text = [
        '[Verse 1]', ...verse(), '',
        '[Chorus]', ...chorus, '',
        '[Verse 2]', ...verse(), '',
        '[Chorus]', ...chorus,
    ].join('\n');
    return { title, lyrics: text };
}

function critique(user) {
    const nums = [...user.matchAll(/^\((\d+)\)/gm)].map((m) => Number(m[1]));
    const s = () => 4 + Math.floor(rand() * 4);
    return {
        theme: 'waiting for someone to come home', perspective: 'first person, to an absent lover', mood: 'wistful',
        emotional_arc: 'Hope fades into acceptance.',
        scores: { imagery: s(), coherence: s(), originality: s(), singability: s(), hook: s(), emotional_impact: s(), genre_fit: s(), clarity: s() },
        devices: nums.length ? [{ line: nums[0], device: 'imagery', text: 'porch light' }] : [],
        cliches: [],
        weakest_lines: nums.slice(-2).map((n) => ({ line: n, issue: 'generic image', suggestion: 'make it specific' })),
        strengths: ['a clear central image'],
    };
}

function plan(user) {
    const title = (user.match(/Title: "([^"]+)"/) || [])[1] || 'Porch Light';
    return {
        title, theme: 'Waiting for someone who may not come back.', perspective: 'first person, to an absent partner',
        central_image: 'a porch light left on', hook_line: `${title}, don't you go`,
        story: 'Verse 1 sets the scene; the chorus pleads; verse 2 shows time passing.',
        sections: [
            { name: 'Verse 1', lines: 4, rhyme_scheme: 'ABAB', syllables: 8, purpose: 'set the scene' },
            { name: 'Chorus', lines: 4, rhyme_scheme: 'ABAB', syllables: 7, purpose: 'the plea' },
            { name: 'Verse 2', lines: 4, rhyme_scheme: 'ABAB', syllables: 8, purpose: 'time passes' },
        ],
        avoid: ['broken heart'],
    };
}

function revision(user) {
    const out = [];
    for (const m of user.matchAll(/^\((\d+)\) "([^"]+)"(?:[^\n]*)\n((?:\s+- .*\n?)*)/gm)) {
        const [, n, text, notes] = m;
        const rhymes = (notes.match(/rhymes: ([^\n]+)/) || [])[1]?.split(', ') || [];
        const words = text.split(' ');
        if (rhymes.length) words[words.length - 1] = rhymes[0];
        out.push({ line: Number(n), text: words.join(' ').replace(/set me free|broke my heart|chase my dreams/g, 'kept the keys') });
    }
    return { lines: out };
}

function respond(params) {
    const props = Object.keys(params.output_config?.format?.schema?.properties || {});
    const user = params.messages.at(-1).content;
    if (props.includes('hook_line')) return plan(user);
    if (props.includes('scores')) return critique(user);
    if (props.includes('lines') && props.length === 1) return revision(user);
    if (props.includes('lyrics')) return lyrics(user);
    throw new Error(`mock: unrecognized schema (${props.join(', ')})`);
}

/** A client with `beta.messages.parse`, compatible with `createLLM({ client })`. */
export function mockClient({ seed: s = 7, latencyMs = 0 } = {}) {
    seed = s;
    return {
        beta: {
            messages: {
                async parse(params) {
                    if (latencyMs) await new Promise((r) => setTimeout(r, latencyMs));
                    const parsed = respond(params);
                    const outTokens = Math.round(JSON.stringify(parsed).length / 4);
                    return {
                        model: params.model, stop_reason: 'end_turn', parsed_output: parsed,
                        content: [{ type: 'text', text: JSON.stringify(parsed) }],
                        usage: { input_tokens: Math.round(JSON.stringify(params).length / 4), output_tokens: outTokens },
                    };
                },
            },
        },
    };
}
