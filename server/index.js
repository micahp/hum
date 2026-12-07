import { createApp } from './app.js';
import { config } from './config.js';
import { failInterrupted } from './db.js';
import { capabilities } from './providers/index.js';
import { writerEnabled } from './writer.js';

const refunded = failInterrupted();
if (refunded) console.log(`[hum] refunded ${refunded} take(s) interrupted by the last shutdown`);

const caps = capabilities();
createApp().listen(config.port, () => {
    console.log(`[hum] http://localhost:${config.port}`);
    console.log(`[hum] audio: ${caps.demo ? 'demo synth (set STABILITY_API_KEY / ELEVENLABS_API_KEY for real models)' : [caps.stability && 'Stable Audio 3', config.elevenlabsKey && 'ElevenLabs vocals'].filter(Boolean).join(' + ')}`);
    console.log(`[hum] writer: ${writerEnabled() ? `computational (${config.lyricsSystem})` : 'templates (set LYRICS_WRITER=on for computational composer)'}`);
});
