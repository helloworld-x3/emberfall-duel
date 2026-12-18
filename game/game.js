'use strict';
/* ============================================================
   Emberfall Duel — an original turn-based card battler.
   Pure vanilla JS, no dependencies, works offline from file://.

   You are the Ember Warden. Three rivals of the Ashen Court
   challenge you in turn; beat one to unlock the next. Spend
   ember energy to summon creatures and weave flame spells,
   trade blows on a five-wide battlefield, and bring the rival
   hero's health to zero.

   Keywords (original to this game):
     Guard — enemies must attack this creature first.
     Swift — can attack the turn it is summoned.
     Aegis — the first damage it takes is negated.
     Drain — damage it deals heals your hero.
   ============================================================ */

/* ---------------- deterministic-ish randomness ---------------- */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const urlParams = new URLSearchParams(window.location.search);
const shotMode = urlParams.get('shot');           // title | battle | victory | defeat
const shotSeed = parseInt(urlParams.get('seed') || '7', 10) || 7;
let rng = mulberry32(shotMode ? shotSeed * 2654435761 : (Date.now() % 2147483647));

function randInt(n) { return Math.floor(rng() * n); }
function pick(list) { return list[randInt(list.length)]; }
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    const tmp = list[i]; list[i] = list[j]; list[j] = tmp;
  }
  return list;
}
function sleep(ms) {
  if (shotMode) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/* ---------------- card catalogue (26 original cards) ----------------
   kind: 'minion' | 'spell'
   rarity: 'common' | 'rare' | 'epic' | 'legendary'
   keywords: subset of Guard / Swift / Aegis / Drain
   battlecry: automatic effect when a minion is summoned
   spell.target: 'any' | 'enemy-minion' | 'friendly-minion' |
                 'friendly-any' | 'none'
   spell.effect / battlecry.type drive the resolver below.       */

const CARD_DEFS = [
  // ---- creatures, cheap to mighty ----
  { id: 'ember-imp', name: 'Ember Imp', kind: 'minion', cost: 1, atk: 2, hp: 1,
    rarity: 'common', keywords: [], art: 'imp', hue: 18,
    text: 'A giggling spark with delusions of arson.' },
  { id: 'ash-pup', name: 'Ash Pup', kind: 'minion', cost: 1, atk: 1, hp: 2,
    rarity: 'common', keywords: ['Swift'], art: 'beast', hue: 28,
    text: '<b class="kw kw-swift">Swift</b>. It fetches burning sticks. Nobody taught it that.' },
  { id: 'cinder-sprite', name: 'Cinder Sprite', kind: 'minion', cost: 2, atk: 3, hp: 2,
    rarity: 'common', keywords: [], art: 'sprite', hue: 36,
    text: 'Dances on rooftops whenever the wind turns warm.' },
  { id: 'coal-golem', name: 'Coal Golem', kind: 'minion', cost: 2, atk: 1, hp: 5,
    rarity: 'common', keywords: ['Guard'], art: 'golem', hue: 12,
    text: '<b class="kw kw-guard">Guard</b>. Slow, patient, and very hard to move.' },
  { id: 'spark-adept', name: 'Spark Adept', kind: 'minion', cost: 2, atk: 2, hp: 2,
    rarity: 'rare', keywords: [], art: 'mage', hue: 44,
    battlecry: { type: 'ping-hero', amount: 1 },
    text: 'Battlecry: deal 1 damage to the enemy hero.' },
  { id: 'flame-lancer', name: 'Flame Lancer', kind: 'minion', cost: 3, atk: 4, hp: 2,
    rarity: 'rare', keywords: ['Swift'], art: 'lancer', hue: 8,
    text: '<b class="kw kw-swift">Swift</b>. The charge is the whole sermon.' },
  { id: 'hearth-keeper', name: 'Hearth Keeper', kind: 'minion', cost: 3, atk: 2, hp: 4,
    rarity: 'common', keywords: [], art: 'keeper', hue: 40,
    battlecry: { type: 'heal-hero', amount: 3 },
    text: 'Battlecry: restore 3 health to your hero.' },
  { id: 'glass-fox', name: 'Glass Fox', kind: 'minion', cost: 3, atk: 3, hp: 2,
    rarity: 'common', keywords: ['Aegis'], art: 'fox', hue: 200,
    text: '<b class="kw kw-aegis">Aegis</b>. Blown in a kiln that remembers winter.' },
  { id: 'obsidian-warden', name: 'Obsidian Warden', kind: 'minion', cost: 3, atk: 2, hp: 6,
    rarity: 'rare', keywords: ['Guard'], art: 'warden', hue: 260,
    text: '<b class="kw kw-guard">Guard</b>. Volcanic glass, sworn to the doorway.' },
  { id: 'pyre-hound', name: 'Pyre Hound', kind: 'minion', cost: 4, atk: 4, hp: 3,
    rarity: 'rare', keywords: ['Drain'], art: 'hound', hue: 350,
    text: '<b class="kw kw-drain">Drain</b>. It brings the warmth back to you.' },
  { id: 'magma-brute', name: 'Magma Brute', kind: 'minion', cost: 4, atk: 5, hp: 4,
    rarity: 'common', keywords: [], art: 'brute', hue: 16,
    text: 'Diplomacy, at five hundred degrees.' },
  { id: 'veil-dancer', name: 'Veil Dancer', kind: 'minion', cost: 4, atk: 3, hp: 5,
    rarity: 'rare', keywords: ['Aegis'], art: 'dancer', hue: 290,
    text: '<b class="kw kw-aegis">Aegis</b>. The first blow finds only smoke.' },
  { id: 'rune-smith', name: 'Rune Smith', kind: 'minion', cost: 4, atk: 3, hp: 4,
    rarity: 'epic', keywords: [], art: 'smith', hue: 32,
    battlecry: { type: 'buff-random', atk: 1, hp: 1 },
    text: 'Battlecry: give a random friendly creature +1/+1.' },
  { id: 'ashwing', name: 'Ashwing Roc', kind: 'minion', cost: 5, atk: 5, hp: 4,
    rarity: 'epic', keywords: ['Swift'], art: 'roc', hue: 24,
    text: '<b class="kw kw-swift">Swift</b>. Its shadow arrives before the heat.' },
  { id: 'bell-ringer', name: 'Bell Ringer', kind: 'minion', cost: 5, atk: 4, hp: 6,
    rarity: 'rare', keywords: [], art: 'bell', hue: 48,
    battlecry: { type: 'draw', amount: 1 },
    text: 'Battlecry: draw a card. The toll is one memory.' },
  { id: 'furnace-titan', name: 'Furnace Titan', kind: 'minion', cost: 6, atk: 6, hp: 7,
    rarity: 'epic', keywords: ['Guard'], art: 'titan', hue: 14,
    text: '<b class="kw kw-guard">Guard</b>. The forge learned to walk, then to refuse.' },
  { id: 'phoenix-herald', name: 'Phoenix Herald', kind: 'minion', cost: 6, atk: 5, hp: 5,
    rarity: 'epic', keywords: [], art: 'phoenix', hue: 30,
    battlecry: { type: 'summon', card: 'ash-pup', count: 1 },
    text: 'Battlecry: summon an Ash Pup.' },
  { id: 'cinderwyrm', name: 'Cinderwyrm', kind: 'minion', cost: 8, atk: 8, hp: 8,
    rarity: 'legendary', keywords: ['Aegis'], art: 'wyrm', hue: 4,
    battlecry: { type: 'ping-hero', amount: 3 },
    text: '<b class="kw kw-aegis">Aegis</b>. Battlecry: deal 3 damage to the enemy hero.' },

  // ---- spells ----
  { id: 'ember-bolt', name: 'Ember Bolt', kind: 'spell', cost: 1, rarity: 'common',
    keywords: [], art: 'bolt', hue: 22, target: 'any',
    effect: { type: 'damage', amount: 2 },
    text: 'Deal 2 damage to any target.' },
  { id: 'ash-shield', name: 'Ashen Aegis', kind: 'spell', cost: 1, rarity: 'common',
    keywords: [], art: 'shield', hue: 210, target: 'friendly-minion',
    effect: { type: 'grant-aegis', hp: 2 },
    text: 'Give a friendly creature <b class="kw kw-aegis">Aegis</b> and +0/+2.' },
  { id: 'mend-flame', name: 'Mending Flame', kind: 'spell', cost: 2, rarity: 'common',
    keywords: [], art: 'mend', hue: 90, target: 'friendly-any',
    effect: { type: 'heal', amount: 6 },
    text: 'Restore 6 health to a friendly character.' },
  { id: 'forge-blessing', name: 'Forge Blessing', kind: 'spell', cost: 2, rarity: 'rare',
    keywords: [], art: 'hammer', hue: 42, target: 'friendly-minion',
    effect: { type: 'buff', atk: 2, hp: 2 },
    text: 'Give a friendly creature +2/+2.' },
  { id: 'kindle-mind', name: 'Kindle the Mind', kind: 'spell', cost: 3, rarity: 'rare',
    keywords: [], art: 'book', hue: 250, target: 'none',
    effect: { type: 'draw', amount: 2 },
    text: 'Draw 2 cards. Ideas burn brightest.' },
  { id: 'rekindle', name: 'Rekindle', kind: 'spell', cost: 3, rarity: 'common',
    keywords: [], art: 'sparks', hue: 34, target: 'none',
    effect: { type: 'summon', card: 'ash-pup', count: 2 },
    text: 'Summon two Ash Pups.' },
  { id: 'searing-wave', name: 'Searing Wave', kind: 'spell', cost: 4, rarity: 'epic',
    keywords: [], art: 'wave', hue: 18, target: 'none',
    effect: { type: 'damage-all-enemy-minions', amount: 2 },
    text: 'Deal 2 damage to all enemy creatures.' },
  { id: 'skyfall-ember', name: 'Skyfall Ember', kind: 'spell', cost: 6, rarity: 'epic',
    keywords: [], art: 'meteor', hue: 10, target: 'any',
    effect: { type: 'damage', amount: 5 },
    text: 'Deal 5 damage to any target. Look up.' },
];

const DEF_BY_ID = {};
for (const def of CARD_DEFS) DEF_BY_ID[def.id] = def;

/* ---------------- the three rivals ----------------
   Deck recipes are [cardId, copies] pairs. Later rivals run
   heavier curves, more removal, and play noticeably sharper. */

const OPPONENTS = [
  {
    name: 'Pippa Ashwhisker', title: 'Novice of the Ashen Court', hp: 24,
    portrait: 'sprite', hue: 36, skill: 0,
    desc: 'A cheerful apprentice whose deck is all sparks and enthusiasm. A gentle first duel to learn the ropes.',
    deck: [
      ['ember-imp', 3], ['ash-pup', 3], ['cinder-sprite', 3], ['coal-golem', 2],
      ['spark-adept', 2], ['hearth-keeper', 2], ['glass-fox', 2], ['magma-brute', 2],
      ['ember-bolt', 2], ['mend-flame', 2], ['rekindle', 2], ['forge-blessing', 1],
      ['pyre-hound', 2], ['bell-ringer', 1], ['ash-shield', 1],
    ],
  },
  {
    name: 'Ser Corvin Hale', title: 'Cinder Knight', hp: 28,
    portrait: 'lancer', hue: 8, skill: 1,
    desc: 'A disciplined knight who trades creatures efficiently and punishes an empty board. Guard your health.',
    deck: [
      ['ash-pup', 2], ['cinder-sprite', 2], ['coal-golem', 2], ['spark-adept', 2],
      ['flame-lancer', 3], ['obsidian-warden', 2], ['pyre-hound', 2], ['magma-brute', 3],
      ['veil-dancer', 2], ['rune-smith', 2], ['ashwing', 2], ['ember-bolt', 2],
      ['forge-blessing', 2], ['kindle-mind', 1], ['searing-wave', 1],
    ],
  },
  {
    name: 'Maelis Pyreheart', title: 'Sovereign of the Last Furnace', hp: 34,
    portrait: 'wyrm', hue: 4, skill: 2,
    desc: 'The sovereign herself. Aegis walls, sweeping flame, and a wyrm in the wings. Bring your best curve.',
    deck: [
      ['ember-imp', 2], ['coal-golem', 2], ['spark-adept', 2], ['flame-lancer', 2],
      ['glass-fox', 1], ['obsidian-warden', 2], ['pyre-hound', 2], ['veil-dancer', 2],
      ['rune-smith', 2], ['ashwing', 2], ['bell-ringer', 1], ['furnace-titan', 2],
      ['phoenix-herald', 1], ['cinderwyrm', 1], ['ember-bolt', 2], ['searing-wave', 2],
      ['skyfall-ember', 1], ['kindle-mind', 1],
    ],
  },
];

const PLAYER_DECK = [
  ['ember-imp', 1], ['ash-pup', 2], ['cinder-sprite', 2], ['coal-golem', 1],
  ['spark-adept', 1], ['flame-lancer', 2], ['hearth-keeper', 1], ['glass-fox', 1],
  ['obsidian-warden', 1], ['pyre-hound', 2], ['magma-brute', 1], ['veil-dancer', 1],
  ['rune-smith', 1], ['ashwing', 1], ['bell-ringer', 1], ['furnace-titan', 1],
  ['phoenix-herald', 1], ['cinderwyrm', 1], ['ember-bolt', 2], ['ash-shield', 1],
  ['forge-blessing', 1], ['kindle-mind', 1], ['rekindle', 1],
  ['searing-wave', 1], ['skyfall-ember', 1],
];

const BOARD_LIMIT = 5;
const HAND_LIMIT = 10;
const ENERGY_CAP = 10;

/* ---------------- original SVG card art ----------------
   Every card face is drawn from a small set of geometric motifs
   tinted by the card's hue — no external images anywhere.     */

function artSvg(def) {
  const h = def.hue;
  const sky1 = 'hsl(' + h + ', 48%, 16%)';
  const sky2 = 'hsl(' + ((h + 10) % 360) + ', 54%, 27%)';
  const glow = 'hsl(' + h + ', 95%, 62%)';
  const pale = 'hsl(' + h + ', 90%, 82%)';
  const dark = 'hsl(' + h + ', 45%, 12%)';
  const gid = 'g' + def.id.replace(/[^a-z]/g, '');
  let motif = '';

  switch (def.art) {
    case 'imp':
    case 'sprite':
      motif =
        '<circle cx="60" cy="34" r="17" fill="' + glow + '"/>' +
        '<path d="M46 22 L38 8 L54 16 Z" fill="' + pale + '"/>' +
        '<path d="M74 22 L82 8 L66 16 Z" fill="' + pale + '"/>' +
        '<circle cx="54" cy="32" r="3" fill="' + dark + '"/>' +
        '<circle cx="66" cy="32" r="3" fill="' + dark + '"/>' +
        '<path d="M52 42 Q60 48 68 42" stroke="' + dark + '" stroke-width="3" fill="none" stroke-linecap="round"/>' +
        '<path d="M60 8 C64 16 70 18 70 26 a10 10 0 1 1 -20 0 C50 18 56 16 60 8Z" fill="' + pale + '" opacity="0.85"/>';
      break;
    case 'beast':
    case 'hound':
    case 'fox':
      motif =
        '<path d="M28 44 Q24 26 42 22 L50 12 L56 22 Q78 20 88 34 L98 40 L88 46 Q90 58 76 60 L44 60 Q30 58 28 44Z" fill="' + glow + '"/>' +
        '<path d="M28 44 Q12 40 10 26 Q24 30 32 38Z" fill="' + pale + '"/>' +
        '<circle cx="80" cy="36" r="3.2" fill="' + dark + '"/>' +
        '<path d="M44 60 L42 68 M72 60 L74 68" stroke="' + glow + '" stroke-width="6" stroke-linecap="round"/>' +
        '<path d="M52 14 C55 20 59 21 59 26 a6 6 0 1 1 -12 0 C47 21 50 20 52 14Z" fill="' + pale + '"/>';
      break;
    case 'golem':
    case 'brute':
    case 'titan':
      motif =
        '<path d="M38 68 L34 34 Q36 16 60 14 Q84 16 86 34 L82 68 Z" fill="' + glow + '"/>' +
        '<path d="M34 40 L16 52 L24 64 L36 54Z" fill="' + pale + '" opacity="0.8"/>' +
        '<path d="M86 40 L104 52 L96 64 L84 54Z" fill="' + pale + '" opacity="0.8"/>' +
        '<rect x="47" y="30" width="8" height="5" rx="2" fill="' + dark + '"/>' +
        '<rect x="65" y="30" width="8" height="5" rx="2" fill="' + dark + '"/>' +
        '<path d="M60 44 L52 58 L68 58Z" fill="' + pale + '"/>' +
        '<path d="M44 20 L54 30 M76 20 L66 30" stroke="' + dark + '" stroke-width="3" opacity="0.5"/>';
      break;
    case 'mage':
    case 'keeper':
    case 'smith':
      motif =
        '<path d="M60 10 L76 34 L44 34Z" fill="' + glow + '"/>' +
        '<rect x="40" y="34" width="40" height="5" rx="2.5" fill="' + pale + '"/>' +
        '<circle cx="60" cy="48" r="11" fill="' + pale + '"/>' +
        '<path d="M42 72 Q46 58 60 58 Q74 58 78 72Z" fill="' + glow + '"/>' +
        '<path d="M84 66 L92 30" stroke="' + pale + '" stroke-width="4" stroke-linecap="round"/>' +
        '<circle cx="93" cy="26" r="6" fill="' + glow + '"/>' +
        '<circle cx="60" cy="46" r="2.4" fill="' + dark + '"/>';
      break;
    case 'lancer':
    case 'warden':
      motif =
        '<path d="M60 8 L84 20 L80 48 Q78 64 60 72 Q42 64 40 48 L36 20Z" fill="' + glow + '"/>' +
        '<path d="M60 16 L76 25 L73 47 Q71 58 60 64 Q49 58 47 47 L44 25Z" fill="' + dark + '" opacity="0.35"/>' +
        '<path d="M60 24 L66 40 L60 56 L54 40Z" fill="' + pale + '"/>' +
        '<path d="M96 66 L74 14" stroke="' + pale + '" stroke-width="4" stroke-linecap="round"/>' +
        '<path d="M74 14 L84 22 L70 24Z" fill="' + pale + '"/>';
      break;
    case 'dancer':
      motif =
        '<circle cx="60" cy="20" r="9" fill="' + pale + '"/>' +
        '<path d="M60 30 Q44 44 34 70 Q60 60 86 70 Q76 44 60 30Z" fill="' + glow + '"/>' +
        '<path d="M46 38 Q28 34 20 20 M74 38 Q92 34 100 20" stroke="' + pale + '" stroke-width="5" fill="none" stroke-linecap="round"/>' +
        '<path d="M38 62 Q60 52 82 62" stroke="' + pale + '" stroke-width="3" fill="none" opacity="0.7"/>';
      break;
    case 'roc':
    case 'phoenix':
      motif =
        '<path d="M60 40 Q30 12 8 22 Q26 34 24 48 Q42 40 54 50Z" fill="' + glow + '"/>' +
        '<path d="M60 40 Q90 12 112 22 Q94 34 96 48 Q78 40 66 50Z" fill="' + glow + '"/>' +
        '<ellipse cx="60" cy="50" rx="10" ry="16" fill="' + pale + '"/>' +
        '<circle cx="60" cy="32" r="7" fill="' + pale + '"/>' +
        '<path d="M66 32 L76 36 L66 39Z" fill="' + glow + '"/>' +
        '<path d="M52 64 Q48 76 40 80 M60 66 L60 80 M68 64 Q72 76 80 80" stroke="' + glow + '" stroke-width="4" fill="none" stroke-linecap="round"/>';
      break;
    case 'bell':
      motif =
        '<path d="M60 14 Q82 20 82 44 L88 60 L32 60 L38 44 Q38 20 60 14Z" fill="' + glow + '"/>' +
        '<rect x="28" y="60" width="64" height="6" rx="3" fill="' + pale + '"/>' +
        '<circle cx="60" cy="73" r="6" fill="' + pale + '"/>' +
        '<path d="M46 30 Q44 44 48 54" stroke="' + pale + '" stroke-width="4" fill="none" opacity="0.65" stroke-linecap="round"/>' +
        '<circle cx="60" cy="10" r="4" fill="' + pale + '"/>';
      break;
    case 'wyrm':
      motif =
        '<path d="M22 66 Q30 34 58 30 Q92 26 96 44 Q98 58 82 60 Q96 66 88 76 L30 76 Q18 74 22 66Z" fill="' + glow + '"/>' +
        '<path d="M84 34 L104 22 L98 42Z" fill="' + pale + '"/>' +
        '<path d="M40 36 L34 20 L50 30Z" fill="' + pale + '"/>' +
        '<circle cx="86" cy="42" r="3.4" fill="' + dark + '"/>' +
        '<path d="M92 52 Q100 54 104 50" stroke="' + dark + '" stroke-width="3" fill="none" stroke-linecap="round"/>' +
        '<path d="M38 62 Q60 54 82 62" stroke="' + pale + '" stroke-width="3" fill="none" opacity="0.7"/>';
      break;
    case 'bolt':
    case 'meteor':
      motif =
        '<path d="M68 6 L38 46 L56 46 L44 78 L86 34 L66 34Z" fill="' + glow + '"/>' +
        '<circle cx="30" cy="20" r="3" fill="' + pale + '"/>' +
        '<circle cx="94" cy="58" r="3.4" fill="' + pale + '"/>' +
        '<circle cx="88" cy="16" r="2.4" fill="' + pale + '"/>';
      break;
    case 'shield':
      motif =
        '<path d="M60 8 L88 18 L84 46 Q82 64 60 74 Q38 64 36 46 L32 18Z" fill="' + glow + '"/>' +
        '<path d="M60 18 L78 25 L75 45 Q73 57 60 64 Q47 57 45 45 L42 25Z" fill="' + pale + '" opacity="0.85"/>' +
        '<path d="M60 30 C64 38 69 41 69 48 a9 9 0 1 1 -18 0 C51 41 56 38 60 30Z" fill="' + glow + '"/>';
      break;
    case 'mend':
      motif =
        '<path d="M60 12 C70 28 84 36 84 52 a24 24 0 1 1 -48 0 C36 36 50 28 60 12Z" fill="' + glow + '"/>' +
        '<path d="M54 40 h12 v8 h8 v12 h-8 v8 h-12 v-8 h-8 v-12 h8Z" fill="' + pale + '"/>';
      break;
    case 'hammer':
      motif =
        '<g transform="rotate(-28 60 42)">' +
        '<rect x="34" y="14" width="52" height="21" rx="5" fill="' + glow + '"/>' +
        '<rect x="34" y="14" width="10" height="21" fill="' + pale + '" opacity="0.75"/>' +
        '<rect x="55" y="33" width="10" height="44" rx="4" fill="' + pale + '"/>' +
        '</g>' +
        '<path d="M28 74 L92 74" stroke="' + glow + '" stroke-width="4" stroke-linecap="round" opacity="0.7"/>' +
        '<circle cx="90" cy="62" r="3" fill="' + pale + '"/>' +
        '<circle cx="98" cy="52" r="2.2" fill="' + glow + '"/>';
      break;
    case 'book':
      motif =
        '<path d="M60 22 Q44 12 26 16 L26 66 Q44 62 60 70 Q76 62 94 66 L94 16 Q76 12 60 22Z" fill="' + glow + '"/>' +
        '<path d="M60 22 L60 70" stroke="' + dark + '" stroke-width="3" opacity="0.55"/>' +
        '<path d="M34 28 Q46 25 54 29 M34 40 Q46 37 54 41 M66 29 Q74 25 86 28 M66 41 Q74 37 86 40" stroke="' + pale + '" stroke-width="3" fill="none" opacity="0.8"/>' +
        '<path d="M60 4 C63 10 67 11 67 16 a7 7 0 1 1 -14 0 C53 11 57 10 60 4Z" fill="' + pale + '"/>';
      break;
    case 'sparks':
    case 'wave':
      motif =
        '<path d="M8 58 Q28 34 48 52 Q66 68 84 48 Q98 34 112 44 L112 80 L8 80Z" fill="' + glow + '"/>' +
        '<path d="M8 68 Q30 50 52 64 Q74 78 96 60 L112 54 L112 80 L8 80Z" fill="' + pale + '" opacity="0.55"/>' +
        '<circle cx="34" cy="26" r="4" fill="' + pale + '"/>' +
        '<circle cx="62" cy="16" r="3" fill="' + glow + '"/>' +
        '<circle cx="88" cy="28" r="4.4" fill="' + pale + '"/>';
      break;
    default:
      motif =
        '<path d="M60 10 C70 28 84 36 84 52 a24 24 0 1 1 -48 0 C36 36 50 28 60 10Z" fill="' + glow + '"/>' +
        '<path d="M60 34 C65 43 70 46 70 53 a10 10 0 1 1 -20 0 C50 46 55 43 60 34Z" fill="' + pale + '"/>';
  }

  return '<svg viewBox="0 0 120 84" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
    '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="' + sky2 + '"/><stop offset="1" stop-color="' + sky1 + '"/>' +
    '</linearGradient></defs>' +
    '<rect width="120" height="84" fill="url(#' + gid + ')"/>' +
    '<circle cx="18" cy="14" r="1.8" fill="' + pale + '" opacity="0.8"/>' +
    '<circle cx="104" cy="10" r="1.5" fill="' + pale + '" opacity="0.7"/>' +
    '<circle cx="96" cy="70" r="1.8" fill="' + pale + '" opacity="0.6"/>' +
    '<ellipse cx="60" cy="80" rx="46" ry="7" fill="rgba(0,0,0,0.35)"/>' +
    motif + '</svg>';
}

function portraitSvg(artKey, hue) {
  return artSvg({ id: 'portrait-' + artKey + '-' + hue, art: artKey, hue: hue });
}

/* ---------------- synthesized sound (WebAudio) ---------------- */

const Sound = {
  ctx: null,
  muted: false,
  ensure() {
    if (this.ctx || shotMode) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC(); } catch (err) { this.ctx = null; }
  },
  tone(freq, dur, type, gain, slideTo, delay) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    amp.gain.setValueAtTime(gain || 0.12, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(amp).connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  },
  noise(dur, gain, delay) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(gain || 0.1, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    src.connect(filter).connect(amp).connect(this.ctx.destination);
    src.start(t0);
  },
  play(name) {
    this.ensure();
    if (!this.ctx || this.muted) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    switch (name) {
      case 'draw': this.noise(0.09, 0.05); this.tone(620, 0.09, 'triangle', 0.05, 880); break;
      case 'play-card': this.noise(0.12, 0.09); this.tone(300, 0.16, 'triangle', 0.1, 520); break;
      case 'summon': this.tone(196, 0.28, 'sawtooth', 0.06, 392); this.noise(0.2, 0.06); break;
      case 'spell': this.tone(880, 0.3, 'sine', 0.09, 1560); this.tone(1320, 0.34, 'sine', 0.05, 1980, 0.06); break;
      case 'attack': this.noise(0.16, 0.14); this.tone(160, 0.18, 'square', 0.07, 70); break;
      case 'hurt': this.tone(220, 0.2, 'sawtooth', 0.09, 110); break;
      case 'heal': this.tone(523, 0.22, 'sine', 0.08); this.tone(784, 0.3, 'sine', 0.08, null, 0.1); break;
      case 'death': this.tone(330, 0.4, 'triangle', 0.1, 82); this.noise(0.3, 0.08); break;
      case 'aegis': this.tone(1180, 0.22, 'sine', 0.09, 1760); break;
      case 'error': this.tone(180, 0.16, 'square', 0.06, 140); break;
      case 'turn': this.tone(440, 0.14, 'triangle', 0.08); this.tone(660, 0.18, 'triangle', 0.08, null, 0.09); break;
      case 'victory':
        [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.42, 'triangle', 0.11, null, i * 0.14));
        break;
      case 'defeat':
        [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.46, 'triangle', 0.1, null, i * 0.17));
        break;
      default: break;
    }
  },
};

/* ---------------- game state ---------------- */

let uidCounter = 1;

const G = {
  screen: 'title',          // 'title' | 'game'
  opponentIndex: 0,         // chosen on the title screen
  unlocked: 0,              // highest opponent index available
  beaten: [false, false, false],
  turn: 0,
  active: 'player',         // whose turn it is
  player: null,
  enemy: null,
  selectedAttacker: null,   // uid of a friendly creature ready to strike
  pendingCard: null,        // uid of a hand spell awaiting a target
  previewUid: null,         // card shown in the sidebar preview
  previewDefId: null,
  log: [],
  stats: null,
  over: false,
  winner: null,
  busy: false,              // true while animations / AI resolve
  justSummoned: new Set(),
};

function freshStats() {
  return {
    turns: 0, cardsPlayed: 0, damageDealt: 0, damageTaken: 0,
    creaturesSummoned: 0, creaturesSlain: 0, spellsCast: 0, healingDone: 0,
  };
}

function makeSide(name, title, hp, portrait, hue, deckRecipe) {
  const deck = [];
  for (const [cardId, copies] of deckRecipe) {
    for (let i = 0; i < copies; i++) deck.push(makeInstance(cardId));
  }
  shuffle(deck);
  return {
    name, title, portrait, hue,
    hp, maxHp: hp,
    energy: 0, maxEnergy: 0,
    deck, hand: [], board: [], discard: [],
    fatigue: 0,
  };
}

function makeInstance(cardId) {
  const def = DEF_BY_ID[cardId];
  return {
    uid: uidCounter++,
    defId: cardId,
    atk: def.atk || 0,
    hp: def.hp || 0,
    maxHp: def.hp || 0,
    keywords: (def.keywords || []).slice(),
    aegisUp: (def.keywords || []).includes('Aegis'),
    canAttack: false,
    attacksLeft: 0,
  };
}

function defOf(inst) { return DEF_BY_ID[inst.defId]; }
function otherSide(side) { return side === G.player ? G.enemy : G.player; }
function sideKey(side) { return side === G.player ? 'player' : 'enemy'; }
function findOnBoard(uid) {
  for (const side of [G.player, G.enemy]) {
    const found = side.board.find((m) => m.uid === uid);
    if (found) return { side, minion: found };
  }
  return null;
}
function hasKeyword(minion, kw) { return minion.keywords.includes(kw); }
function guardsOf(side) { return side.board.filter((m) => hasKeyword(m, 'Guard')); }

/* ---------------- persistence (unlock progress) ---------------- */

function loadProgress() {
  try {
    const raw = window.localStorage.getItem('emberfall-duel-progress');
    if (!raw) return;
    const data = JSON.parse(raw);
    if (typeof data.unlocked === 'number') G.unlocked = clamp(data.unlocked, 0, OPPONENTS.length - 1);
    if (Array.isArray(data.beaten)) {
      G.beaten = OPPONENTS.map((_, i) => Boolean(data.beaten[i]));
    }
  } catch (err) { /* storage unavailable: progress simply will not persist */ }
}

function saveProgress() {
  try {
    window.localStorage.setItem('emberfall-duel-progress', JSON.stringify({
      unlocked: G.unlocked, beaten: G.beaten,
    }));
  } catch (err) { /* ignore */ }
}

/* ---------------- log, toast, floating text ---------------- */

function addLog(text, cls) {
  G.log.push({ text, cls: cls || '' });
  if (G.log.length > 90) G.log.splice(0, G.log.length - 90);
  renderLog();
}

let toastTimer = null;
function toast(message) {
  document.querySelectorAll('.toast').forEach((el) => el.remove());
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  document.body.appendChild(el);
  Sound.play('error');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2400);
}

function floatText(anchorEl, text, cls) {
  if (!anchorEl || shotMode) return;
  const rect = anchorEl.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = 'float-text ' + (cls || 'float-damage');
  el.textContent = text;
  el.style.left = (rect.left + rect.width / 2) + 'px';
  el.style.top = (rect.top + rect.height / 3) + 'px';
  document.getElementById('fx-layer').appendChild(el);
  setTimeout(() => el.remove(), 1150);
}

function elementForMinion(uid) {
  return document.querySelector('[data-minion-uid="' + uid + '"]');
}
function elementForHero(side) {
  return document.querySelector('[data-hero="' + sideKey(side) + '"]');
}

/* ---------------- core rules ---------------- */

function drawCards(side, count, quiet) {
  for (let i = 0; i < count; i++) {
    if (G.over) return;
    if (side.deck.length === 0) {
      side.fatigue += 1;
      addLog(side.name + ' has no cards left — fatigue scorches for ' + side.fatigue + '!',
        side === G.player ? 'log-enemy' : 'log-player');
      damageHero(side, side.fatigue, 'fatigue');
      continue;
    }
    const card = side.deck.pop();
    if (side.hand.length >= HAND_LIMIT) {
      side.discard.push(card);
      addLog(side.name + "'s hand is full — " + defOf(card).name + ' burns away.', 'log-system');
    } else {
      side.hand.push(card);
      if (side === G.player && !quiet) Sound.play('draw');
    }
  }
}

function damageHero(side, amount, source) {
  if (amount <= 0 || G.over) return 0;
  side.hp -= amount;
  if (side === G.enemy) G.stats.damageDealt += amount;
  else G.stats.damageTaken += amount;
  floatText(elementForHero(side), '-' + amount + ' ♥', 'float-damage');
  if (source !== 'fatigue') Sound.play('hurt');
  checkGameOver();
  return amount;
}

function healHero(side, amount) {
  const healed = Math.min(amount, side.maxHp - side.hp);
  if (healed <= 0) return 0;
  side.hp += healed;
  if (side === G.player) G.stats.healingDone += healed;
  floatText(elementForHero(side), '+' + healed + ' ♥', 'float-heal');
  Sound.play('heal');
  return healed;
}

/* Returns the damage actually dealt (0 if an Aegis absorbed it). */
function damageMinion(ownerSide, minion, amount) {
  if (amount <= 0) return 0;
  if (minion.aegisUp) {
    minion.aegisUp = false;
    floatText(elementForMinion(minion.uid), 'Aegis!', 'float-info');
    addLog(defOf(minion).name + "'s Aegis absorbs the blow.", 'log-system');
    Sound.play('aegis');
    return 0;
  }
  minion.hp -= amount;
  floatText(elementForMinion(minion.uid), '-' + amount, 'float-damage');
  return amount;
}

function healMinion(minion, amount) {
  const healed = Math.min(amount, minion.maxHp - minion.hp);
  if (healed <= 0) return 0;
  minion.hp += healed;
  floatText(elementForMinion(minion.uid), '+' + healed + ' ♥', 'float-heal');
  Sound.play('heal');
  return healed;
}

function buffMinion(minion, atk, hp) {
  minion.atk += atk;
  minion.hp += hp;
  minion.maxHp += hp;
  floatText(elementForMinion(minion.uid),
    (atk >= 0 ? '+' : '') + atk + '/+' + hp, 'float-buff');
}

/* Remove dead creatures, crediting kills. Returns true if any died. */
function sweepDeaths() {
  let anyDied = false;
  for (const side of [G.player, G.enemy]) {
    const dead = side.board.filter((m) => m.hp <= 0);
    if (dead.length === 0) continue;
    anyDied = true;
    for (const minion of dead) {
      const el = elementForMinion(minion.uid);
      if (el && !shotMode) el.classList.add('dying');
      addLog(defOf(minion).name + ' crumbles to ash.',
        side === G.enemy ? 'log-player' : 'log-enemy');
      if (side === G.enemy) G.stats.creaturesSlain += 1;
      side.discard.push(minion);
    }
    side.board = side.board.filter((m) => m.hp > 0);
    Sound.play('death');
  }
  return anyDied;
}

function summonMinion(side, cardId) {
  if (side.board.length >= BOARD_LIMIT) return null;
  const minion = makeInstance(cardId);
  minion.canAttack = hasKeyword(minion, 'Swift');
  minion.attacksLeft = minion.canAttack ? 1 : 0;
  side.board.push(minion);
  G.justSummoned.add(minion.uid);
  if (side === G.player) G.stats.creaturesSummoned += 1;
  return minion;
}

function resolveBattlecry(side, minion) {
  const bc = defOf(minion).battlecry;
  if (!bc) return;
  const foe = otherSide(side);
  switch (bc.type) {
    case 'ping-hero':
      addLog(defOf(minion).name + ' spits an ember at ' + foe.name + ' for ' + bc.amount + '.',
        side === G.player ? 'log-player' : 'log-enemy');
      damageHero(foe, bc.amount, 'battlecry');
      break;
    case 'heal-hero': {
      const healed = healHero(side, bc.amount);
      addLog(defOf(minion).name + ' tends the hearth' +
        (healed > 0 ? ', restoring ' + healed + ' health.' : '.'),
        side === G.player ? 'log-player' : 'log-enemy');
      break;
    }
    case 'draw':
      addLog(defOf(minion).name + ' tolls — ' + side.name + ' draws a card.',
        side === G.player ? 'log-player' : 'log-enemy');
      drawCards(side, bc.amount);
      break;
    case 'buff-random': {
      const allies = side.board.filter((m) => m.uid !== minion.uid);
      if (allies.length > 0) {
        const target = pick(allies);
        buffMinion(target, bc.atk, bc.hp);
        addLog(defOf(minion).name + ' reforges ' + defOf(target).name +
          ' (+' + bc.atk + '/+' + bc.hp + ').',
          side === G.player ? 'log-player' : 'log-enemy');
      }
      break;
    }
    case 'summon': {
      const pup = summonMinion(side, bc.card);
      if (pup) {
        addLog(defOf(minion).name + ' calls forth an ' + defOf(pup).name + '.',
          side === G.player ? 'log-player' : 'log-enemy');
      }
      break;
    }
    default: break;
  }
}

/* target: { kind:'hero', side } | { kind:'minion', side, minion } | null */
function resolveSpell(side, def, target) {
  const foe = otherSide(side);
  const eff = def.effect;
  switch (eff.type) {
    case 'damage':
      if (target && target.kind === 'hero') {
        addLog(def.name + ' strikes ' + target.side.name + ' for ' + eff.amount + '.',
          side === G.player ? 'log-player' : 'log-enemy');
        damageHero(target.side, eff.amount, 'spell');
      } else if (target && target.kind === 'minion') {
        addLog(def.name + ' blasts ' + defOf(target.minion).name + ' for ' + eff.amount + '.',
          side === G.player ? 'log-player' : 'log-enemy');
        damageMinion(target.side, target.minion, eff.amount);
      }
      break;
    case 'heal':
      if (target && target.kind === 'hero') healHero(target.side, eff.amount);
      else if (target && target.kind === 'minion') healMinion(target.minion, eff.amount);
      addLog(def.name + ' restores health.', side === G.player ? 'log-player' : 'log-enemy');
      break;
    case 'buff':
      if (target && target.kind === 'minion') {
        buffMinion(target.minion, eff.atk, eff.hp);
        addLog(def.name + ' empowers ' + defOf(target.minion).name +
          ' (+' + eff.atk + '/+' + eff.hp + ').',
          side === G.player ? 'log-player' : 'log-enemy');
      }
      break;
    case 'grant-aegis':
      if (target && target.kind === 'minion') {
        if (!hasKeyword(target.minion, 'Aegis')) target.minion.keywords.push('Aegis');
        target.minion.aegisUp = true;
        buffMinion(target.minion, 0, eff.hp);
        addLog(def.name + ' wraps ' + defOf(target.minion).name + ' in ash and light.',
          side === G.player ? 'log-player' : 'log-enemy');
      }
      break;
    case 'draw':
      addLog(side.name + ' kindles new ideas and draws ' + eff.amount + ' cards.',
        side === G.player ? 'log-player' : 'log-enemy');
      drawCards(side, eff.amount);
      break;
    case 'summon': {
      let summoned = 0;
      for (let i = 0; i < eff.count; i++) {
        if (summonMinion(side, eff.card)) summoned += 1;
      }
      addLog(def.name + ' rekindles ' + summoned + ' Ash Pup' + (summoned === 1 ? '' : 's') + '.',
        side === G.player ? 'log-player' : 'log-enemy');
      break;
    }
    case 'damage-all-enemy-minions': {
      addLog(def.name + ' washes over the enemy ranks for ' + eff.amount + ' damage.',
        side === G.player ? 'log-player' : 'log-enemy');
      for (const minion of foe.board.slice()) damageMinion(foe, minion, eff.amount);
      break;
    }
    default: break;
  }
  sweepDeaths();
}

function checkGameOver() {
  if (G.over || !G.player || !G.enemy) return false;
  if (G.enemy.hp <= 0 && G.player.hp > 0) { endGame('player'); return true; }
  if (G.player.hp <= 0) { endGame('enemy'); return true; }
  return false;
}

function endGame(winner) {
  G.over = true;
  G.winner = winner;
  G.selectedAttacker = null;
  G.pendingCard = null;
  if (winner === 'player') {
    G.beaten[G.opponentIndex] = true;
    if (G.opponentIndex + 1 < OPPONENTS.length) {
      G.unlocked = Math.max(G.unlocked, G.opponentIndex + 1);
    }
    saveProgress();
    addLog('Victory! ' + G.enemy.name + ' bows to the Ember Warden.', 'log-system');
    Sound.play('victory');
  } else {
    addLog('Defeat. The embers dim… this time.', 'log-system');
    Sound.play('defeat');
  }
  renderAll();
  if (!shotMode) setTimeout(showResult, 650);
  else showResult();
}

/* ---------------- rendering ---------------- */

const $ = (sel) => document.querySelector(sel);

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function keywordBadges(minion) {
  let html = '';
  for (const kw of minion.keywords) {
    if (kw === 'Aegis' && !minion.aegisUp) continue;
    html += '<span class="badge badge-' + kw.toLowerCase() + '">' + kw + '</span>';
  }
  return html ? '<div class="badges">' + html + '</div>' : '';
}

/* One card face. opts: { context:'hand'|'board'|'preview', keyHint,
   extraClass, dataAttrs } — stats come from the instance when given,
   otherwise from the definition (preview of an unplayed card). */
function cardHtml(inst, opts) {
  const options = opts || {};
  const def = defOf(inst);
  const atk = inst.atk;
  const hp = inst.hp;
  const classes = ['card', 'rarity-' + def.rarity];
  if (def.kind === 'spell') classes.push('spell');
  if (options.extraClass) classes.push(options.extraClass);

  let statsHtml;
  if (def.kind === 'minion') {
    const atkBuffed = atk > def.atk ? ' buffed' : '';
    const hpClass = hp < inst.maxHp ? ' damaged' : (inst.maxHp > def.hp ? ' buffed' : '');
    statsHtml =
      '<div class="stats">' +
        '<span class="stat stat-atk' + atkBuffed + '" title="Attack">⚔ ' + atk + '</span>' +
        '<span class="stat stat-hp' + hpClass + '" title="Health">♥ ' + hp + '</span>' +
      '</div>';
  } else {
    statsHtml = '<div class="stats"><span class="spell-tag">✦ Spell ✦</span></div>';
  }

  const typeLine = def.kind === 'minion'
    ? def.rarity + ' creature'
    : def.rarity + ' spell';

  return '<article class="' + classes.join(' ') + '"' + (options.dataAttrs || '') +
      ' title="' + escapeHtml(def.name) + '">' +
    '<div class="cost" title="Energy cost"><span>' + def.cost + '</span></div>' +
    (options.context === 'board' ? keywordBadges(inst) : '') +
    '<div class="art">' + artSvg(def) + '</div>' +
    '<div class="card-name">' + escapeHtml(def.name) + '</div>' +
    '<div class="card-type">' + typeLine + '</div>' +
    '<div class="card-text">' + def.text + '</div>' +
    statsHtml +
    (options.keyHint ? '<span class="key-hint">' + options.keyHint + '</span>' : '') +
  '</article>';
}

function heroHtml(side, isEnemy) {
  const hurt = side.hp <= Math.ceil(side.maxHp / 3) ? ' hurt' : '';
  const targetable = isTargetableHero(side);
  const healTargetable = isHealTargetableHero(side);
  const cls = 'hero-card' + (isEnemy ? ' enemy' : '') +
    (targetable ? ' targetable' : '') + (healTargetable ? ' heal-targetable' : '');
  const energyLine = isEnemy
    ? '<div class="hero-energy-mini">Energy <b>' + side.energy + '/' + side.maxEnergy + '</b></div>'
    : '<div class="hero-energy-mini">Energy <b>' + side.energy + '/' + side.maxEnergy + '</b> · Deck <b>' +
      side.deck.length + '</b></div>';
  return '<div class="' + cls + '" data-hero="' + sideKey(side) + '" data-action="hero">' +
    '<div class="portrait">' + portraitSvg(side.portrait, side.hue) + '</div>' +
    '<div class="hero-meta">' +
      '<div class="hero-name">' + escapeHtml(side.name) + '</div>' +
      '<div class="hero-title">' + escapeHtml(side.title) + '</div>' +
      energyLine +
    '</div>' +
    '<div class="hero-hp' + hurt + '"><span class="hp-num">♥ ' + Math.max(0, side.hp) + '</span>' +
    '<span class="hp-label">Health</span></div>' +
  '</div>';
}

function renderHeroes() {
  if (!G.player) return;
  let backs = '';
  for (let i = 0; i < G.enemy.hand.length; i++) backs += '<span class="card-back"></span>';
  $('#enemy-hero-row').innerHTML = heroHtml(G.enemy, true) +
    '<div class="enemy-hand-backs"><span class="enemy-hand-label">Rival hand · ' +
    G.enemy.hand.length + '</span><div class="card-back-row">' + backs + '</div></div>';
  $('#player-hero-row').innerHTML = heroHtml(G.player, false);
}

function boardMinionClass(side, minion) {
  const classes = ['on-board'];
  if (G.justSummoned.has(minion.uid)) classes.push('just-summoned');
  if (side === G.player) {
    if (isPlayerTurn() && minion.canAttack && minion.attacksLeft > 0 && !G.pendingCard) {
      classes.push('can-attack');
    } else if (!minion.canAttack || minion.attacksLeft <= 0) {
      classes.push('exhausted');
    }
    if (G.selectedAttacker === minion.uid) classes.push('selected-attacker');
    if (isFriendlyTargetable(minion)) classes.push('friendly-targetable');
  } else {
    if (isEnemyTargetable(minion)) classes.push('targetable');
    if (!minion.canAttack || minion.attacksLeft <= 0) classes.push('exhausted');
  }
  return classes.join(' ');
}

function renderBoard() {
  if (!G.player) return;
  for (const [side, elId] of [[G.enemy, '#enemy-board'], [G.player, '#player-board']]) {
    let html = '';
    for (const minion of side.board) {
      html += cardHtml(minion, {
        context: 'board',
        extraClass: boardMinionClass(side, minion),
        dataAttrs: ' data-minion-uid="' + minion.uid + '" data-action="minion"',
      });
    }
    for (let i = side.board.length; i < BOARD_LIMIT; i++) {
      html += '<div class="board-slot" aria-hidden="true">✦</div>';
    }
    $(elId).innerHTML = html;
  }
  G.justSummoned.clear();
}

function renderHand() {
  if (!G.player) return;
  const handEl = $('#hand');
  if (G.player.hand.length === 0) {
    handEl.innerHTML = '<p class="hand-empty">Your hand is empty — the next draw may save you.</p>';
    return;
  }
  const n = G.player.hand.length;
  let html = '';
  G.player.hand.forEach((inst, i) => {
    const def = defOf(inst);
    const affordable = def.cost <= G.player.energy;
    const classes = [];
    if (isPlayerTurn() && affordable) classes.push('playable');
    if (!affordable) classes.push('unaffordable');
    if (G.pendingCard === inst.uid) classes.push('pending-spell');
    if (G.shotFocusUid === inst.uid) classes.push('shot-focus');
    const spread = n > 1 ? (i - (n - 1) / 2) : 0;
    const rotate = spread * Math.min(3.2, 16 / n);
    const lift = Math.abs(spread) * 3;
    html += cardHtml(inst, {
      context: 'hand',
      extraClass: classes.join(' '),
      keyHint: i < 9 ? String(i + 1) : '',
      dataAttrs: ' data-hand-uid="' + inst.uid + '" data-action="hand-card"' +
        ' style="transform: rotate(' + rotate.toFixed(2) + 'deg) translateY(' + lift + 'px); z-index:' + (i + 1) + '"',
    });
  });
  handEl.innerHTML = html;
}

function renderSidebar() {
  if (!G.player) return;
  let crystals = '';
  for (let i = 0; i < ENERGY_CAP; i++) {
    if (i < G.player.maxEnergy) {
      crystals += '<span class="crystal' + (i < G.player.energy ? ' full' : '') + '"></span>';
    }
  }
  $('#energy-crystals').innerHTML = crystals || '<span class="crystal"></span>';
  $('#energy-text').innerHTML = 'You have <b>' + G.player.energy + '</b> of <b>' +
    G.player.maxEnergy + '</b> ember energy this turn.';

  const endBtn = $('#end-turn-btn');
  const myTurn = isPlayerTurn();
  endBtn.disabled = !myTurn;
  endBtn.textContent = G.over ? 'Duel Over' : (myTurn ? 'End Turn ▸' : 'Rival is thinking…');
  endBtn.classList.toggle('ready', myTurn && !hasAnyPlay());
  $('#end-turn-hint').innerHTML = myTurn
    ? 'Press <kbd>E</kbd> to end your turn'
    : 'Wait for ' + escapeHtml(G.enemy.name) + '…';

  $('#piles').innerHTML =
    '<div class="pile"><div class="pile-num">' + G.player.deck.length + '</div>' +
      '<div class="pile-label">Your deck</div></div>' +
    '<div class="pile"><div class="pile-num">' + G.player.discard.length + '</div>' +
      '<div class="pile-label">Your discard</div></div>' +
    '<div class="pile enemy-pile"><div class="pile-num">' + G.enemy.deck.length + '</div>' +
      '<div class="pile-label">Rival deck</div></div>' +
    '<div class="pile enemy-pile"><div class="pile-num">' + G.enemy.discard.length + '</div>' +
      '<div class="pile-label">Rival discard</div></div>';

  renderPreview();
  $('#footer-stats').textContent = G.stats
    ? 'Turn ' + G.turn + ' · Damage dealt ' + G.stats.damageDealt +
      ' · Creatures slain ' + G.stats.creaturesSlain
    : '';
}

function renderPreview() {
  const el = $('#preview');
  let inst = null;
  if (G.previewUid != null) {
    inst = G.player.hand.find((c) => c.uid === G.previewUid) ||
      (findOnBoard(G.previewUid) || {}).minion || null;
  }
  if (!inst && G.previewDefId) inst = makeInstance(G.previewDefId);
  if (!inst) {
    el.innerHTML = '<p class="preview-empty">Hover or select a card to inspect it here.</p>';
    return;
  }
  el.innerHTML = cardHtml(inst, { context: 'preview' });
}

function renderLog() {
  const el = $('#battle-log');
  if (!el) return;
  el.innerHTML = G.log.map((entry) =>
    '<li class="' + entry.cls + '">' + escapeHtml(entry.text) + '</li>').join('');
  el.scrollTop = el.scrollHeight;
}

function renderBannerAndPrompt() {
  const banner = $('#turn-banner');
  const prompt = $('#prompt-bar');
  if (G.screen === 'title') {
    banner.textContent = 'Welcome, Warden';
    banner.classList.remove('enemy-turn');
    prompt.textContent = 'Choose an opponent to begin.';
    prompt.classList.remove('urgent');
    return;
  }
  if (G.over) {
    banner.textContent = G.winner === 'player' ? '✦ Victory ✦' : 'Defeat';
    banner.classList.toggle('enemy-turn', G.winner !== 'player');
    prompt.textContent = G.winner === 'player'
      ? 'The Ashen Court acknowledges your flame.'
      : 'Gather your embers and try again.';
    prompt.classList.remove('urgent');
    return;
  }
  const myTurn = isPlayerTurn();
  banner.textContent = 'Turn ' + G.turn + ' — ' + (myTurn ? 'Your move' : G.enemy.name + "'s move");
  banner.classList.toggle('enemy-turn', !myTurn);
  $('#match-subtitle').textContent = 'Ember Warden vs ' + G.enemy.name;

  let text;
  let urgent = false;
  if (G.pendingCard != null) {
    const inst = G.player.hand.find((c) => c.uid === G.pendingCard);
    text = 'Choose a target for ' + (inst ? defOf(inst).name : 'the spell') + ' — Esc to cancel.';
    urgent = true;
  } else if (G.selectedAttacker != null) {
    const found = findOnBoard(G.selectedAttacker);
    const guards = guardsOf(G.enemy);
    text = (found ? defOf(found.minion).name : 'Creature') + ' is ready — click ' +
      (guards.length > 0 ? 'an enemy Guard' : 'an enemy creature or the rival hero') +
      ' to attack. Esc to cancel.';
    urgent = true;
  } else if (!myTurn) {
    text = G.enemy.name + ' is plotting…';
  } else if (hasAnyPlay()) {
    text = 'Play cards from your hand, attack with glowing creatures, then end your turn.';
  } else {
    text = 'Nothing left to play — end your turn.';
  }
  prompt.textContent = text;
  prompt.classList.toggle('urgent', urgent);
}

function renderAll() {
  renderHeroes();
  renderBoard();
  renderHand();
  renderSidebar();
  renderBannerAndPrompt();
  renderLog();
}

/* ---------------- title screen ---------------- */

function renderOpponents() {
  const row = $('#opponent-row');
  row.innerHTML = OPPONENTS.map((opp, i) => {
    const locked = i > G.unlocked;
    const chosen = i === G.opponentIndex;
    const pips = '◆'.repeat(i + 1) + '◇'.repeat(OPPONENTS.length - 1 - i);
    const status = locked
      ? '<span class="lock-note">🔒 Locked — win the previous duel</span>'
      : (G.beaten[i] ? '<span class="beaten-note">✓ Defeated</span>' : '<span>Ready to duel</span>');
    return '<button type="button" class="opponent-card' + (chosen ? ' chosen' : '') +
      (locked ? ' locked' : '') + '" data-action="choose-opponent" data-index="' + i + '"' +
      (locked ? ' disabled' : '') + '>' +
      '<span class="opponent-top">' +
        '<span class="portrait">' + portraitSvg(opp.portrait, opp.hue) + '</span>' +
        '<span><span class="opponent-name">' + escapeHtml(opp.name) + '</span><br>' +
        '<span class="opponent-title">' + escapeHtml(opp.title) + '</span></span>' +
      '</span>' +
      '<span class="opponent-desc">' + escapeHtml(opp.desc) + '</span>' +
      '<span class="opponent-meta"><span>♥ <b>' + opp.hp + '</b> health</span>' +
      '<span class="difficulty-pips">' + pips + '</span></span>' +
      '<span class="opponent-meta">' + status + '<span>' +
      (i === 0 ? 'Novice' : i === 1 ? 'Adept' : 'Master') + '</span></span>' +
    '</button>';
  }).join('');
}

function showTitle() {
  G.screen = 'title';
  renderOpponents();
  $('#title-screen').classList.remove('hidden');
  $('#result-screen').classList.add('hidden');
  renderBannerAndPrompt();
}

function hideTitle() {
  $('#title-screen').classList.add('hidden');
}

/* ---------------- targeting rules ---------------- */

function isPlayerTurn() {
  return G.screen === 'game' && !G.over && !G.busy && G.active === 'player';
}

function pendingDef() {
  if (G.pendingCard == null) return null;
  const inst = G.player.hand.find((c) => c.uid === G.pendingCard);
  return inst ? defOf(inst) : null;
}

/* Can the pending spell (or selected attacker) hit this enemy creature? */
function isEnemyTargetable(minion) {
  if (!isPlayerTurn()) return false;
  const spell = pendingDef();
  if (spell) return spell.target === 'any';
  if (G.selectedAttacker != null) {
    const guards = guardsOf(G.enemy);
    return guards.length === 0 || hasKeyword(minion, 'Guard');
  }
  return false;
}

function isFriendlyTargetable(minion) {
  if (!isPlayerTurn()) return false;
  const spell = pendingDef();
  if (!spell) return false;
  return spell.target === 'friendly-minion' || spell.target === 'friendly-any' ||
    spell.target === 'any';
}

function isTargetableHero(side) {
  if (!isPlayerTurn()) return false;
  const spell = pendingDef();
  if (spell) return spell.target === 'any' && side === G.enemy;
  if (G.selectedAttacker != null && side === G.enemy) {
    return guardsOf(G.enemy).length === 0;
  }
  return false;
}

function isHealTargetableHero(side) {
  if (!isPlayerTurn() || side !== G.player) return false;
  const spell = pendingDef();
  return Boolean(spell) && (spell.target === 'friendly-any' || spell.target === 'any');
}

function hasAnyPlay() {
  if (!G.player) return false;
  const canPlayCard = G.player.hand.some((inst) => {
    const def = defOf(inst);
    if (def.cost > G.player.energy) return false;
    if (def.kind === 'minion') return G.player.board.length < BOARD_LIMIT;
    return spellHasLegalTarget(G.player, def);
  });
  const canAttack = G.player.board.some((m) => m.canAttack && m.attacksLeft > 0 && m.atk > 0);
  return canPlayCard || canAttack;
}

function spellHasLegalTarget(side, def) {
  const foe = otherSide(side);
  switch (def.target) {
    case 'none': return true;
    case 'any': return true;
    case 'friendly-minion': return side.board.length > 0;
    case 'friendly-any': return true;
    case 'enemy-minion': return foe.board.length > 0;
    default: return true;
  }
}

/* ---------------- playing cards & attacking ---------------- */

async function playCardFromHand(side, inst, target) {
  const def = defOf(inst);
  const idx = side.hand.indexOf(inst);
  if (idx < 0) return false;
  if (def.cost > side.energy) return false;
  side.hand.splice(idx, 1);
  side.energy -= def.cost;
  if (side === G.player) G.stats.cardsPlayed += 1;

  if (def.kind === 'minion') {
    const minion = makeInstance(def.id);
    // keep the hand instance's identity so previews stay stable
    minion.uid = inst.uid;
    minion.canAttack = hasKeyword(minion, 'Swift');
    minion.attacksLeft = minion.canAttack ? 1 : 0;
    side.board.push(minion);
    G.justSummoned.add(minion.uid);
    if (side === G.player) G.stats.creaturesSummoned += 1;
    addLog(side.name + ' summons ' + def.name + ' (' + def.atk + '/' + def.hp + ').',
      side === G.player ? 'log-player' : 'log-enemy');
    Sound.play('summon');
    renderAll();
    await sleep(320);
    resolveBattlecry(side, minion);
    sweepDeaths();
  } else {
    if (side === G.player) G.stats.spellsCast += 1;
    addLog(side.name + ' casts ' + def.name + '.',
      side === G.player ? 'log-player' : 'log-enemy');
    Sound.play('spell');
    renderAll();
    await sleep(260);
    resolveSpell(side, def, target);
    side.discard.push(inst);
  }
  renderAll();
  checkGameOver();
  return true;
}

async function performAttack(attackerSide, attacker, target) {
  // target: { kind:'hero', side } | { kind:'minion', side, minion }
  attacker.attacksLeft -= 1;
  if (attacker.attacksLeft <= 0) attacker.canAttack = false;
  const foe = otherSide(attackerSide);

  const attackerEl = elementForMinion(attacker.uid);
  if (attackerEl && !shotMode) {
    attackerEl.classList.add(attackerSide === G.player ? 'lunging-up' : 'lunging-down');
  }
  Sound.play('attack');
  await sleep(300);

  let dealt = 0;
  if (target.kind === 'hero') {
    addLog(defOf(attacker).name + ' strikes ' + target.side.name +
      ' for ' + attacker.atk + '.',
      attackerSide === G.player ? 'log-player' : 'log-enemy');
    dealt = damageHero(target.side, attacker.atk, 'attack');
    const heroEl = elementForHero(target.side);
    if (heroEl && !shotMode) heroEl.classList.add('shaking');
  } else {
    const defender = target.minion;
    addLog(defOf(attacker).name + ' clashes with ' + defOf(defender).name + '.',
      attackerSide === G.player ? 'log-player' : 'log-enemy');
    dealt = damageMinion(foe, defender, attacker.atk);
    // the defender strikes back
    damageMinion(attackerSide, attacker, defender.atk);
    const defenderEl = elementForMinion(defender.uid);
    if (defenderEl && !shotMode) defenderEl.classList.add('shaking');
    if (attackerEl && !shotMode) attackerEl.classList.add('shaking');
  }

  if (hasKeyword(attacker, 'Drain') && dealt > 0 && attacker.hp > 0) {
    const healed = healHero(attackerSide, dealt);
    if (healed > 0) {
      addLog(defOf(attacker).name + ' drains warmth back to ' + attackerSide.name + '.',
        attackerSide === G.player ? 'log-player' : 'log-enemy');
    }
  }

  renderAll();
  await sleep(340);
  sweepDeaths();
  renderAll();
  checkGameOver();
}

/* ---------------- player interaction ---------------- */

async function onHandCardClicked(uid) {
  if (!isPlayerTurn()) return;
  const inst = G.player.hand.find((c) => c.uid === uid);
  if (!inst) return;
  const def = defOf(inst);
  G.previewUid = uid;
  G.previewDefId = null;

  if (G.pendingCard === uid) { cancelTargeting(); return; }
  if (def.cost > G.player.energy) {
    toast('Not enough ember energy — ' + def.name + ' costs ' + def.cost +
      ', you have ' + G.player.energy + '.');
    renderAll();
    return;
  }
  if (def.kind === 'minion') {
    if (G.player.board.length >= BOARD_LIMIT) {
      toast('Your battlefield is full (5 creatures).');
      renderAll();
      return;
    }
    G.selectedAttacker = null;
    G.pendingCard = null;
    G.busy = true;
    await playCardFromHand(G.player, inst, null);
    G.busy = false;
    renderAll();
    return;
  }
  // spell
  if (!spellHasLegalTarget(G.player, def)) {
    toast(def.name + ' has no legal target right now.');
    renderAll();
    return;
  }
  if (def.target === 'none') {
    G.selectedAttacker = null;
    G.pendingCard = null;
    G.busy = true;
    await playCardFromHand(G.player, inst, null);
    G.busy = false;
    renderAll();
    return;
  }
  G.selectedAttacker = null;
  G.pendingCard = uid;
  Sound.play('draw');
  renderAll();
}

async function onMinionClicked(uid) {
  if (!isPlayerTurn()) return;
  const found = findOnBoard(uid);
  if (!found) return;
  G.previewUid = uid;
  G.previewDefId = null;
  const { side, minion } = found;

  // resolving a pending spell?
  const spell = pendingDef();
  if (spell) {
    const legal = side === G.enemy ? isEnemyTargetable(minion) : isFriendlyTargetable(minion);
    if (!legal) {
      toast('That is not a legal target for ' + spell.name + '.');
      renderAll();
      return;
    }
    const inst = G.player.hand.find((c) => c.uid === G.pendingCard);
    G.pendingCard = null;
    G.busy = true;
    await playCardFromHand(G.player, inst, { kind: 'minion', side, minion });
    G.busy = false;
    renderAll();
    return;
  }

  // choosing / switching an attacker?
  if (side === G.player) {
    if (G.selectedAttacker === uid) { cancelTargeting(); return; }
    if (minion.canAttack && minion.attacksLeft > 0) {
      if (minion.atk <= 0) { toast(defOf(minion).name + ' has no attack power.'); renderAll(); return; }
      G.selectedAttacker = uid;
      Sound.play('draw');
    } else if (!minion.canAttack && !hasKeyword(minion, 'Swift')) {
      toast(defOf(minion).name + ' was just summoned and must wait a turn (Swift creatures may strike at once).');
    } else {
      toast(defOf(minion).name + ' has already attacked this turn.');
    }
    renderAll();
    return;
  }

  // attacking an enemy creature?
  if (G.selectedAttacker != null) {
    if (!isEnemyTargetable(minion)) {
      toast('A Guard creature blocks the way — you must attack it first.');
      renderAll();
      return;
    }
    const attackerFound = findOnBoard(G.selectedAttacker);
    G.selectedAttacker = null;
    if (!attackerFound) { renderAll(); return; }
    G.busy = true;
    await performAttack(G.player, attackerFound.minion,
      { kind: 'minion', side: G.enemy, minion });
    G.busy = false;
    renderAll();
    return;
  }

  renderAll();
}

async function onHeroClicked(sideKeyName) {
  if (!isPlayerTurn()) return;
  const side = sideKeyName === 'player' ? G.player : G.enemy;

  const spell = pendingDef();
  if (spell) {
    const legal = side === G.enemy ? isTargetableHero(side) : isHealTargetableHero(side);
    if (!legal) {
      toast('That hero is not a legal target for ' + spell.name + '.');
      renderAll();
      return;
    }
    const inst = G.player.hand.find((c) => c.uid === G.pendingCard);
    G.pendingCard = null;
    G.busy = true;
    await playCardFromHand(G.player, inst, { kind: 'hero', side });
    G.busy = false;
    renderAll();
    return;
  }

  if (G.selectedAttacker != null && side === G.enemy) {
    if (!isTargetableHero(side)) {
      toast('A Guard creature blocks the way — you must attack it first.');
      renderAll();
      return;
    }
    const attackerFound = findOnBoard(G.selectedAttacker);
    G.selectedAttacker = null;
    if (!attackerFound) { renderAll(); return; }
    G.busy = true;
    await performAttack(G.player, attackerFound.minion, { kind: 'hero', side: G.enemy });
    G.busy = false;
    renderAll();
  }
}

function cancelTargeting() {
  G.selectedAttacker = null;
  G.pendingCard = null;
  renderAll();
}

/* ---------------- turn flow ---------------- */

function startTurn(side) {
  side.maxEnergy = Math.min(ENERGY_CAP, side.maxEnergy + 1);
  side.energy = side.maxEnergy;
  for (const minion of side.board) {
    minion.canAttack = true;
    minion.attacksLeft = 1;
  }
  drawCards(side, 1);
}

function newDuel(opponentIndex) {
  const opp = OPPONENTS[opponentIndex];
  G.opponentIndex = opponentIndex;
  G.screen = 'game';
  G.turn = 1;
  G.active = 'player';
  G.over = false;
  G.winner = null;
  G.busy = false;
  G.selectedAttacker = null;
  G.pendingCard = null;
  G.previewUid = null;
  G.previewDefId = null;
  G.shotFocusUid = null;
  G.log = [];
  G.stats = freshStats();
  G.stats.turns = 1;
  G.player = makeSide('Ember Warden', 'Keeper of the Last Hearth', 30, 'keeper', 40, PLAYER_DECK);
  G.enemy = makeSide(opp.name, opp.title, opp.hp, opp.portrait, opp.hue, opp.deck);

  drawCards(G.player, 3, true);
  drawCards(G.enemy, 4, true);   // the rival draws an extra card for going second
  startTurn(G.player);           // +1 energy crystal, refill, draw

  addLog('The duel begins — Ember Warden vs ' + opp.name + ', ' + opp.title + '.', 'log-system');
  addLog('Your move. You have ' + G.player.energy + ' ember energy.', 'log-player');
  hideTitle();
  $('#result-screen').classList.add('hidden');
  renderAll();
}

async function endPlayerTurn() {
  if (!isPlayerTurn()) return;
  G.selectedAttacker = null;
  G.pendingCard = null;
  G.active = 'enemy';
  G.busy = true;
  addLog('You end your turn.', 'log-player');
  renderAll();
  await sleep(650);
  await runEnemyTurn();
  if (G.over) { G.busy = false; renderAll(); return; }
  G.turn += 1;
  G.stats.turns = G.turn;
  G.active = 'player';
  startTurn(G.player);
  addLog('— Turn ' + G.turn + ': your move (' + G.player.energy + ' energy).', 'log-system');
  Sound.play('turn');
  G.busy = false;
  renderAll();
  checkGameOver();
}

/* ---------------- rival AI ----------------
   The rival plays its hand greedily (biggest affordable cards
   first, removal aimed at real threats, healing when hurt),
   then attacks with a simple evaluation: take lethal when it
   is there, make favourable trades, otherwise go for the hero.
   Higher-skill rivals trade more and waste less. A hard step
   cap guarantees the turn always ends.                        */

function aiSpellTarget(side, def) {
  const foe = otherSide(side);
  const skill = OPPONENTS[G.opponentIndex].skill;
  switch (def.effect.type) {
    case 'damage': {
      // Prefer removing a creature the spell exactly kills; else hit the hero
      // when it is meaningful, or the biggest threat.
      const killable = foe.board
        .filter((m) => !m.aegisUp && m.hp <= def.effect.amount)
        .sort((a, b) => (b.atk + b.hp) - (a.atk + a.hp));
      if (killable.length > 0 && (skill > 0 || killable[0].atk >= 3)) {
        return { kind: 'minion', side: foe, minion: killable[0] };
      }
      if (foe.hp <= def.effect.amount) return { kind: 'hero', side: foe };
      const threats = foe.board.slice().sort((a, b) => b.atk - a.atk);
      if (threats.length > 0 && threats[0].atk >= 5 && skill > 0) {
        return { kind: 'minion', side: foe, minion: threats[0] };
      }
      return { kind: 'hero', side: foe };
    }
    case 'heal': {
      const hurt = side.board.filter((m) => m.hp < m.maxHp)
        .sort((a, b) => (b.maxHp - b.hp) - (a.maxHp - a.hp));
      if (side.hp <= side.maxHp - def.effect.amount && side.hp <= 16) {
        return { kind: 'hero', side };
      }
      if (hurt.length > 0 && hurt[0].maxHp - hurt[0].hp >= 3) {
        return { kind: 'minion', side, minion: hurt[0] };
      }
      return null; // hold the card
    }
    case 'buff':
    case 'grant-aegis': {
      if (side.board.length === 0) return null;
      const best = side.board.slice().sort((a, b) => (b.atk + b.hp) - (a.atk + a.hp))[0];
      return { kind: 'minion', side, minion: best };
    }
    case 'damage-all-enemy-minions': {
      const value = foe.board.filter((m) => m.hp <= def.effect.amount || m.atk >= 3).length;
      if (foe.board.length >= 3 || value >= 2 || (skill === 0 && foe.board.length >= 2)) {
        return null; // cast it (no target needed)
      }
      return undefined; // hold it
    }
    default:
      return null; // draw / summon: always fine
  }
}

function aiWantsToPlay(side, inst) {
  const def = defOf(inst);
  if (def.cost > side.energy) return false;
  if (def.kind === 'minion') return side.board.length < BOARD_LIMIT;
  if (!spellHasLegalTarget(side, def)) return false;
  const target = aiSpellTarget(side, def);
  return target !== undefined && !(target === null && def.target !== 'none' &&
    (def.effect.type === 'heal' || def.effect.type === 'buff' ||
     def.effect.type === 'grant-aegis'));
}

async function aiPlayCards(side) {
  let guard = 0;
  while (!G.over && guard++ < 24) {
    const playable = side.hand
      .filter((inst) => aiWantsToPlay(side, inst))
      .sort((a, b) => defOf(b).cost - defOf(a).cost);
    if (playable.length === 0) return;
    const inst = playable[0];
    const def = defOf(inst);
    let target = null;
    if (def.kind === 'spell' && def.target !== 'none') {
      target = aiSpellTarget(side, def);
      if (!target) return;
    }
    await playCardFromHand(side, inst, target);
    await sleep(420);
  }
}

function aiChooseAttackTarget(side, attacker) {
  const foe = otherSide(side);
  const skill = OPPONENTS[G.opponentIndex].skill;
  const guards = guardsOf(foe);
  const candidates = guards.length > 0 ? guards : foe.board;

  // Lethal check: if the whole board can finish the hero, go face.
  const totalAtk = side.board
    .filter((m) => m.canAttack && m.attacksLeft > 0)
    .reduce((sum, m) => sum + m.atk, 0);
  if (guards.length === 0 && totalAtk >= foe.hp) return { kind: 'hero', side: foe };

  // Score trades: killing without dying is best; even trades are fine
  // for skilled rivals; running into a wall is not.
  let best = null;
  let bestScore = 0;
  for (const defender of candidates) {
    const kills = !defender.aegisUp && attacker.atk >= defender.hp;
    const dies = !attacker.aegisUp && defender.atk >= attacker.hp;
    let score = 0;
    if (kills && !dies) score = 10 + defender.atk;
    else if (kills && dies) score = (defender.atk + defender.hp) - (attacker.atk + attacker.hp) + 4;
    else if (!kills && !dies) score = skill >= 2 ? 1 : -2;
    else score = -6;
    if (hasKeyword(defender, 'Guard')) score += 2;       // must clear guards anyway
    if (hasKeyword(defender, 'Drain')) score += 2;       // stop the healing
    if (skill === 0) score -= 3;                          // novices mostly go face
    if (score > bestScore) { bestScore = score; best = defender; }
  }
  if (best) return { kind: 'minion', side: foe, minion: best };
  if (guards.length > 0) {
    // Forced into a guard: pick the softest one.
    const softest = guards.slice().sort((a, b) => a.hp - b.hp)[0];
    return { kind: 'minion', side: foe, minion: softest };
  }
  return { kind: 'hero', side: foe };
}

async function aiAttackPhase(side) {
  let guard = 0;
  while (!G.over && guard++ < 16) {
    const attacker = side.board.find((m) => m.canAttack && m.attacksLeft > 0 && m.atk > 0);
    if (!attacker) return;
    const target = aiChooseAttackTarget(side, attacker);
    await performAttack(side, attacker, target);
    await sleep(380);
  }
}

async function runEnemyTurn() {
  const side = G.enemy;
  startTurn(side);
  addLog('— ' + side.name + "'s turn (" + side.energy + ' energy).', 'log-enemy');
  renderAll();
  await sleep(620);
  if (G.over) return;
  // Safety net: never let an AI hiccup freeze the duel.
  const deadline = Date.now() + 20000;
  try {
    await aiPlayCards(side);
    if (!G.over && Date.now() < deadline) await aiAttackPhase(side);
    if (!G.over && Date.now() < deadline) await aiPlayCards(side); // spend leftover energy
  } catch (err) {
    addLog(side.name + ' hesitates, then ends the turn.', 'log-system');
  }
  if (!G.over) addLog(side.name + ' ends the turn.', 'log-enemy');
  renderAll();
  await sleep(420);
}

/* ---------------- result screen ---------------- */

function showResult() {
  const won = G.winner === 'player';
  const opp = OPPONENTS[G.opponentIndex];
  const title = $('#result-title');
  title.textContent = won ? 'Victory!' : 'Defeat';
  title.classList.toggle('defeat', !won);
  $('#result-kicker').textContent = won
    ? 'The embers settle in your favour'
    : 'The embers settle… this time';
  let text;
  if (won && G.opponentIndex + 1 < OPPONENTS.length) {
    text = opp.name + ' bows and steps aside. A stronger rival, ' +
      OPPONENTS[G.opponentIndex + 1].name + ', now awaits your challenge.';
  } else if (won) {
    text = 'Maelis Pyreheart herself yields the furnace. The Ashen Court is yours, Ember Warden — champion of Emberfall.';
  } else {
    text = opp.name + ' keeps the hearth this time. Study the trades, mind your energy curve, and challenge again.';
  }
  $('#result-text').textContent = text;

  const s = G.stats;
  const cells = [
    [s.turns, 'Turns played'],
    [s.damageDealt, 'Damage dealt'],
    [s.damageTaken, 'Damage taken'],
    [s.cardsPlayed, 'Cards played'],
    [s.creaturesSlain, 'Creatures slain'],
    [Math.max(0, G.player.hp), 'Your health left'],
  ];
  $('#result-stats').innerHTML = cells.map(([num, label]) =>
    '<div class="result-stat"><div class="rs-num">' + num + '</div>' +
    '<div class="rs-label">' + label + '</div></div>').join('');

  const nextBtn = $('#next-btn');
  const hasNext = won && G.opponentIndex + 1 < OPPONENTS.length;
  nextBtn.classList.toggle('hidden', !hasNext);
  $('#result-screen').classList.remove('hidden');
  renderBannerAndPrompt();
}

/* ---------------- screenshot scenes (?shot=...) ----------------
   Deterministic, real renders of the same UI for capture:
     ?shot=title   title screen with all rivals visible
     ?shot=battle  a rich mid-duel position
     ?shot=victory victory panel over the finished board
     ?shot=defeat  defeat panel over the finished board
   An optional &seed=N varies the exact cards dealt.          */

function buildShotBattle() {
  G.opponentIndex = 1; // Ser Corvin Hale
  G.screen = 'game';
  G.turn = 7;
  G.active = 'player';
  G.over = false;
  G.winner = null;
  G.busy = false;
  G.selectedAttacker = null;
  G.pendingCard = null;
  G.log = [];
  G.stats = freshStats();
  Object.assign(G.stats, {
    turns: 7, cardsPlayed: 9, damageDealt: 17, damageTaken: 11,
    creaturesSummoned: 7, creaturesSlain: 4, spellsCast: 2, healingDone: 3,
  });
  G.player = makeSide('Ember Warden', 'Keeper of the Last Hearth', 30, 'keeper', 40, PLAYER_DECK);
  G.enemy = makeSide(OPPONENTS[1].name, OPPONENTS[1].title, OPPONENTS[1].hp,
    OPPONENTS[1].portrait, OPPONENTS[1].hue, OPPONENTS[1].deck);

  // Trim decks to plausible mid-game sizes (30-card decks, turn 7).
  G.player.deck.splice(0, 13);
  G.enemy.deck.splice(0, 15);
  G.player.discard = [makeInstance('ember-imp'), makeInstance('ember-bolt'),
    makeInstance('coal-golem'), makeInstance('cinder-sprite')];
  G.enemy.discard = [makeInstance('ash-pup'), makeInstance('flame-lancer'),
    makeInstance('spark-adept')];

  G.player.hp = 23;
  G.enemy.hp = 17;
  G.player.maxEnergy = 7;
  G.player.energy = 5;
  G.enemy.maxEnergy = 6;
  G.enemy.energy = 0;

  function place(side, cardId, atk, hp, ready) {
    const minion = makeInstance(cardId);
    if (atk != null) minion.atk = atk;
    if (hp != null) { minion.hp = hp; minion.maxHp = Math.max(minion.maxHp, hp); }
    minion.canAttack = Boolean(ready);
    minion.attacksLeft = ready ? 1 : 0;
    side.board.push(minion);
    return minion;
  }

  // Enemy board: a Guard wall, a Swift lancer, a wounded brute.
  place(G.enemy, 'obsidian-warden', 2, 4, false);
  place(G.enemy, 'flame-lancer', 4, 2, false);
  place(G.enemy, 'magma-brute', 5, 3, false);
  place(G.enemy, 'veil-dancer', 3, 5, false);

  // Player board: Drain hound, Aegis dancer, buffed sprite, fresh pup.
  place(G.player, 'pyre-hound', 4, 3, true);
  place(G.player, 'veil-dancer', 3, 4, true);
  place(G.player, 'cinder-sprite', 4, 3, true);
  place(G.player, 'ash-pup', 1, 2, true);

  // Hands.
  G.player.hand = ['skyfall-ember', 'furnace-titan', 'ember-bolt',
    'forge-blessing', 'ashwing'].map(makeInstance);
  G.enemy.hand = ['ember-imp', 'searing-wave', 'magma-brute', 'kindle-mind']
    .map(makeInstance);

  // One hand card raised in focus, previewed in the sidebar.
  const focus = G.player.hand[3]; // Forge Blessing
  G.shotFocusUid = focus.uid;
  G.previewUid = focus.uid;

  addLog('The duel begins — Ember Warden vs Ser Corvin Hale, Cinder Knight.', 'log-system');
  addLog('Ser Corvin Hale summons Obsidian Warden (2/6).', 'log-enemy');
  addLog('Ember Warden casts Ember Bolt.', 'log-player');
  addLog('Ember Bolt blasts Obsidian Warden for 2.', 'log-player');
  addLog('Pyre Hound clashes with Flame Lancer.', 'log-player');
  addLog('Flame Lancer crumbles to ash.', 'log-player');
  addLog('Ser Corvin Hale summons Veil Dancer (3/5).', 'log-enemy');
  addLog('— Turn 7: your move (7 energy).', 'log-system');

  hideTitle();
  $('#result-screen').classList.add('hidden');
  renderAll();
}

function applyShotMode() {
  document.body.classList.add('shot');
  if (shotMode === 'title') {
    G.unlocked = OPPONENTS.length - 1;
    G.beaten = [true, false, false];
    G.opponentIndex = 1;
    // A live board behind the title keeps the capture grounded.
    buildShotBattle();
    G.screen = 'title';
    showTitle();
    return;
  }
  if (shotMode === 'battle') {
    buildShotBattle();
    return;
  }
  if (shotMode === 'victory' || shotMode === 'defeat') {
    buildShotBattle();
    if (shotMode === 'victory') {
      G.enemy.hp = 0;
      G.player.hp = 14;
      Object.assign(G.stats, { turns: 11, damageDealt: 34, damageTaken: 16,
        cardsPlayed: 16, creaturesSlain: 8 });
      addLog('Cinderwyrm strikes Ser Corvin Hale for 8.', 'log-player');
      G.over = true;
      G.winner = 'player';
      G.beaten[1] = true;
      G.unlocked = 2;
    } else {
      G.player.hp = 0;
      G.enemy.hp = 9;
      Object.assign(G.stats, { turns: 12, damageDealt: 21, damageTaken: 30,
        cardsPlayed: 15, creaturesSlain: 5 });
      addLog('Ashwing Roc strikes Ember Warden for 5.', 'log-enemy');
      G.over = true;
      G.winner = 'enemy';
    }
    G.shotFocusUid = null;
    renderAll();
    showResult();
    return;
  }
  // Unknown shot value: fall through to the normal title screen.
  showTitle();
}

/* ---------------- input wiring ---------------- */

function toggleHelp(force) {
  const modal = $('#help-modal');
  const show = typeof force === 'boolean' ? force : modal.classList.contains('hidden');
  modal.classList.toggle('hidden', !show);
}

function updateSoundButton() {
  $('#sound-btn').textContent = Sound.muted ? '✕ Sound off' : '♪ Sound on';
}

document.addEventListener('click', (event) => {
  Sound.ensure();
  const el = event.target.closest('[data-action]');
  if (!el) {
    // Clicking empty table space cancels targeting.
    if (event.target.id === 'table' || event.target.id === 'divider' ||
        event.target.classList.contains('board-slot')) {
      if (G.selectedAttacker != null || G.pendingCard != null) cancelTargeting();
    }
    return;
  }
  const action = el.dataset.action;
  switch (action) {
    case 'choose-opponent': {
      const idx = parseInt(el.dataset.index, 10);
      if (idx <= G.unlocked) {
        G.opponentIndex = idx;
        Sound.play('draw');
        renderOpponents();
      }
      break;
    }
    case 'start':
      Sound.play('turn');
      newDuel(G.opponentIndex);
      break;
    case 'help': toggleHelp(true); break;
    case 'close-help': toggleHelp(false); break;
    case 'sound':
      Sound.muted = !Sound.muted;
      updateSoundButton();
      if (!Sound.muted) Sound.play('draw');
      break;
    case 'restart':
      if (G.screen === 'game') { Sound.play('turn'); newDuel(G.opponentIndex); }
      else toast('Start a duel first, then restart it with R.');
      break;
    case 'menu':
      G.busy = false;
      showTitle();
      break;
    case 'rematch':
      Sound.play('turn');
      newDuel(G.opponentIndex);
      break;
    case 'next-opponent':
      Sound.play('turn');
      newDuel(Math.min(OPPONENTS.length - 1, G.opponentIndex + 1));
      break;
    case 'end-turn':
      endPlayerTurn();
      break;
    case 'hand-card':
      onHandCardClicked(parseInt(el.dataset.handUid, 10));
      break;
    case 'minion':
      onMinionClicked(parseInt(el.dataset.minionUid, 10));
      break;
    case 'hero':
      onHeroClicked(el.dataset.hero);
      break;
    default: break;
  }
});

/* Hovering any card previews it in the sidebar. */
document.addEventListener('mouseover', (event) => {
  const cardEl = event.target.closest('[data-hand-uid], [data-minion-uid]');
  if (!cardEl || !G.player) return;
  const uid = parseInt(cardEl.dataset.handUid || cardEl.dataset.minionUid, 10);
  if (uid && G.previewUid !== uid) {
    G.previewUid = uid;
    G.previewDefId = null;
    renderPreview();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const key = event.key.toLowerCase();
  Sound.ensure();

  if (key === 'escape') {
    if (!$('#help-modal').classList.contains('hidden')) { toggleHelp(false); return; }
    if (G.selectedAttacker != null || G.pendingCard != null) { cancelTargeting(); return; }
    return;
  }
  if (key === 'h') { toggleHelp(); return; }
  if (key === 'm') {
    Sound.muted = !Sound.muted;
    updateSoundButton();
    return;
  }
  if (!$('#help-modal').classList.contains('hidden')) return;

  if (G.screen === 'title') {
    if (key === 'enter' || key === ' ') {
      event.preventDefault();
      newDuel(G.opponentIndex);
    }
    if (key >= '1' && key <= '3') {
      const idx = parseInt(key, 10) - 1;
      if (idx <= G.unlocked) { G.opponentIndex = idx; renderOpponents(); }
    }
    return;
  }

  if (key === 'r') { newDuel(G.opponentIndex); return; }
  if (!isPlayerTurn()) return;
  if (key === 'e') { endPlayerTurn(); return; }
  if (key >= '1' && key <= '9') {
    const idx = parseInt(key, 10) - 1;
    const inst = G.player.hand[idx];
    if (inst) onHandCardClicked(inst.uid);
  }
});

/* ---------------- boot ---------------- */

loadProgress();
G.opponentIndex = clamp(G.unlocked, 0, OPPONENTS.length - 1);
updateSoundButton();

if (shotMode) {
  applyShotMode();
} else {
  // Build a quiet backdrop board so the title sits over a real table.
  G.stats = freshStats();
  G.player = makeSide('Ember Warden', 'Keeper of the Last Hearth', 30, 'keeper', 40, PLAYER_DECK);
  G.enemy = makeSide(OPPONENTS[0].name, OPPONENTS[0].title, OPPONENTS[0].hp,
    OPPONENTS[0].portrait, OPPONENTS[0].hue, OPPONENTS[0].deck);
  drawCards(G.player, 4, true);
  drawCards(G.enemy, 4, true);
  G.player.maxEnergy = 1;
  G.player.energy = 1;
  G.turn = 1;
  renderAll();
  showTitle();
}
