// Stock phrases that make lyrics sound generic. Matched as whole phrases on
// normalized text. Not a ban list: a cliché used knowingly can work. The scorer
// only penalizes them a little each, and the reviser offers to replace them.
export const CLICHES = [
    'heart of gold', 'set me free', 'set you free', 'fire in my soul', 'fire in my heart', 'dance the night away',
    'break my heart', 'broke my heart', 'broken heart', 'never let you go', 'never let me go', 'end of the road',
    'tear me apart', 'tears me apart', 'tore me apart', 'falling apart', 'fall apart', 'meant to be', 'one more time',
    'all night long', 'feel alive', 'feel so alive', 'come alive', 'light up the sky', 'light up the night',
    'touch the sky', 'reach for the stars', 'reach the stars', 'chasing dreams', 'chase my dreams', 'follow your dreams',
    'against the world', 'stand tall', 'rise above', 'rise up', 'never give up', 'hold on tight', 'hold me tight',
    'take my hand', 'by my side', 'in your eyes', 'lost in your eyes', 'stars in your eyes', 'shining star',
    'like a diamond', 'like a river', 'like a bird', 'like a fire', 'burning bright', 'burn so bright',
    'brand new day', 'new beginning', 'start again', 'turn the page', 'time stands still', 'stand still',
    'world stops turning', 'walk away', 'walked away', 'the rain falls', 'tears fall', 'tears like rain',
    'cold as ice', 'heart of stone', 'heart on my sleeve', 'deep inside', 'deep down inside', 'one and only',
    'love of my life', 'until the end of time', 'end of time', 'forever and always', 'forever and ever',
    'all i need', 'all i want', 'you and me', 'me and you', 'we are young', 'young and free', 'wild and free',
    'live forever', 'living the dream', 'on top of the world', 'top of the world', 'the time of our lives',
    'nothing to lose', 'make it rain', 'grind never stops', 'started from the bottom', 'haters gonna hate',
    'money on my mind', 'real recognize real', 'demons in my head', 'fight my demons', 'scars tell a story',
    'whiskey and pain', 'dirt road', 'pickup truck', 'small town', 'cold beer', 'tailgate',
    'shake it off', 'lose control', 'out of control', 'in the moment', 'moment in time', 'say goodbye',
    'heaven sent', 'angel in disguise', 'my everything', 'paint the town', 'run away', 'fade away',
    'echoes in my mind', 'shadows of the past', 'whispers in the dark', 'dancing in the dark', 'neon lights',
    'city lights', 'electric', 'kaleidoscope', 'symphony',
];

const NORM = (s) => ` ${s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
const PHRASES = CLICHES.map((c) => ({ phrase: c, key: NORM(c) }));

export function findCliches(line) {
    const t = NORM(line);
    return PHRASES.filter((p) => t.includes(p.key)).map((p) => p.phrase);
}
