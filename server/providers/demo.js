// Demo provider: a tiny deterministic synth so hum runs end to end with no API keys.
// It reads tempo, mode and energy hints from the prompt and renders chords, bass,
// drums and a lead line into a 16-bit mono WAV. It is a placeholder, not a model.

const RATE = 22050;

function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const PROGRESSIONS = [
    [0, 4, 5, 3], // I V vi IV
    [0, 5, 3, 4], // I vi IV V
    [5, 3, 0, 4], // vi IV I V
    [0, 3, 4, 3], // I IV V IV
    [0, 6, 5, 4], // i VII VI v (in minor)
];

function readHints(text) {
    const t = text.toLowerCase();
    const bpmMatch = t.match(/(\d{2,3})\s*bpm/);
    let bpm = bpmMatch ? Number(bpmMatch[1]) : null;
    if (!bpm) {
        if (/drum and bass|dnb|jungle|punk|hardcore/.test(t)) bpm = 170;
        else if (/house|techno|disco|dance|edm|trance/.test(t)) bpm = 124;
        else if (/trap|drill/.test(t)) bpm = 140;
        else if (/lo-?fi|chill|hip hop|boom bap|r&b|soul/.test(t)) bpm = 84;
        else if (/ambient|cinematic|ballad|slow|sleep/.test(t)) bpm = 68;
        else if (/rock|pop|funk|indie/.test(t)) bpm = 112;
    }
    const minor = /sad|dark|minor|melanchol|lonely|night|rain|moody|haunt|blue|cry|miss/.test(t);
    const fourOnFloor = /house|techno|disco|dance|edm|trance/.test(t);
    const sparse = /ambient|cinematic|sleep|meditat|drone/.test(t);
    const halftime = /trap|drill|lo-?fi|hip hop/.test(t);
    return { bpm, minor, fourOnFloor, sparse, halftime };
}

/**
 * @param {{ prompt: string, duration: number, seed: number, vocals?: boolean }} opts
 * @returns {{ audio: Buffer, contentType: string, ext: string, duration: number }}
 */
export function renderDemo({ prompt, duration, seed, vocals = false }) {
    const rnd = mulberry32(seed || 1);
    const hints = readHints(prompt);
    const bpm = Math.max(60, Math.min(180, hints.bpm || Math.round(80 + rnd() * 50)));
    const scale = hints.minor ? MINOR : MAJOR;
    const root = 45 + Math.floor(rnd() * 10); // A2..F#3
    const prog = PROGRESSIONS[Math.floor(rnd() * PROGRESSIONS.length)];

    const beat = 60 / bpm;
    const bar = beat * 4;
    const total = Math.max(4, duration);
    const n = Math.floor(total * RATE);
    const out = new Float32Array(n);

    const deg = (d, oct = 0) => root + scale[((d % 7) + 7) % 7] + 12 * (Math.floor(d / 7) + oct);

    // Pre-render a short noise buffer for drums.
    const noise = new Float32Array(RATE);
    for (let i = 0; i < noise.length; i++) noise[i] = rnd() * 2 - 1;

    // Lead melody: one phrase per 2 bars, repeated with variation.
    const phrase = [];
    for (let i = 0; i < 8; i++) phrase.push(Math.floor(rnd() * 5) + (rnd() < 0.2 ? 5 : 0));

    let lp = 0; // pad lowpass state
    for (let i = 0; i < n; i++) {
        const t = i / RATE;
        const barIdx = Math.floor(t / bar);
        const inBar = t - barIdx * bar;
        const chordDeg = prog[barIdx % prog.length];
        const section = Math.floor(barIdx / 8) % 4; // 0 intro-ish, 1 verse, 2 chorus, 3 verse
        const fadeIn = Math.min(1, t / 2);
        const fadeOut = Math.min(1, (total - t) / 3);
        const env = fadeIn * fadeOut;

        // Pad: three detuned saws through a one-pole lowpass.
        let pad = 0;
        for (const k of [0, 2, 4]) {
            const f = midiHz(deg(chordDeg + k, 1));
            pad += ((t * f) % 1) * 2 - 1;
            pad += ((t * f * 1.003) % 1) * 2 - 1;
        }
        pad /= 6;
        lp += 0.06 * (pad - lp);
        let s = lp * 0.22;

        if (!hints.sparse || section >= 2) {
            // Bass: root on each beat, plucked.
            const bt = inBar % beat;
            const bf = midiHz(deg(chordDeg, -1));
            s += Math.sin(2 * Math.PI * bf * t) * Math.exp(-bt * 4) * 0.35;

            // Drums.
            const step = beat / 2;
            const stepIdx = Math.floor(inBar / step);
            const st = inBar - stepIdx * step;
            const kickOn = hints.fourOnFloor ? stepIdx % 2 === 0 : (stepIdx === 0 || stepIdx === 5);
            if (kickOn && section > 0) {
                const kf = 50 + 90 * Math.exp(-st * 30);
                s += Math.sin(2 * Math.PI * kf * st) * Math.exp(-st * 9) * 0.6;
            }
            const snareOn = hints.halftime ? stepIdx === 4 : (stepIdx === 2 || stepIdx === 6);
            if (snareOn && section > 0) {
                s += noise[Math.floor(st * RATE) % noise.length] * Math.exp(-st * 18) * 0.25;
            }
            if (section > 0) {
                s += noise[(Math.floor(st * RATE) * 7) % noise.length] * Math.exp(-st * 80) * 0.08;
            }
        }

        // Lead: plays in the "chorus" and on later verses. With vocals it gets vibrato and a softer, voice-like tone.
        if (section >= 2 || (vocals && section >= 1)) {
            const noteLen = beat;
            const idx = Math.floor((t % (bar * 2)) / noteLen);
            const nt = t % noteLen;
            const d = chordDeg + phrase[idx % phrase.length];
            const vib = vocals ? 1 + 0.006 * Math.sin(2 * Math.PI * 5.5 * t) : 1;
            const f = midiHz(deg(d, 2)) * vib;
            const ph = 2 * Math.PI * f * t;
            const tone = vocals
                ? Math.sin(ph) * 0.7 + Math.sin(2 * ph) * 0.2 + Math.sin(3 * ph) * 0.1
                : (((t * f) % 1) < 0.5 ? 1 : -1) * 0.5;
            const nEnv = Math.min(1, nt * 40) * Math.exp(-nt * (vocals ? 1.2 : 3));
            s += tone * nEnv * 0.12;
        }

        out[i] = Math.tanh(s * 1.4) * env * 0.8;
    }

    return { audio: encodeWav(out), contentType: 'audio/wav', ext: 'wav', duration: total };
}

function encodeWav(samples) {
    const buf = Buffer.alloc(44 + samples.length * 2);
    buf.write('RIFF', 0);
    buf.writeUInt32LE(36 + samples.length * 2, 4);
    buf.write('WAVE', 8);
    buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(1, 20);       // PCM
    buf.writeUInt16LE(1, 22);       // mono
    buf.writeUInt32LE(RATE, 24);
    buf.writeUInt32LE(RATE * 2, 28);
    buf.writeUInt16LE(2, 32);
    buf.writeUInt16LE(16, 34);
    buf.write('data', 36);
    buf.writeUInt32LE(samples.length * 2, 40);
    for (let i = 0; i < samples.length; i++) {
        buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
    }
    return buf;
}

export const demo = {
    name: 'demo',
    async generate({ prompt, duration, seed, vocals }) {
        return renderDemo({ prompt, duration, seed, vocals });
    },
    async remix({ prompt, duration, seed, vocals }) {
        return renderDemo({ prompt, duration, seed, vocals });
    },
};
