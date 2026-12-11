// Referential & conceptual grounding baselines. Zero LLM, zero network, no new dependencies.
//
// Five separate things are extracted from a brief (definitions: docs/REFERENTIAL-SPEC.md section 3):
//   1. themes      : what the song is about (content lemmas, with weights)
//   2. entities    : named entities (places, people, dates) and common-noun referents
//   3. attributes  : properties attached to an entity (modifiers, copular predicates, relative clauses)
//   4. relations   : typed links between words (preposition, dobj, subj, poss, coref)
//   5. figurative  : candidate non-literal uses (copula metaphor, simile, selectional-preference violation)
//
// Every component is a pure function and is switched by its own flag in `opts`
// (themes, entities, attributes, relations, figurative). All of them share one deliberately
// small pipeline: tokenize -> rule tagger (no POS model) -> lemmatize.
//
// Lexical knowledge comes from a `lexicon` object. The default is HAND_LEXICON: short lists
// written by hand in this file (a claim by their author). `buildExternalLexicon` builds the
// same interface from freely licensed files (WordNet supersenses and abstractness predictions,
// Tsvetkov et al. 2014, ODbL), which callers read from disk and pass in. This module never reads
// files itself.
import { FUNCTION_WORDS, frequencyRank } from './phonetics.js';

// ---------------------------------------------------------------------------------------------
// Closed-class words
// ---------------------------------------------------------------------------------------------
const words = (s) => new Set(s.trim().split(/\s+/));
const DET = words('a an the this these those every each no some any another all both whole');
const POSS = words('my your his her their our its');
const PREP = words(`in on at by with from to of for into onto over under above below across through past after
    before against about around near without between behind beside toward towards inside outside upon like since
    until till during among along within beyond beneath`);
const PARTICLE = words('up out down off away back');
const PRON = words(`i me you he him she it we us they them myself yourself himself herself itself ourselves themselves
    someone somebody everyone everybody nobody anyone anybody everything something nothing anything ya yall`);
const SUBJ_PRON = words('i you he she it we they someone somebody everyone everybody nobody anyone anybody');
const AUX = words('is am are was were be been being do does did have has had will would shall should can could may might must');
const BE = words('is am are was were be been being');
const CONJ = words('and or but nor yet while because if though although so');
const REL = words('who whom whose which that where when why how what');
const REL_ATTR = words('who that which');
const ADVF = words(`not never still already just only too very ever even also again always here there then now much many
    more most less same such longer quite rather almost really soon once`);
const CONTRACTION_AUX = words("i'm you're we're they're he's she's it's that's there's what's who's isn't aren't wasn't weren't don't doesn't didn't can't couldn't won't wouldn't shouldn't ain't i've you've we've they've i'll you'll he'll she'll we'll they'll i'd you'd he'd she'd we'd they'd");
const NUMBER_WORDS = words(`zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen
    seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million`);
const TIME_UNITS = words('year years month months week weeks day days hour hours minute minutes decade decades century centuries');
const DAYS = words('monday tuesday wednesday thursday friday saturday sunday');
const MONTHS = words('january february march april june july august september october november december');
const SPATIAL_PREP = words('in from to at near outside across through around past into toward towards inside');
const MOTION_VERBS = words('leave visit reach return move flee escape enter cross tour drive');
const TITLES = words('mr mrs ms dr miss sir saint st');
// Brief boilerplate. A brief is ABOUT something; "song" and "verse" here describe the request, not the topic.
const BOILERPLATE_PREFIX = /^\s*(?:(?:a|an|the)\s+)?(?:song|verse|track|ballad|anthem|poem)\s+(?:about|that|where|of|for)\s+/i;
const LIGHT_VERBS = words('be have do get make let');

// Lemma exceptions. Irregular forms of common verbs and nouns; general English, not brief-specific.
const IRREGULAR_VERB = Object.fromEntries(`left:leave lost:lose saw:see seen:see heard:hear got:get gotten:get knew:know known:know
    grew:grow grown:grow ran:run came:come went:go gone:go sold:sell kept:keep felt:feel fell:fall fallen:fall told:tell took:take
    taken:take brought:bring thought:think caught:catch held:hold built:build found:find made:make said:say stood:stand
    wrote:write written:write broke:break broken:break sang:sing sung:sing drove:drive driven:drive rode:ride ridden:ride
    ate:eat eaten:eat gave:give given:give began:begin begun:begin paid:pay met:meet led:lead won:win threw:throw thrown:throw
    wore:wear worn:wear tore:tear torn:tear chose:choose chosen:choose forgot:forget forgotten:forget forgave:forgive
    forgiven:forgive understood:understand spent:spend sent:send slept:sleep stuck:stick dug:dig fought:fight bought:buy
    taught:teach sought:seek swore:swear woke:wake shook:shake flew:fly flown:fly drew:draw drawn:draw hid:hide hidden:hide
    bled:bleed fed:feed sat:sit hung:hang shot:shoot lit:light rang:ring rung:ring sank:sink sunk:sink froze:freeze
    frozen:freeze outran:outrun stole:steal stolen:steal swam:swim wept:weep meant:mean left:leave
    is:be am:be are:be was:be were:be been:be being:be has:have had:have does:do did:do done:do`
    .trim().split(/\s+/).map((p) => p.split(':')));
const IRREGULAR_NOUN = Object.fromEntries(`children:child people:people men:man women:woman feet:foot teeth:tooth lives:life
    wives:wife knives:knife pocketknives:pocketknife mice:mouse geese:goose leaves:leaf thieves:thief shelves:shelf`
    .trim().split(/\s+/).map((p) => p.split(':')));
// -ing nouns that are not verb forms (strip only when a verb reading is meant).
const ING_KEEP = words('morning evening ceiling wedding building during nothing something everything anything thing king ring sing spring string wing swing bring');
const NOT_LY_ADVERB = words('family only early holy belly rally ugly lonely lovely friendly silly jelly bully ally fly reply supply apply july italy lily daily likely');

// ---------------------------------------------------------------------------------------------
// HAND_LEXICON: small, general word lists written by hand. A claim by their author, not a resource.
// ---------------------------------------------------------------------------------------------
const PERSON_NOUNS = words(`mother father mom dad mama papa grandmother grandfather grandma grandpa brother sister son daughter
    child kid baby wife husband friend cousin uncle aunt man woman boy girl people person owner landlord teacher preacher
    pastor soldier sailor farmer miner keeper waitress waiter trucker driver janitor rapper singer player boss officer cop
    doctor nurse neighbor stranger lover ex crowd band family congregation crew team homie partner girlfriend boyfriend fan
    king queen worker student writer artist dancer bully guy lady queen prophet saint angel god`);
const PLACE_NOUNS = words(`city town street block neighborhood hood home house apartment room kitchen bedroom church school store
    shop diner bar club station hospital prison jail farm field road highway park corner village country state world coast
    river mountain beach lot yard porch studio stage barbershop laundromat factory office bank court cemetery graveside
    bedside destination place desert ocean sea island valley hill alley projects garage basement attic parking driveway
    plains trail lighthouse`);
const TIME_NOUNS = words(`night day morning evening dawn dusk sunrise sunset midnight noon moment time year month week hour minute
    season summer winter weekend payday birthday holiday tonight today tomorrow yesterday decade century`);
const EVENT_NOUNS = words(`party wedding funeral show concert game fight war battle trip tour festival reunion breakup graduation
    storm flood rain accident crash drop countdown closing prayer dance race meeting service sermon heartbeat pulse sound
    noise hum voice smell bassline beat promotion birth death traffic shift whistle migration verse`);
const ABSTRACT_NOUNS = words(`love hope faith fear pain pride joy grace peace memory dream soul spirit mind identity truth doubt
    self-doubt success failure power freedom future past history silence intimacy forgiveness anger guilt shame regret promise
    idea thought life fate luck trust loyalty respect fame greed glory sorrow grief loneliness happiness sadness courage
    strength weakness wisdom knowledge belief justice poverty wealth debt absurdity lesson relationship hesitation gratitude
    feeling emotion desire passion lust heartbreak struggle ambition purpose meaning chance risk problem trouble secret lie
    reputation legacy independence health worry sin mercy salvation innocence youth pressure ego heart`);
const MENTAL_VERBS = words(`remember forget know think believe dream hope wish want love hate miss regret fear worry pray sing cry
    laugh speak talk say tell whisper scream argue complain call beg forgive understand realize recognize notice learn decide
    choose wonder see hear watch listen trust smile weep mourn grieve care mean`);
const PHYSICAL_VERBS = words(`carry hold tie bind chain break burn cut crush drown bury build hit kick push pull throw catch grab chase
    outrun run climb fall sink drag lift drop shoot kill wound bleed heal freeze melt pour fill empty lock trap cage weigh wash
    sweep plant feed eat swallow bite taste touch stitch sew wrap light carve paint drive ride fly walk swim dig tear shatter
    crack burst squeeze stab poison strangle chew fuel ignite fade`);
const OTHER_VERBS = words(`have get make go come leave take give look find keep let put stand sit stay wait start end stop begin try
    need use work play pay buy sell send bring turn move live die lose win meet marry raise show teach read write ask answer
    help change happen become seem arrive return graduate rain own afford discover rediscover warn plan cook apologize grow
    rise celebrate praise rebuild wake sleep quit steal kiss hug text open close keep spend save owe borrow lend dance swim
    hide wear visit reach flee escape enter cross tour knock check sign hum shout yell explain welcome finish raise cook`);
const ADJECTIVES = words(`old new young first last late little big small best worst good bad whole real true false own fast slow
    loud quiet silent soft hard dark bright cold warm hot sweet bitter heavy light deep empty broken raw thin thick golden
    frozen burning blind deaf naked hollow rough smooth wet dry sour long short high low tall early free lost alone afraid
    together happy sad angry tired proud lonely holy poor rich clean dirty full strong weak wild calm safe dead alive sick
    beautiful ugly pretty crazy strange familiar ordinary simple quick major minor local independent final single only next
    small-town long-distance beat-up overdue`);
const SENSORY_ADJ = words(`quiet loud silent soft hard dark bright cold warm hot sweet bitter heavy light deep empty broken raw thin
    thick golden frozen burning blind deaf naked hollow rough smooth wet dry sour sharp shining rotten frail fragile`);
const COMMUNICATION_VERBS = words('argue talk speak whisper sing pray complain shout yell scream fight');
const CATEGORY_NOUNS = words('thing place kind type person man woman part one sort way time');
const GENERIC_PLACE_NOUNS = words('city town place neighborhood hood state country island village');

/** Map a trigger lemma to an LCC source concept (Mohler et al. 2016 inventory). Hand-made, small, general. */
export const SOURCE_CONCEPT = Object.fromEntries(Object.entries({
    PHYSICAL_BURDEN: 'carry weight heavy burden load bear',
    OBJECT_HANDLING: 'hold grab grip catch handle drop',
    CONFINEMENT: 'tie bind chain trap cage prison lock jail',
    FIRE: 'fire burn flame spark ignite blaze ash smoke',
    MEDICINE: 'heal cure medicine remedy pill',
    DOWNWARD_MOVEMENT: 'fall sink plunge drop',
    UPWARD_MOVEMENT: 'rise climb soar lift',
    MOVEMENT: 'run outrun chase race flee move',
    BODY_OF_WATER: 'drown flood wave tide ocean sea river',
    DARKNESS: 'dark darkness shadow night',
    LIGHT: 'light shine bright glow',
    WAR: 'war battle fight weapon',
    JOURNEY: 'road journey path trip',
    BUSINESS: 'sell buy price cost trade',
    DISEASE: 'disease sick poison cancer infection',
    BUILDING: 'build foundation wall church house',
    MONSTER: 'monster beast demon',
    GAME: 'game play gamble',
    WEATHER: 'storm rain thunder weather',
    TEMPERATURE: 'cold warm hot freeze frozen melt',
    PHYSICAL_HARM: 'crush kill wound stab cut break shatter',
    PLANT: 'plant seed root grow bloom',
    FOOD: 'food taste hunger feed eat swallow bitter sweet',
    THEFT: 'steal theft rob',
    CONTAINER: 'fill empty hollow container',
}).flatMap(([concept, ws]) => ws.split(' ').map((w) => [w, concept])));

export const HAND_LEXICON = {
    name: 'hand',
    isKnown: (w) => PERSON_NOUNS.has(w) || PLACE_NOUNS.has(w) || TIME_NOUNS.has(w) || EVENT_NOUNS.has(w) || ABSTRACT_NOUNS.has(w)
        || MENTAL_VERBS.has(w) || PHYSICAL_VERBS.has(w) || OTHER_VERBS.has(w) || ADJECTIVES.has(w),
    canBeVerb: (w) => MENTAL_VERBS.has(w) || PHYSICAL_VERBS.has(w) || OTHER_VERBS.has(w),
    canBeNoun: (w) => PERSON_NOUNS.has(w) || PLACE_NOUNS.has(w) || TIME_NOUNS.has(w) || EVENT_NOUNS.has(w) || ABSTRACT_NOUNS.has(w),
    adjOnly: (w) => ADJECTIVES.has(w),
    canBeAdj: (w) => ADJECTIVES.has(w),
    nounType(w) {
        if (PERSON_NOUNS.has(w)) return 'PERSON';
        if (TIME_NOUNS.has(w)) return 'TIME';
        if (PLACE_NOUNS.has(w)) return 'PLACE';
        if (EVENT_NOUNS.has(w)) return 'EVENT';
        if (ABSTRACT_NOUNS.has(w)) return 'ABSTRACT';
        return null;
    },
    verbType(w) {
        if (MENTAL_VERBS.has(w)) return 'mental';
        if (PHYSICAL_VERBS.has(w)) return 'physical';
        if (OTHER_VERBS.has(w)) return 'other';
        return null;
    },
    /** Probability-like abstractness in [0,1], or null when unknown. */
    abstractness(w) {
        if (ABSTRACT_NOUNS.has(w)) return 1;
        if (PERSON_NOUNS.has(w) || PLACE_NOUNS.has(w) || SENSORY_ADJ.has(w)) return 0;
        if (PHYSICAL_VERBS.has(w)) return 0;
        return null;
    },
    isAnimate: (w) => PERSON_NOUNS.has(w),
};

// ---------------------------------------------------------------------------------------------
// External lexicon from freely licensed files (caller reads the files; parsing is pure).
// ---------------------------------------------------------------------------------------------
/** Parse a Tsvetkov et al. (2014) supersense file: `word<TAB>{"WN_noun.person": 0.5, ...}` per line. */
export function parseSupersenses(text) {
    const m = new Map();
    for (const line of String(text).split('\n')) {
        const tab = line.indexOf('\t');
        if (tab < 0) continue;
        try { m.set(line.slice(0, tab).toLowerCase(), JSON.parse(line.slice(tab + 1))); } catch { /* skip malformed line */ }
    }
    return m;
}
/** Parse Tsvetkov et al. (2014) abstractness predictions: `word<TAB>A|C<TAB>{"A": p, "C": q}`. Returns word -> P(abstract). */
export function parseAbstractness(text) {
    const m = new Map();
    for (const line of String(text).split('\n')) {
        const parts = line.split('\t');
        if (parts.length < 3) continue;
        try { m.set(parts[0].toLowerCase(), JSON.parse(parts[2]).A); } catch { /* skip malformed line */ }
    }
    return m;
}

const NOUN_SS_TYPE = {
    person: 'PERSON', group: 'PERSON', location: 'PLACE', artifact: 'OBJECT', object: 'OBJECT', body: 'OBJECT', food: 'OBJECT',
    plant: 'OBJECT', animal: 'OBJECT', substance: 'OBJECT', possession: 'OBJECT', communication: 'OBJECT',
    event: 'EVENT', act: 'EVENT', phenomenon: 'EVENT', process: 'EVENT', time: 'TIME',
    cognition: 'ABSTRACT', feeling: 'ABSTRACT', attribute: 'ABSTRACT', state: 'ABSTRACT', motive: 'ABSTRACT',
    relation: 'ABSTRACT', quantity: 'ABSTRACT', shape: 'ABSTRACT', Tops: 'ABSTRACT',
};
const VERB_SS_TYPE = {
    cognition: 'mental', communication: 'mental', emotion: 'mental', perception: 'mental',
    contact: 'physical', motion: 'physical', possession: 'other', change: 'other', creation: 'physical',
    consumption: 'physical', body: 'physical', weather: 'physical', competition: 'physical', stative: 'other', social: 'other',
};
function argmaxType(vec, prefix, table) {
    if (!vec) return null;
    const acc = new Map();
    for (const [k, v] of Object.entries(vec)) {
        const t = table[k.replace(prefix, '')];
        if (t) acc.set(t, (acc.get(t) || 0) + v);
    }
    let best = null;
    let bv = -1;
    for (const [t, v] of acc) if (v > bv) { best = t; bv = v; }
    return best;
}

/**
 * Lexicon from WordNet supersenses + abstractness predictions (Tsvetkov et al. 2014, ODbL; derived
 * from Princeton WordNet and the MRC Psycholinguistic Database). No hand lists are consulted, so
 * HAND vs EXTERNAL is a clean ablation of the lexical resource; the closed-class rules are shared.
 * @param {{nouns: Map, verbs: Map, adjs: Map, abstractness: Map}} maps parsed with the functions above
 */
export function buildExternalLexicon({ nouns, verbs, adjs, abstractness }) {
    return {
        name: 'external',
        isKnown: (w) => nouns.has(w) || verbs.has(w) || adjs.has(w),
        canBeVerb: (w) => verbs.has(w),
        canBeNoun: (w) => nouns.has(w),
        adjOnly: (w) => adjs.has(w) && !nouns.has(w) && !verbs.has(w),
        canBeAdj: (w) => adjs.has(w),
        nounType: (w) => argmaxType(nouns.get(w), 'WN_noun.', NOUN_SS_TYPE),
        verbType: (w) => argmaxType(verbs.get(w), 'WN_verb.', VERB_SS_TYPE),
        abstractness: (w) => abstractness.get(w) ?? null,
        isAnimate(w) {
            const v = nouns.get(w);
            if (!v) return false;
            const anim = (v['WN_noun.person'] || 0) + (v['WN_noun.group'] || 0) + (v['WN_noun.animal'] || 0);
            return anim >= 0.34;
        },
    };
}

// ---------------------------------------------------------------------------------------------
// Tokenize, lemmatize, tag
// ---------------------------------------------------------------------------------------------
const TOKEN_RE = /\d{1,2}(?::\d\d)?\s?[ap]\.m\.?|\d+(?:[.,]\d+)?|[A-Za-z]+(?:['’-][A-Za-z]+)*|[.,;:!?]/g;

/** Tokens with offsets; possessive 's is split off into a flag, contractions become AUX tokens. */
export function tokenize(text) {
    const out = [];
    let sentStart = true;
    for (const m of String(text).matchAll(TOKEN_RE)) {
        const raw = m[0].replace(/’/g, "'");
        if (/^[.,;:!?]$/.test(raw)) {
            out.push({ text: raw, lower: raw, start: m.index, end: m.index + raw.length, punct: true, sentStart: false, cap: false });
            if (/[.!?]/.test(raw)) sentStart = true;
            continue;
        }
        let lower = raw.toLowerCase();
        let poss = false;
        let contraction = false;
        if (CONTRACTION_AUX.has(lower)) contraction = true;
        else if (/'s$/.test(lower)) { lower = lower.slice(0, -2); poss = true; }
        out.push({
            text: raw, lower, start: m.index, end: m.index + raw.length,
            cap: /^[A-Z]/.test(raw), sentStart, poss, contraction, punct: false,
        });
        sentStart = false;
    }
    return out;
}

const isKnownWord = (w) => Number.isFinite(frequencyRank(w));
function bestCandidate(cands, fallback) {
    let best = null;
    let br = Infinity;
    for (const c of cands) {
        if (!c || c.length < 2) continue;
        const r = frequencyRank(c);
        if (r < br) { best = c; br = r; }
    }
    return best ?? fallback;
}
function verbLemma(w) {
    if (IRREGULAR_VERB[w]) return IRREGULAR_VERB[w];
    if (w.length > 4 && w.endsWith('ing') && !ING_KEEP.has(w)) {
        const s = w.slice(0, -3);
        return bestCandidate([s, `${s}e`, /(.)\1$/.test(s) ? s.slice(0, -1) : null], w);
    }
    if (w.length > 3 && w.endsWith('ed') && !w.endsWith('eed')) {
        const s = w.slice(0, -2);
        return bestCandidate([s, w.slice(0, -1), /(.)\1$/.test(s) ? s.slice(0, -1) : null, w.endsWith('ied') ? `${w.slice(0, -3)}y` : null], w);
    }
    if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) {
        return bestCandidate([w.slice(0, -1), w.endsWith('es') ? w.slice(0, -2) : null, w.endsWith('ies') ? `${w.slice(0, -3)}y` : null], w);
    }
    return w;
}
function nounLemma(w) {
    if (IRREGULAR_NOUN[w]) return IRREGULAR_NOUN[w];
    if (w.length > 3 && w.endsWith('ies')) return bestCandidate([`${w.slice(0, -3)}y`], w);
    if (w.length > 3 && /(ses|xes|zes|ches|shes)$/.test(w)) return bestCandidate([w.slice(0, -2), w.slice(0, -1)], w);
    if (w.length > 2 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return isKnownWord(w.slice(0, -1)) ? w.slice(0, -1) : w;
    return w;
}
function adjLemma(w) {
    if (w.length > 6 && w.endsWith('est')) { const s = w.slice(0, -3); if (s.length >= 4 && isKnownWord(s) && !FUNCTION_WORDS.has(s)) return s; }
    return w;
}
function advLemma(w) {
    if (w.length > 4 && w.endsWith('ly') && !NOT_LY_ADVERB.has(w)) {
        const s = w.endsWith('ily') ? `${w.slice(0, -3)}y` : w.slice(0, -2);
        if (isKnownWord(s) && frequencyRank(s) < frequencyRank(w)) return s;
    }
    return w;
}

/** Lemma of a word given its coarse tag (NOUN, PROPN, VERB, MOD, ADJ, ADV, or undefined for "guess"). */
export function lemmatize(word, tag) {
    const w = String(word).toLowerCase().replace(/'s$/, '');
    if (tag === 'PROPN' || tag === 'NUM') return w;
    if (tag === 'NOUN') return nounLemma(w);
    if (tag === 'VERB') return verbLemma(w);
    if (tag === 'ADV') return advLemma(w);
    if (tag === 'ADJ') return adjLemma(w);
    if (tag === 'MOD') {
        if (/(ing|ed)$/.test(w) && !ING_KEEP.has(w)) return verbLemma(w);
        return adjLemma(nounLemma(w));
    }
    // Untagged (e.g. lyric text for coverage): irregulars first, then noun plural, then verb inflection.
    if (IRREGULAR_VERB[w]) return IRREGULAR_VERB[w];
    if (IRREGULAR_NOUN[w]) return IRREGULAR_NOUN[w];
    if (/(ing|ed)$/.test(w)) return verbLemma(w);
    const ly = advLemma(w);
    if (ly !== w) return ly;
    return nounLemma(w);
}

const isAdjectival = (t, lexicon) => lexicon.canBeAdj(t.lower) || lexicon.canBeAdj(t.lemma) || (/(ing|ed)$/.test(t.lower) && !ING_KEEP.has(t.lower));
const isNominal = (t) => t && (t.tag === 'NOUN' || t.tag === 'PROPN' || t.tag === 'MOD');

/**
 * Rule tagger. Tags: PUNCT DET POSS PREP PART PRON AUX CONJ REL ADVF ADV NUM PROPN VERB ADJ NOUN MOD.
 * NOUN/MOD are assigned in a second pass: in a run of nominal words the last is NOUN, the rest MOD.
 */
export function tagTokens(tokens, lexicon = HAND_LEXICON) {
    const sig = (i) => { // previous significant token (skips adverbs)
        for (let j = i - 1; j >= 0; j--) if (tokens[j].tag !== 'ADV' && tokens[j].tag !== 'ADVF') return tokens[j];
        return null;
    };
    for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        const w = t.lower;
        const next = tokens[i + 1];
        const p = sig(i);
        if (t.punct) { t.tag = 'PUNCT'; continue; }
        if (t.contraction) { t.tag = 'AUX'; continue; }
        if (w === 'own' && p && p.tag === 'POSS') { t.tag = 'ADVF'; continue; }
        if (w === 'one' && p && (p.tag === 'MOD' || p.tag === 'ADJ' || p.nomCandidate)) { t.tag = 'NOM'; t.nomCandidate = true; continue; }
        if (/^\d{1,2}(?::\d\d)?\s?[ap]\.m/.test(w)) { t.tag = 'NUM'; t.clock = true; continue; }
        if (NUMBER_WORDS.has(w) || /^\d/.test(w) || (w.includes('-') && w.split('-').every((x) => NUMBER_WORDS.has(x)))) { t.tag = 'NUM'; continue; }
        if (DAYS.has(w) || MONTHS.has(w)) { t.tag = 'PROPN'; t.date = true; continue; }
        if (DET.has(w)) { t.tag = 'DET'; continue; }
        if (POSS.has(w)) { t.tag = 'POSS'; continue; }
        if (PARTICLE.has(w) && p && (p.tag === 'VERB' || p.tag === 'NOM')) { t.tag = 'PART'; continue; }
        if (w === 'on' && next && next.lower === 'to') { t.tag = 'PART'; continue; }
        if (w === 'out' && next && next.lower === 'of') { t.tag = 'PART'; continue; }
        if (PREP.has(w)) {
            if (w === 'like' && p && (p.tag === 'PRON' || p.tag === 'AUX')) { t.tag = 'VERB'; continue; }
            t.tag = 'PREP'; continue;
        }
        if (PRON.has(w)) { t.tag = 'PRON'; continue; }
        if (AUX.has(w)) {
            // have/has/had + object is the main verb, not an auxiliary
            if (/^ha(ve|s|d)$/.test(w) && next && (next.lower !== 'been') && !/(ed|en)$/.test(next.lower) && (DET.has(next.lower) || POSS.has(next.lower) || ADVF.has(next.lower))) {
                t.tag = 'VERB'; continue;
            }
            t.tag = 'AUX'; continue;
        }
        if (CONJ.has(w)) { t.tag = 'CONJ'; continue; }
        if (REL.has(w)) { t.tag = 'REL'; continue; }
        if (ADVF.has(w)) { t.tag = 'ADVF'; continue; }
        if (FUNCTION_WORDS.has(w)) { t.tag = 'ADVF'; continue; } // interjections and leftovers
        if (TITLES.has(w) && t.cap) { t.tag = 'PROPN'; t.title = true; continue; }
        const unknownCap = t.cap && !isKnownWord(w);
        if (t.cap && (!t.sentStart || unknownCap)) { t.tag = 'PROPN'; continue; }
        if (w.endsWith('ly') && advLemma(w) !== w) { t.tag = 'ADV'; continue; }
        // get + past participle is a passive auxiliary ("got rained out")
        if (/^(get|gets|got|gotten|getting)$/.test(w) && next && /ed$/.test(next.lower)) { t.tag = 'AUX'; continue; }
        const vLem = verbLemma(w);
        const canVerb = lexicon.canBeVerb(vLem) || lexicon.canBeVerb(w) || Boolean(IRREGULAR_VERB[w]);
        const adjOnly = lexicon.adjOnly(w) || lexicon.adjOnly(adjLemma(w));
        const verbForm = (/(ing|ed)$/.test(w) && !ING_KEEP.has(w) && w.length > 4) || (IRREGULAR_VERB[w] && !BE.has(w));
        if (p && (p.tag === 'DET' || p.tag === 'POSS' || p.tag === 'NUM')) { t.tag = 'NOM'; t.nomCandidate = true; continue; }
        if (p && p.nomCandidate && !p.poss) {
            // continue a noun run unless this word is an adjective or a verb form ("a father watching", "father left")
            if (adjOnly) { t.tag = 'ADJ'; continue; }
            if (verbForm || (canVerb && !lexicon.canBeNoun(w) && !lexicon.canBeNoun(nounLemma(w)))) { t.tag = 'VERB'; continue; }
            t.tag = 'NOM'; t.nomCandidate = true; continue;
        }
        if (p && p.poss && isNominalTag(p.tag)) { t.tag = 'NOM'; t.nomCandidate = true; continue; }
        if (verbForm && canVerb && !(p && p.tag === 'PREP')) { t.tag = 'VERB'; continue; }
        if (adjOnly) { t.tag = 'ADJ'; continue; }
        if (p && p.tag === 'PREP' && p.lower !== 'to') {
            t.tag = /ing$/.test(w) && !ING_KEEP.has(w) ? 'VERB' : 'NOM'; t.nomCandidate = t.tag === 'NOM'; continue;
        }
        if (p && p.tag === 'PREP' && p.lower === 'to') {
            if (canVerb) { t.tag = 'VERB'; continue; }
            t.tag = 'NOM'; t.nomCandidate = true; continue;
        }
        if (p && (SUBJ_PRON.has(p.lower) || p.tag === 'AUX' || p.tag === 'REL')) { t.tag = canVerb || /(ed|ing|s)$/.test(w) ? 'VERB' : 'NOM'; t.nomCandidate = t.tag === 'NOM'; continue; }
        if (verbForm) { t.tag = 'VERB'; continue; }
        if (p && (p.tag === 'VERB' || p.tag === 'PART')) { t.tag = 'NOM'; t.nomCandidate = true; continue; }
        if (p && (p.tag === 'NOM' || p.tag === 'PROPN') && canVerb) { t.tag = 'VERB'; continue; }
        if ((!p || p.tag === 'CONJ' || p.tag === 'PUNCT') && canVerb && !lexicon.canBeNoun(w) && !lexicon.canBeNoun(nounLemma(w))) { t.tag = 'VERB'; continue; }
        t.tag = 'NOM'; t.nomCandidate = true;
    }
    // Second pass: nominal runs -> MOD* NOUN. A possessive noun closes its own run.
    for (let i = 0; i < tokens.length; i++) {
        if (tokens[i].tag !== 'NOM') continue;
        let j = i;
        while (j + 1 < tokens.length && tokens[j + 1].tag === 'NOM' && !tokens[j].poss) j++;
        const nameFollows = tokens[j + 1] && tokens[j + 1].tag === 'PROPN' && !tokens[j].poss;
        for (let k = i; k < j; k++) tokens[k].tag = 'MOD';
        tokens[j].tag = nameFollows ? 'MOD' : 'NOUN';
        i = j;
    }
    // ADJ directly before a NOUN is attributive.
    for (let i = 0; i + 1 < tokens.length; i++) {
        if (tokens[i].tag === 'ADJ' && (tokens[i + 1].tag === 'NOUN' || tokens[i + 1].tag === 'MOD')) tokens[i].tag = 'MOD';
    }
    for (const t of tokens) t.lemma = t.punct ? t.lower : lemmatize(t.lower, t.tag === 'NOM' ? 'NOUN' : t.tag);
    return tokens;
}
function isNominalTag(tag) { return tag === 'NOM' || tag === 'NOUN' || tag === 'PROPN' || tag === 'MOD'; }

/** Strip brief boilerplate ("A song about ...") so it is not read as content. */
export function stripBoilerplate(text) {
    return String(text).replace(BOILERPLATE_PREFIX, '');
}

// ---------------------------------------------------------------------------------------------
// Structure helpers over a tagged sentence
// ---------------------------------------------------------------------------------------------
const nounHeadAfter = (tokens, i) => { // first NOUN/PROPN head at or after i, skipping DET/POSS/MOD/NUM/ADJ/ADVF and possessor NPs
    let possessor = null;
    for (let j = i; j < tokens.length; j++) {
        const t = tokens[j];
        if (t.tag === 'NOUN' || t.tag === 'PROPN') {
            if (t.poss) { possessor = t; continue; }
            if (t.tag === 'PROPN' && tokens[j + 1]?.tag === 'PROPN') continue; // multiword name: take last token
            return { head: t, index: j, possessor };
        }
        if (t.tag === 'NUM' && (tokens[j + 1]?.tag === 'PUNCT' || !tokens[j + 1] || tokens[j + 1].tag === 'PREP' || tokens[j + 1].tag === 'CONJ')) return { head: t, index: j, possessor };
        if (['DET', 'POSS', 'MOD', 'NUM', 'ADJ', 'ADVF', 'ADV', 'PART'].includes(t.tag)) continue;
        return null;
    }
    return null;
};
/** Content word a PP or clause attaches to: nearest preceding content token, skipping particles/adverbs. */
function attachHead(tokens, i) {
    for (let j = i - 1; j >= 0; j--) {
        const t = tokens[j];
        if (t.tag === 'ADJ' && tokens[j - 1]?.tag === 'VERB') return tokens[j - 1];
        if (['NOUN', 'PROPN', 'VERB', 'ADJ'].includes(t.tag)) return t;
        if (t.tag === 'AUX' && BE.has(t.lower)) continue;
        if (t.tag === 'NUM' && TIME_UNITS.has(tokens[j + 1]?.lower)) continue;
        if (['PART', 'ADV', 'ADVF', 'MOD', 'DET', 'POSS', 'NUM'].includes(t.tag)) continue;
        if (t.tag === 'PRON' && j < i - 1) return t;
        if (t.tag === 'PRON') return t;
        return null;
    }
    return null;
}
/** Subject noun for a verb or copula at i: walk left over ADV/AUX/REL, skipping "PREP NP" groups. */
function subjectOf(tokens, i) {
    let j = i - 1;
    while (j >= 0 && ['ADV', 'ADVF', 'AUX', 'REL'].includes(tokens[j].tag)) {
        if (tokens[j].tag === 'AUX' && tokens[j].contraction) break;
        j--;
    }
    // "that's" style contraction carries its own subject (the relative pronoun's antecedent)
    if (j >= 0 && tokens[j].tag === 'AUX' && tokens[j].contraction) {
        if (tokens[j].lower.startsWith('that')) j--;
        else return null;
    }
    for (; j >= 0; j--) {
        const t = tokens[j];
        if (t.tag === 'NOUN' || t.tag === 'PROPN') {
            // skip a PP: is this noun the object of a preposition?
            let k = j - 1;
            while (k >= 0 && ['DET', 'POSS', 'MOD', 'ADJ', 'NUM'].includes(tokens[k].tag)) k--;
            if (k >= 0 && tokens[k].tag === 'PREP' && tokens[k].lower !== 'of') { j = k; continue; }
            if (t.poss) continue;
            return t;
        }
        if (['MOD', 'DET', 'POSS', 'ADJ', 'NUM', 'ADV', 'ADVF'].includes(t.tag)) continue;
        return null;
    }
    return null;
}

function analyzeTokens(text, lexicon) {
    return tagTokens(tokenize(stripBoilerplate(text)), lexicon);
}

// ---------------------------------------------------------------------------------------------
// 1. Themes
// ---------------------------------------------------------------------------------------------
/**
 * Theme lemmas of a brief, with a weight per lemma (rarer words weigh more).
 * opts.dropAttributive (default true): attributive adjectives/participles are attributes, not themes.
 */
export function extractThemes(text, { lexicon = HAND_LEXICON, dropAttributive = true, tokens } = {}) {
    const toks = tokens || analyzeTokens(text, lexicon);
    const out = new Map();
    for (const t of toks) {
        if (!['NOUN', 'PROPN', 'VERB', 'ADJ', 'ADV', 'MOD'].includes(t.tag)) continue;
        if (t.tag === 'VERB' && LIGHT_VERBS.has(t.lemma)) continue;
        if (t.tag === 'PROPN' && t.title) continue;
        if (t.tag === 'MOD' && dropAttributive) {
            if (isAdjectival(t, lexicon)) continue;
        }
        const lemma = t.lemma;
        if (!lemma || lemma.length < 2 || FUNCTION_WORDS.has(lemma) || NUMBER_WORDS.has(lemma)) continue;
        const rank = frequencyRank(lemma);
        const weight = Number.isFinite(rank) ? Math.min(1, Math.max(0.3, Math.log10(rank + 1) / 4)) : 1;
        if (!out.has(lemma)) out.set(lemma, { lemma, surface: t.text, tag: t.tag, weight: Math.round(weight * 1000) / 1000 });
    }
    return [...out.values()];
}

// Small hand-made semantic fields for optional expansion in themeRelevance (not a thesaurus).
export const THEME_FIELDS = {
    home: 'home house city town block street hood neighborhood corner porch yard',
    family: 'mother father mama mom dad brother sister son daughter grandmother grandma grandfather family cousin child baby',
    leaving: 'leave left gone goodbye depart run escape road highway away',
    money: 'money cash check debt rent pay bill dollar rich poor broke',
    faith: 'faith god pray prayer church lord grace heaven soul',
    love: 'love heart kiss baby lover hold touch',
    loss: 'lose lost gone grave funeral miss cry tear goodbye',
    music: 'song sing record radio beat bass verse rhyme mic band guitar',
    time: 'night day morning dawn year time moment midnight',
    work: 'work job shift boss factory paycheck payday',
    memory: 'remember memory forget past yesterday old',
    identity: 'identity name self who myself',
};
const FIELD_OF = new Map();
for (const [f, ws] of Object.entries(THEME_FIELDS)) for (const w of ws.split(' ')) { if (!FIELD_OF.has(w)) FIELD_OF.set(w, new Set()); FIELD_OF.get(w).add(f); }

/** Untagged lemmas of free text (lyrics, candidate phrases). */
export function textLemmas(text) {
    const set = new Set();
    for (const t of tokenize(text)) if (!t.punct) { set.add(t.lower); set.add(lemmatize(t.lower)); }
    return set;
}

/**
 * Relevance of a candidate text to a theme profile in [0,1]: weighted share of theme lemmas present.
 * opts.expand: a theme lemma absent from the candidate earns half credit when the candidate has a word
 * from the same THEME_FIELDS field.
 */
export function themeRelevance(candidateText, themes, { expand = false } = {}) {
    if (!themes || !themes.length) return { score: 0, matched: [], expanded: [] };
    const have = textLemmas(candidateText);
    let total = 0;
    let got = 0;
    const matched = [];
    const expanded = [];
    const candFields = new Set();
    if (expand) for (const w of have) for (const f of FIELD_OF.get(w) || []) candFields.add(f);
    for (const th of themes) {
        total += th.weight;
        if (have.has(th.lemma)) { got += th.weight; matched.push(th.lemma); continue; }
        if (expand) {
            const fs = FIELD_OF.get(th.lemma);
            if (fs && [...fs].some((f) => candFields.has(f))) { got += 0.5 * th.weight; expanded.push(th.lemma); }
        }
    }
    return { score: total ? got / total : 0, matched, expanded };
}

// ---------------------------------------------------------------------------------------------
// 2. Entities: named entities + common-noun referents
// ---------------------------------------------------------------------------------------------
export function extractEntities(text, { lexicon = HAND_LEXICON, gazetteer = null, tokens } = {}) {
    const toks = tokens || analyzeTokens(text, lexicon);
    const named = [];
    for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        if (t.tag === 'NUM') {
            const unit = toks[i + 1];
            if (t.clock) { named.push({ text: t.text, lemma: t.lower, type: 'DATE', start: t.start }); continue; }
            if (/^(1[0-9]|20)\d\d$/.test(t.lower)) { named.push({ text: t.text, lemma: t.lower, type: 'DATE', start: t.start }); continue; }
            if (unit && TIME_UNITS.has(unit.lower)) {
                named.push({ text: `${t.text} ${unit.text}`, lemma: `${t.lower} ${unit.lower}`, type: 'DATE', start: t.start }); continue;
            }
            const prev = toks[i - 1];
            if (prev && (prev.lower === 'at' || prev.lower === 'age') && (!unit || unit.punct || unit.tag === 'REL' || unit.tag === 'CONJ' || unit.tag === 'PREP')) {
                named.push({ text: t.text, lemma: t.lower, type: 'DATE', start: t.start }); continue;
            }
            continue;
        }
        if (t.tag !== 'PROPN' || t.title) continue;
        let j = i;
        while (j + 1 < toks.length && toks[j + 1].tag === 'PROPN' && !toks[j].poss) j++;
        const span = toks.slice(i, j + 1);
        const surface = text.length ? span.map((x) => x.text.replace(/'s$/, '')).join(' ') : '';
        const key = surface.toLowerCase();
        let type = null;
        if (span.some((x) => x.date)) type = 'DATE';
        else if (gazetteer && gazetteer[key]) type = gazetteer[key];
        else {
            const prev = toks[i - 1];
            const prevTitle = prev && prev.title;
            const prevContent = attachHead(toks, i);
            if (prevTitle) type = 'PERSON';
            else if (prev && prev.tag === 'PREP' && SPATIAL_PREP.has(prev.lower)) type = 'PLACE';
            else if (prev && prev.tag === 'VERB' && MOTION_VERBS.has(prev.lemma)) type = 'PLACE';
            else if (prevContent && prevContent.tag === 'VERB' && MOTION_VERBS.has(prevContent.lemma) && prev?.tag !== 'PRON') type = 'PLACE';
            else type = 'PERSON';
        }
        named.push({ text: surface, lemma: key, type, start: t.start });
        i = j;
    }
    const referents = [];
    const seen = new Set();
    for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        if (t.tag !== 'NOUN') continue;
        let k = i - 1; // a copula's predicate noun describes the subject; it is not a new referent
        while (k >= 0 && ['DET', 'MOD', 'ADVF', 'ADV', 'ADJ'].includes(toks[k].tag)) k--;
        if (k >= 0 && ((toks[k].tag === 'AUX' && BE.has(toks[k].lower)) || (toks[k].contraction && /'s$/.test(toks[k].lower)))) continue;
        const type = lexicon.nounType(t.lemma) || lexicon.nounType(t.lower) || 'OBJECT';
        if (type === 'ABSTRACT') continue;
        if (seen.has(t.lemma)) continue;
        seen.add(t.lemma);
        referents.push({ head: t.lemma, type, surface: t.text, start: t.start });
    }
    return { named, referents };
}

// ---------------------------------------------------------------------------------------------
// 3. Attributes
// ---------------------------------------------------------------------------------------------
export function extractAttributes(text, { lexicon = HAND_LEXICON, tokens } = {}) {
    const toks = tokens || analyzeTokens(text, lexicon);
    const out = [];
    const push = (entity, attribute, kind) => {
        if (!entity || !attribute || entity === attribute || FUNCTION_WORDS.has(attribute)) return;
        if (!out.some((a) => a.entity === entity && a.attribute === attribute)) out.push({ entity, attribute, kind });
    };
    for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        // prenominal modifiers
        if (t.tag === 'MOD') {
            let j = i;
            while (j < toks.length && toks[j].tag === 'MOD') j++;
            if (!toks[j] || (toks[j].tag !== 'NOUN' && toks[j].tag !== 'PROPN')) continue;
            const adjectival = isAdjectival(t, lexicon);
            // left-branching compounds: "corner store owner" -> store:corner, owner:store
            const target = adjectival ? toks[j] : toks[i + 1];
            push(target.lemma, t.lemma, 'modifier');
            continue;
        }
        // copula: SUBJ be (DET|all)? PRED  /  SUBJ be VERB-ed (passive participle)
        if ((t.tag === 'AUX' && BE.has(t.lower)) || (t.contraction && /'s$/.test(t.lower) && t.lower.startsWith('that'))) {
            const subj = subjectOf(toks, i + 1);
            if (!subj) continue;
            let k = i + 1;
            while (k < toks.length && ['ADVF', 'ADV', 'DET'].includes(toks[k].tag)) k++;
            const pred = toks[k];
            if (!pred) continue;
            if (pred.tag === 'NOUN' || pred.tag === 'ADJ' || pred.tag === 'MOD') {
                const head = pred.tag === 'MOD' ? nounHeadAfter(toks, k)?.head : pred;
                if (head) push(subj.lemma, head.lemma, 'copula');
                // coordinated predicate: "all fire and no forgiveness"
                const after = head ? toks.indexOf(head) + 1 : k + 1;
                if (toks[after]?.tag === 'CONJ' && toks[after].lower === 'and') {
                    const h2 = nounHeadAfter(toks, after + 1);
                    if (h2) push(subj.lemma, h2.head.lemma, 'copula');
                }
            } else if (pred.tag === 'VERB' && /(ed|en)$/.test(pred.lower) || (pred.tag === 'VERB' && IRREGULAR_VERB[pred.lower])) {
                push(subj.lemma, pred.lemma, 'copula');
            }
            continue;
        }
        // relative clause: NOUN (who|that|which) ADV* VERB, and reduced relative NOUN PRON VERB
        if (t.tag === 'REL' && REL_ATTR.has(t.lower)) {
            const ante = subjectOf(toks, i + 1) || (isNominal(toks[i - 1]) ? toks[i - 1] : null);
            let k = i + 1;
            while (k < toks.length && ['ADV', 'ADVF', 'AUX'].includes(toks[k].tag)) k++;
            if (ante && toks[k]?.tag === 'VERB') push(ante.lemma, toks[k].lemma, 'relative');
            continue;
        }
        if (t.tag === 'PRON' && SUBJ_PRON.has(t.lower) && toks[i - 1]?.tag === 'NOUN') {
            let k = i + 1;
            while (k < toks.length && ['ADV', 'ADVF', 'AUX'].includes(toks[k].tag)) k++;
            if (toks[k]?.tag === 'VERB') push(toks[i - 1].lemma, toks[k].lemma, 'relative');
        }
        // verbless small clause: "with the windows down"
        if (t.tag === 'PART' && toks[i - 1]?.tag === 'NOUN' && toks[i - 2] && ['DET', 'MOD'].includes(toks[i - 2].tag)) push(toks[i - 1].lemma, t.lemma, 'small-clause');
    }
    return out;
}

// ---------------------------------------------------------------------------------------------
// 4. Relations
// ---------------------------------------------------------------------------------------------
export function extractRelations(text, { lexicon = HAND_LEXICON, tokens, named } = {}) {
    const toks = tokens || analyzeTokens(text, lexicon);
    const out = [];
    const push = (head, pred, arg) => {
        if (!head || !arg || head === arg) return;
        if (!out.some((r) => r.head === head && r.pred === pred && r.arg === arg)) out.push({ head, pred, arg });
    };
    let lastSubj = null;
    for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        if (t.tag === 'PREP') {
            const a = nounHeadAfter(toks, i + 1);
            const h = attachHead(toks, i);
            if (a && h) push(h.lemma, t.lower, a.head.lemma);
            continue;
        }
        if ((t.tag === 'NOUN' || t.tag === 'PROPN') && t.poss) {
            const owned = nounHeadAfter(toks, i + 1);
            if (owned) push(owned.head.lemma, 'poss', t.lemma);
            continue;
        }
        if (t.tag === 'VERB') {
            // direct object: skip particles/determiners/modifiers/possessor NPs; stop at prepositions
            const o = nounHeadAfter(toks, i + 1);
            const duration = o && TIME_UNITS.has(o.head.lower) && toks[o.index - 1]?.tag === 'NUM';
            if (o && !duration && !BE.has(t.lower)) push(t.lemma, 'dobj', o.head.lemma);
            // subject
            const s = subjectOf(toks, i);
            if (s) { push(t.lemma, 'subj', s.lemma); lastSubj = s; }
            else if (toks[i - 1]?.tag === 'CONJ' && toks[i - 1].lower === 'and' && lastSubj) push(t.lemma, 'subj', lastSubj.lemma);
            else if (toks[i - 1]?.tag === 'ADV' && toks[i - 2]?.lower === 'and' && lastSubj) push(t.lemma, 'subj', lastSubj.lemma);
            continue;
        }
    }
    // coreference: "the city" -> most recent PLACE name before it
    const names = named || extractEntities(text, { lexicon, tokens: toks }).named;
    for (let i = 1; i < toks.length; i++) {
        const t = toks[i];
        if (t.tag !== 'NOUN' || toks[i - 1].lower !== 'the' || !GENERIC_PLACE_NOUNS.has(t.lemma)) continue;
        const prior = names.filter((n) => n.type === 'PLACE' && n.start < t.start).at(-1);
        if (prior) push(t.lemma, 'coref', prior.lemma);
    }
    return out;
}

// ---------------------------------------------------------------------------------------------
// 5. Figurative-mapping candidates
// ---------------------------------------------------------------------------------------------
const sourceFor = (lemma, lexicon) => SOURCE_CONCEPT[lemma] || (lexicon.verbType(lemma) === 'physical' ? 'PHYSICAL_ACTION' : null);
const isAbstract = (lemma, lexicon, thr = 0.8) => {
    const t = lexicon.nounType(lemma);
    if (t === 'ABSTRACT') return true;
    if (t === 'PERSON' || t === 'PLACE') return false;
    const a = lexicon.abstractness(lemma);
    return a != null && a >= thr;
};
const isConcrete = (lemma, lexicon, thr = 0.5) => {
    const a = lexicon.abstractness(lemma);
    if (a != null) return a < thr;
    const t = lexicon.nounType(lemma);
    return t != null && t !== 'ABSTRACT';
};

/**
 * Selectional-preference check on an explicit pair or triple (also used for the external benchmarks).
 *   {adj, noun}            concrete/sensory adjective + abstract noun -> metaphor
 *   {verb, subj?, obj?}    physical verb with an abstract argument -> metaphor;
 *                          mental verb with an inanimate, non-abstract subject -> personification
 * Returns null when no violation is found.
 */
export function selectionalViolation({ adj, noun, verb, subj, obj }, { lexicon = HAND_LEXICON } = {}) {
    if (adj && noun) {
        const sensory = lexicon === HAND_LEXICON ? SENSORY_ADJ.has(adj) : isConcrete(adj, lexicon);
        if (sensory && isAbstract(noun, lexicon)) return { kind: 'metaphor', anchor: adj, rule: 'adj-noun', source: sourceFor(adj, lexicon) };
        return null;
    }
    if (!verb) return null;
    const vt = lexicon.verbType(verb);
    if (vt === 'physical') {
        for (const arg of [obj, subj]) {
            if (arg && isAbstract(arg, lexicon)) return { kind: 'metaphor', anchor: verb, rule: 'physical-verb-abstract-arg', source: sourceFor(verb, lexicon) };
        }
    }
    if (vt === 'mental' && subj && !lexicon.isAnimate(subj) && lexicon.nounType(subj) && !isAbstract(subj, lexicon)) {
        return { kind: 'personification', anchor: verb, rule: 'mental-verb-inanimate-subj', source: null };
    }
    return null;
}

/**
 * Source/target pair check for annotated pairs (e.g. LCC: "War on Poverty" -> source war, target poverty).
 * The source's word class decides the rule: verb -> verb-argument check, adjective -> adj-noun check,
 * noun -> concrete source with abstract target.
 */
export function pairViolation({ source, target }, { lexicon = HAND_LEXICON } = {}) {
    if (!source || !target) return null;
    const vt = lexicon.verbType(source);
    if (vt && !lexicon.canBeNoun(source)) {
        return selectionalViolation({ verb: source, obj: target }, { lexicon }) || selectionalViolation({ verb: source, subj: target }, { lexicon });
    }
    if (lexicon.adjOnly(source)) return selectionalViolation({ adj: source, noun: target }, { lexicon });
    if (isConcrete(source, lexicon) && isAbstract(target, lexicon)) return { kind: 'metaphor', anchor: source, rule: 'concrete-source-abstract-target', source: sourceFor(source, lexicon) };
    if (vt) return selectionalViolation({ verb: source, obj: target }, { lexicon }) || selectionalViolation({ verb: source, subj: target }, { lexicon });
    return null;
}

export function detectFigurative(text, { lexicon = HAND_LEXICON, tokens, relations } = {}) {
    const toks = tokens || analyzeTokens(text, lexicon);
    const rels = relations || extractRelations(text, { lexicon, tokens: toks });
    const out = [];
    const push = (c) => { if (c && !out.some((x) => x.anchor === c.anchor && x.kind === c.kind)) out.push(c); };
    for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        // (a) copula metaphor, Krishnakumaran & Zhu (2007) type I, without WordNet hypernyms:
        //     NOUN be (a|an|all)? NOUN with different heads and a non-category predicate noun.
        if ((t.tag === 'AUX' && BE.has(t.lower)) || (t.contraction && t.lower.startsWith('that'))) {
            const subj = subjectOf(toks, i + 1);
            let k = i + 1;
            while (k < toks.length && ['ADVF', 'ADV', 'DET'].includes(toks[k].tag)) k++;
            const predHead = toks[k] && (toks[k].tag === 'NOUN' ? toks[k] : (toks[k].tag === 'MOD' ? nounHeadAfter(toks, k)?.head : null));
            if (subj && predHead && subj.lemma !== predHead.lemma && !CATEGORY_NOUNS.has(predHead.lemma) && subj.tag !== 'PRON') {
                const ts = lexicon.nounType(subj.lemma);
                const tp = lexicon.nounType(predHead.lemma);
                const typeClash = ts !== tp || (isAbstract(subj.lemma, lexicon) && isConcrete(predHead.lemma, lexicon));
                // both PERSON ("my father was a soldier") is literal categorization
                if (!(ts === 'PERSON' && tp === 'PERSON')) {
                    push({ kind: 'metaphor', anchor: predHead.lemma, rule: 'copula', target: subj.lemma, source: sourceFor(predHead.lemma, lexicon), confidence: typeClash ? 0.7 : 0.4 });
                }
            }
        }
        // (b) simile: like/as ... NOUN, when "like" is not a verb
        if ((t.lower === 'like' && t.tag === 'PREP') || (t.lower === 'as' && toks[i + 2]?.lower === 'as')) {
            const h = nounHeadAfter(toks, t.lower === 'as' ? i + 3 : i + 1);
            if (h) push({ kind: 'simile', anchor: h.head.lemma, rule: 'simile', source: sourceFor(h.head.lemma, lexicon), confidence: 0.6 });
        }
        // (c) adjective-noun selectional violation
        if (t.tag === 'MOD' && toks[i + 1] && toks[i + 1].tag === 'NOUN' && isAdjectival(t, lexicon)) {
            const v = selectionalViolation({ adj: t.lemma, noun: toks[i + 1].lemma }, { lexicon });
            if (v) push({ ...v, target: toks[i + 1].lemma, confidence: 0.5 });
            if (!v && /(ing|ed)$/.test(t.lower)) {
                const v2 = selectionalViolation({ verb: t.lemma, subj: toks[i + 1].lemma }, { lexicon });
                if (v2 && v2.kind === 'metaphor') push({ ...v2, target: toks[i + 1].lemma, confidence: 0.4 });
            }
        }
    }
    // (d) verb-argument selectional violations over extracted relations
    for (const r of rels) {
        if (r.pred === 'dobj' || r.pred === 'subj') {
            const v = selectionalViolation({ verb: r.head, [r.pred === 'dobj' ? 'obj' : 'subj']: r.arg }, { lexicon });
            if (v) push({ ...v, target: r.arg, confidence: 0.5 });
        } else if (PREP.has(r.pred) && lexicon.verbType(r.head) === 'physical' && isAbstract(r.arg, lexicon)) {
            push({ kind: 'metaphor', anchor: r.head, rule: 'physical-verb-abstract-pp', target: r.arg, source: sourceFor(r.head, lexicon), confidence: 0.4 });
        } else if ((r.pred === 'with' || r.pred === 'to') && COMMUNICATION_VERBS.has(r.head)) {
            const ty = lexicon.nounType(r.arg);
            if (ty && ty !== 'PERSON' && !lexicon.isAnimate(r.arg)) push({ kind: 'personification', anchor: r.arg, rule: 'addressee-inanimate', target: r.arg, source: null, confidence: 0.4 });
        }
    }
    return out;
}

// ---------------------------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------------------------
export const DEFAULT_REFERENTIAL_OPTIONS = Object.freeze({
    themes: true, entities: true, attributes: true, relations: true, figurative: true,
    dropAttributive: true,
});

/**
 * Run every enabled component on one text. A disabled component returns null, so a caller can tell
 * "switched off" from "found nothing" (an empty array).
 */
export function analyzeReferential(text, opts = {}) {
    const o = { ...DEFAULT_REFERENTIAL_OPTIONS, lexicon: HAND_LEXICON, ...opts };
    const tokens = analyzeTokens(text, o.lexicon);
    const base = { lexicon: o.lexicon, tokens };
    const ents = o.entities || o.relations ? extractEntities(text, { ...base, gazetteer: o.gazetteer }) : null;
    const relations = o.relations || o.figurative ? extractRelations(text, { ...base, named: ents?.named }) : null;
    return {
        lexicon: o.lexicon.name,
        themes: o.themes ? extractThemes(text, { ...base, dropAttributive: o.dropAttributive }) : null,
        named: o.entities ? ents.named : null,
        referents: o.entities ? ents.referents : null,
        attributes: o.attributes ? extractAttributes(text, base) : null,
        relations: o.relations ? relations : null,
        figurative: o.figurative ? detectFigurative(text, { ...base, relations }) : null,
    };
}

/**
 * How much of a brief's referential content a lyric mentions (lexical, after lemmatizing).
 * Each field is a share in [0,1], or null when the brief has nothing of that kind.
 * @param {string} lyrics
 * @param {{themes?: string[], named?: string[], referents?: string[]}} target lemma lists
 */
export function referentialCoverage(lyrics, { themes = [], named = [], referents = [] } = {}) {
    const have = textLemmas(lyrics);
    const low = String(lyrics).toLowerCase();
    const share = (xs, hit) => (xs.length ? xs.filter(hit).length / xs.length : null);
    return {
        themes: share(themes, (x) => have.has(x)),
        named: share(named, (x) => new RegExp(`\\b${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(low)),
        referents: share(referents, (x) => have.has(x)),
    };
}
