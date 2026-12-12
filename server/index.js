import { createApp } from './app.js';
import { config } from './config.js';
import { failInterrupted } from './db.js';
import { capabilities } from './providers/index.js';
import { writerEnabled } from './writer.js';
import { listenHost, researchMode } from './access.js';

const refunded = failInterrupted();
if (refunded) console.log(`[hum] refunded ${refunded} take(s) interrupted by the last shutdown`);

const caps = capabilities();
let host;
try { host = listenHost(); } catch (e) { console.error(`[hum] ${e.message}`); process.exit(1); }
const research = researchMode();
createApp().listen(config.port, host, () => {
    console.log(`[hum] http://${host || 'localhost'}:${config.port}${host ? '' : ' (all interfaces)'}`);
    if (research.any) console.log(`[hum] LOCAL RESEARCH SERVER: research-only corpus (${[research.spitfire && 'spitfire', research.writer && 'writer'].filter(Boolean).join(', ')}); loopback only, forwarded requests refused`);
    console.log(`[hum] audio: ${caps.demo ? 'demo synth (set STABILITY_API_KEY / ELEVENLABS_API_KEY for real models)' : [caps.stability && 'Stable Audio 3', config.elevenlabsKey && 'ElevenLabs vocals'].filter(Boolean).join(' + ')}`);
    console.log(`[hum] writer: ${writerEnabled() ? `computational (${config.lyricsSystem})` : 'templates (set LYRICS_WRITER=on for computational composer)'}`);
});
