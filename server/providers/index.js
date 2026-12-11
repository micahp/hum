// Picks the audio provider for a job.
//  - Sung lyrics      -> ElevenLabs (if keyed), since Stable Audio is instrumental-only
//  - Instrumentals    -> Stable Audio 3 (if keyed), else ElevenLabs
//  - Remixes          -> Stable Audio 3 audio-to-audio (if keyed)
//  - Nothing keyed    -> the built-in demo synth
import { config } from '../config.js';
import { demo } from './demo.js';
import { stability } from './stability.js';
import { elevenlabs } from './elevenlabs.js';

const all = { demo, stability, elevenlabs };

export function capabilities() {
    return {
        stability: Boolean(config.stabilityKey),
        // Whether lyrics will actually be sung (the demo synth hums a voice-like lead).
        vocals: chooseProvider({ wantsVocals: true, remix: false }).vocals,
        demo: !config.stabilityKey && !config.elevenlabsKey && !config.forceProvider,
    };
}

/**
 * localOnly: research-only lyrics never leave the machine, so only the built-in demo synth may render
 * them. It wins over AUDIO_PROVIDER and over any configured key.
 * @param {{ wantsVocals: boolean, remix: boolean, localOnly?: boolean }} job
 * @returns {{ provider: object, vocals: boolean }}
 */
export function chooseProvider({ wantsVocals, remix, localOnly = false }) {
    if (localOnly) return { provider: demo, vocals: wantsVocals };
    if (config.forceProvider && all[config.forceProvider]) {
        const p = all[config.forceProvider];
        return { provider: p, vocals: wantsVocals && p !== stability };
    }
    const hasS = Boolean(config.stabilityKey);
    const hasE = Boolean(config.elevenlabsKey);

    if (remix) {
        if (hasS) return { provider: stability, vocals: false };
        if (hasE) return { provider: elevenlabs, vocals: wantsVocals }; // no audio-to-audio: a fresh take
        return { provider: demo, vocals: wantsVocals };
    }
    if (wantsVocals) {
        if (hasE) return { provider: elevenlabs, vocals: true };
        if (hasS) return { provider: stability, vocals: false }; // instrumental bed; UI explains
        return { provider: demo, vocals: true };
    }
    if (hasS) return { provider: stability, vocals: false };
    if (hasE) return { provider: elevenlabs, vocals: false };
    return { provider: demo, vocals: false };
}
