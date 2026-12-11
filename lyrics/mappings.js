// Conceptual mapping inventory for comparisons: tenor (target) domains, vehicle (source) domains,
// vehicle traits, conventional TARGET IS SOURCE mappings with their grounds, and a small gazetteer of
// cultural referents with the trait a listener would borrow.
//
// HAND-MADE, written 2026-12-11 BEFORE the comparison evaluation set (bench/figurative) was seen.
// Sources of the ideas, not of the data: Lakoff & Johnson (1980) conventional metaphors, the LCC
// source-concept inventory (Mohler et al. 2016), and general knowledge. It is a claim by its author:
// small, English, US-centred, and biased toward the briefs in bench/prompts*.json.
// Labels match bench/figurative/domains.json.

const ws = (s) => s.trim().split(/\s+/);
const invert = (obj) => {
    const m = new Map();
    for (const [dom, words] of Object.entries(obj)) for (const w of ws(words)) if (!m.has(w)) m.set(w, dom);
    return m;
};

/** Tenor lemma -> target domain. */
export const TARGET_OF = invert({
    LIFE: 'life living existence',
    LOVE: 'love lover romance passion heart crush',
    RELATIONSHIP: 'relationship marriage breakup us bond',
    TIME: 'time years year days day hours minutes clock moment season seasons future past age',
    IDENTITY: 'identity self name accent pride soul spirit roots who',
    HOME: 'home house neighborhood hood block street porch kitchen hometown',
    CITY: 'city town houston alief dallas austin atlanta chicago york la memphis texas ward',
    MEMORY: 'memory memories past nostalgia remembrance photo photograph',
    YOUTH: 'youth childhood boyhood girlhood kid kids teenage teens',
    FAMILY: 'family mama mother momma mom daddy father dad brother sister grandmother grandma grandfather granddad son daughter cousin uncle aunt',
    FRIENDSHIP: 'friendship friend friends homie homies partner crew squad',
    GRIEF: 'grief sorrow mourning loss sadness sad blues tears',
    ANGER: 'anger rage fury temper',
    FEAR: 'fear dread anxiety panic worry',
    HOPE: 'hope dream dreams wish ambition',
    FAITH: 'faith god lord prayer belief grace jesus',
    WEALTH: 'money cash wealth bread paper riches fortune gold',
    POVERTY: 'poverty broke debt rent bills hunger',
    WORK: 'work job shift labor hustle grind',
    FAME: 'fame success spotlight glory name',
    SKILL: 'flow bars rhymes skill talent game craft verse',
    WORDS: 'words word voice tongue speech lies truth promise promises',
    MIND: 'mind thoughts thought brain head ideas memory',
    BODY: 'body bones hands eyes skin blood back',
    DEATH: 'death grave funeral end',
    FREEDOM: 'freedom liberty escape',
    HARDSHIP: 'struggle pain trouble hardship storm problems pressure stress',
    EMOTION: 'feeling feelings mood heartbreak loneliness joy happiness anger',
    MUSIC: 'music song songs beat bass melody rhythm record',
});

/** Vehicle lemma -> source domain. */
export const SOURCE_OF = invert({
    JOURNEY: 'road journey path trip highway mile miles map compass destination crossroads detour',
    VEHICLE: 'car train truck bus engine wheels plane boat ship cadillac slab',
    WAR: 'war battle battlefield army soldier fight siege',
    WEAPON: 'gun bullet bullets sword knife blade weapon arrow bomb cannon trigger',
    FIRE: 'fire flame flames spark blaze ash ashes smoke wildfire match candle ember embers',
    WATER: 'river ocean sea wave waves tide flood rain water stream lake current',
    WEATHER: 'storm hurricane thunder lightning tornado weather cloud clouds wind snow fog drought',
    PLANT: 'root roots tree seed seeds flower flowers rose garden vine bloom branch leaves oak weed',
    BUILDING: 'house wall walls foundation brick bricks bridge tower church door window roof home',
    CONTAINER: 'box jar bottle cup vault suitcase bag pocket glass bucket',
    MACHINE: 'machine motor clock gears jukebox radio robot computer',
    ANIMAL: 'lion wolf dog snake bird eagle shark bull horse fox bee hawk',
    FOOD: 'honey sugar wine bread salt meal candy fruit',
    BUSINESS: 'bank deal price receipt market loan investment',
    GAME: 'game chess cards dice lottery puzzle',
    SPORT: 'race marathon fight boxing ring court field',
    LIGHT: 'light sun sunlight lamp lantern beacon spotlight lighthouse',
    DARKNESS: 'dark darkness shadow shadows night midnight',
    CONFINEMENT: 'prison cage chain chains jail trap cell',
    BURDEN: 'anchor weight load burden stone boulder',
    DISEASE: 'disease fever poison virus wound scar',
    MEDICINE: 'medicine cure pill remedy',
    MUSIC: 'song melody drum drums guitar piano choir symphony hymn',
    ROYALTY: 'king queen crown throne prince kingdom',
    RELIGION: 'church prayer altar sermon angel heaven hell gospel',
    STONE: 'rock rocks stone diamond concrete marble mountain',
    METAL: 'steel iron gold silver chrome',
    CELESTIAL: 'star stars moon sky planet comet galaxy',
    CLOTHING: 'coat jacket shirt shoes blanket',
    TOOL: 'hammer key compass needle rope',
    TEXT: 'book page pages letter story chapter map',
    HEIGHT: 'mountain ladder summit ceiling',
    BODY_PART: 'heart hand hands bones spine skin',
    PLACE: 'city town desert island hometown',
});

/** Salient traits of a vehicle (the grounds a comparison can borrow). Hand property norms. */
export const VEHICLE_TRAITS = {
    anchor: ['heavy', 'steady', 'holds'], root: ['deep', 'holds', 'grows'], roots: ['deep', 'hold', 'grow'],
    tree: ['tall', 'rooted', 'grows'], oak: ['strong', 'old', 'rooted'], seed: ['small', 'grows'], rose: ['beautiful', 'thorny'],
    river: ['flows', 'long', 'carries'], ocean: ['deep', 'wide'], wave: ['crashes', 'rises'], tide: ['rises', 'returns'], flood: ['overwhelms', 'rises'], rain: ['falls', 'cold'],
    storm: ['loud', 'violent', 'passes'], hurricane: ['destructive', 'powerful'], thunder: ['loud', 'rumbles'], lightning: ['fast', 'bright'],
    fire: ['burns', 'hot', 'spreads'], flame: ['burns', 'bright'], spark: ['small', 'ignites'], smoke: ['rises', 'fades'],
    stone: ['hard', 'cold', 'heavy'], rock: ['solid', 'steady', 'hard'], diamond: ['hard', 'shines', 'rare'], mountain: ['tall', 'immovable'],
    steel: ['strong', 'cold', 'hard'], gold: ['valuable', 'shines'], chain: ['binds', 'heavy'], chains: ['bind', 'heavy'], cage: ['traps', 'closed'],
    prison: ['traps', 'confines'], road: ['long', 'leads'], highway: ['long', 'fast'], map: ['guides', 'shows'], compass: ['guides', 'points'],
    lighthouse: ['guides', 'shines'], lantern: ['glows', 'guides'], sun: ['bright', 'warm'], star: ['shines', 'distant'], moon: ['pale', 'distant'],
    shadow: ['follows', 'dark'], night: ['dark', 'long'], book: ['tells', 'holds'], song: ['sings', 'repeats'], jukebox: ['plays', 'repeats'],
    clock: ['ticks', 'counts'], engine: ['runs', 'roars'], train: ['runs', 'carries'], car: ['moves', 'carries'], lion: ['fierce', 'proud'],
    wolf: ['hungry', 'wild'], snake: ['sly', 'bites'], eagle: ['soars', 'sharp'], honey: ['sweet', 'sticky'], wine: ['sweet', 'ages'],
    blanket: ['warm', 'covers'], key: ['opens', 'unlocks'], wall: ['blocks', 'stands'], bridge: ['connects', 'spans'], foundation: ['holds', 'beneath'],
    knife: ['sharp', 'cuts'], blade: ['sharp', 'cuts'], bullet: ['fast', 'kills'], weapon: ['harms', 'dangerous'], crown: ['rules', 'shines'],
    king: ['rules', 'proud'], queen: ['rules', 'regal'], wound: ['hurts', 'bleeds'], scar: ['remains', 'marks'], medicine: ['heals', 'bitter'],
};

/**
 * Conventional mappings: tenor domain -> source domains it is commonly understood through, with
 * grounds (what carries over) and preferred vehicles. Order = preference.
 */
export const CONVENTIONAL_MAPPINGS = {
    LIFE: [{ source: 'JOURNEY', grounds: ['leads', 'long'], vehicles: ['road', 'highway'] }, { source: 'GAME', grounds: ['played'], vehicles: ['game'] }],
    LOVE: [{ source: 'FIRE', grounds: ['burns'], vehicles: ['fire', 'flame'] }, { source: 'JOURNEY', grounds: ['long'], vehicles: ['road'] }, { source: 'DISEASE', grounds: ['hurts'], vehicles: ['fever'] }],
    RELATIONSHIP: [{ source: 'BUILDING', grounds: ['stands'], vehicles: ['bridge', 'house'] }, { source: 'JOURNEY', grounds: ['long'], vehicles: ['road'] }],
    TIME: [{ source: 'WATER', grounds: ['flows', 'carries'], vehicles: ['river', 'tide'] }, { source: 'MACHINE', grounds: ['ticks'], vehicles: ['clock'] }],
    IDENTITY: [{ source: 'PLANT', grounds: ['deep', 'holds'], vehicles: ['roots', 'tree'] }, { source: 'BURDEN', grounds: ['heavy', 'steady'], vehicles: ['anchor'] }, { source: 'TEXT', grounds: ['tells'], vehicles: ['book'] }],
    HOME: [{ source: 'PLANT', grounds: ['holds', 'deep'], vehicles: ['roots'] }, { source: 'BUILDING', grounds: ['holds', 'stands'], vehicles: ['foundation'] }, { source: 'CLOTHING', grounds: ['warm'], vehicles: ['blanket'] }],
    CITY: [{ source: 'PERSON', grounds: ['raised', 'knows'], vehicles: ['mother', 'teacher'] }, { source: 'PLANT', grounds: ['holds'], vehicles: ['roots'] }, { source: 'MACHINE', grounds: ['runs', 'roars'], vehicles: ['engine'] }],
    MEMORY: [{ source: 'TEXT', grounds: ['holds', 'tells'], vehicles: ['book', 'page'] }, { source: 'CONTAINER', grounds: ['holds'], vehicles: ['jar', 'box'] }, { source: 'MUSIC', grounds: ['repeats', 'plays'], vehicles: ['jukebox', 'song'] }],
    YOUTH: [{ source: 'PLANT', grounds: ['grows', 'small'], vehicles: ['seed'] }, { source: 'LIGHT', grounds: ['bright'], vehicles: ['sun'] }],
    FAMILY: [{ source: 'PLANT', grounds: ['rooted', 'grows'], vehicles: ['tree', 'roots'] }, { source: 'BUILDING', grounds: ['holds'], vehicles: ['foundation'] }],
    FRIENDSHIP: [{ source: 'BUILDING', grounds: ['connects'], vehicles: ['bridge'] }, { source: 'WEAPON', grounds: ['protects'], vehicles: ['shield'] }],
    GRIEF: [{ source: 'WATER', grounds: ['overwhelms', 'rises'], vehicles: ['flood', 'tide'] }, { source: 'BURDEN', grounds: ['heavy'], vehicles: ['anchor', 'stone'] }, { source: 'WEATHER', grounds: ['falls', 'cold'], vehicles: ['rain'] }],
    ANGER: [{ source: 'FIRE', grounds: ['burns', 'spreads'], vehicles: ['fire', 'flame'] }, { source: 'WEATHER', grounds: ['violent'], vehicles: ['storm'] }],
    FEAR: [{ source: 'DARKNESS', grounds: ['follows', 'dark'], vehicles: ['shadow'] }, { source: 'CONFINEMENT', grounds: ['traps'], vehicles: ['cage'] }],
    HOPE: [{ source: 'LIGHT', grounds: ['guides', 'shines'], vehicles: ['lighthouse', 'lantern'] }, { source: 'PLANT', grounds: ['grows'], vehicles: ['seed'] }],
    FAITH: [{ source: 'STONE', grounds: ['solid', 'steady'], vehicles: ['rock'] }, { source: 'LIGHT', grounds: ['guides'], vehicles: ['lantern'] }],
    WEALTH: [{ source: 'WATER', grounds: ['flows'], vehicles: ['river'] }, { source: 'ROYALTY', grounds: ['rules'], vehicles: ['crown'] }],
    POVERTY: [{ source: 'CONFINEMENT', grounds: ['traps', 'binds'], vehicles: ['cage', 'chain'] }, { source: 'BURDEN', grounds: ['heavy'], vehicles: ['weight'] }],
    WORK: [{ source: 'MACHINE', grounds: ['runs'], vehicles: ['engine'] }, { source: 'WAR', grounds: ['fights'], vehicles: ['battle'] }],
    FAME: [{ source: 'LIGHT', grounds: ['shines', 'bright'], vehicles: ['star', 'spotlight'] }, { source: 'FIRE', grounds: ['burns'], vehicles: ['flame'] }],
    SKILL: [{ source: 'WEAPON', grounds: ['sharp', 'cuts'], vehicles: ['blade', 'knife'] }, { source: 'METAL', grounds: ['strong'], vehicles: ['steel'] }],
    WORDS: [{ source: 'WEAPON', grounds: ['cut', 'sharp'], vehicles: ['knife', 'blade'] }, { source: 'MEDICINE', grounds: ['heals'], vehicles: ['medicine'] }],
    MIND: [{ source: 'CONTAINER', grounds: ['holds'], vehicles: ['vault', 'jar'] }, { source: 'MACHINE', grounds: ['runs'], vehicles: ['engine'] }],
    BODY: [{ source: 'MACHINE', grounds: ['runs'], vehicles: ['engine'] }, { source: 'BUILDING', grounds: ['stands'], vehicles: ['house'] }],
    DEATH: [{ source: 'DARKNESS', grounds: ['dark', 'long'], vehicles: ['night'] }, { source: 'JOURNEY', grounds: ['leads'], vehicles: ['road'] }],
    FREEDOM: [{ source: 'ANIMAL', grounds: ['soars'], vehicles: ['eagle'] }, { source: 'TOOL', grounds: ['unlocks', 'opens'], vehicles: ['key'] }],
    HARDSHIP: [{ source: 'WEATHER', grounds: ['passes', 'violent'], vehicles: ['storm'] }, { source: 'BURDEN', grounds: ['heavy'], vehicles: ['weight', 'anchor'] }, { source: 'FIRE', grounds: ['burns'], vehicles: ['fire'] }],
    EMOTION: [{ source: 'WEATHER', grounds: ['passes'], vehicles: ['storm', 'rain'] }, { source: 'WATER', grounds: ['rises'], vehicles: ['tide', 'wave'] }],
    MUSIC: [{ source: 'WATER', grounds: ['flows'], vehicles: ['river'] }, { source: 'MEDICINE', grounds: ['heals'], vehicles: ['medicine'] }],
    PERSON: [{ source: 'WEATHER', grounds: ['powerful'], vehicles: ['hurricane'] }, { source: 'STONE', grounds: ['solid', 'steady'], vehicles: ['rock'] }, { source: 'ANIMAL', grounds: ['fierce'], vehicles: ['lion'] }],
};

/** Named referents with the trait a listener would borrow. Lowercased keys; first names allowed. */
export const CULTURAL_REFERENTS = {
    'hakeem olajuwon': { trait: 'footwork', domain: 'SPORT' }, hakeem: { trait: 'footwork', domain: 'SPORT' },
    'dj screw': { trait: 'slowed down', domain: 'MUSIC' }, screw: { trait: 'slowed down', domain: 'MUSIC' },
    beyonce: { trait: 'star power', domain: 'MUSIC' }, 'beyoncé': { trait: 'star power', domain: 'MUSIC' },
    astrodome: { trait: 'huge', domain: 'BUILDING' }, 'third ward': { trait: 'rooted', domain: 'PLACE' }, 'fifth ward': { trait: 'tough', domain: 'PLACE' },
    'pimp c': { trait: 'country rap', domain: 'MUSIC' }, 'ugk': { trait: 'country rap', domain: 'MUSIC' },
    'michael jordan': { trait: 'clutch', domain: 'SPORT' }, jordan: { trait: 'clutch', domain: 'SPORT' }, 'muhammad ali': { trait: 'floats and stings', domain: 'SPORT' }, ali: { trait: 'floats and stings', domain: 'SPORT' },
    'simone biles': { trait: 'flips', domain: 'SPORT' }, 'nolan ryan': { trait: 'fastball', domain: 'SPORT' }, 'james harden': { trait: 'step-back', domain: 'SPORT' },
    rockets: { trait: 'clutch city', domain: 'SPORT' }, astros: { trait: 'champions', domain: 'SPORT' }, oilers: { trait: 'heartbreak', domain: 'SPORT' },
    tupac: { trait: 'outspoken', domain: 'MUSIC' }, biggie: { trait: 'storytelling', domain: 'MUSIC' }, 'jay-z': { trait: 'hustler', domain: 'MUSIC' }, prince: { trait: 'purple', domain: 'MUSIC' },
    'mlk': { trait: 'dream', domain: 'CULTURAL_FIGURE' }, 'martin luther king': { trait: 'dream', domain: 'CULTURAL_FIGURE' }, 'rosa parks': { trait: 'stayed seated', domain: 'CULTURAL_FIGURE' },
    nasa: { trait: 'launch', domain: 'MACHINE' }, apollo: { trait: 'launch', domain: 'MACHINE' }, titanic: { trait: 'sinks', domain: 'VEHICLE' },
    einstein: { trait: 'genius', domain: 'CULTURAL_FIGURE' }, picasso: { trait: 'art', domain: 'CULTURAL_FIGURE' }, houdini: { trait: 'escape', domain: 'CULTURAL_FIGURE' },
    'selena': { trait: 'tejano queen', domain: 'MUSIC' }, 'willie nelson': { trait: 'on the road', domain: 'MUSIC' }, 'dolly parton': { trait: 'big heart', domain: 'MUSIC' },
};

export function targetDomain(lemma, nounType = null) {
    if (!lemma) return null;
    const d = TARGET_OF.get(lemma) || TARGET_OF.get(String(lemma).split(' ').at(-1));
    if (d) return d;
    if (nounType === 'PERSON') return 'PERSON';
    if (nounType === 'PLACE') return 'CITY';
    return null;
}

export function sourceDomain(lemma, nounType = null) {
    if (!lemma) return null;
    const low = String(lemma).toLowerCase();
    if (CULTURAL_REFERENTS[low]) return 'CULTURAL_FIGURE';
    const d = SOURCE_OF.get(low) || SOURCE_OF.get(low.split(' ').at(-1));
    if (d) return d;
    if (nounType === 'PERSON') return 'PERSON';
    if (nounType === 'PLACE') return 'PLACE';
    return null;
}

/** The conventional mapping entry for TARGET IS SOURCE, or null. */
export function conventionalMapping(target, source) {
    return (CONVENTIONAL_MAPPINGS[target] || []).find((m) => m.source === source) || null;
}
