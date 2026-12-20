import { ACHIEVEMENTS, LEVEL_REWARDS, priceFor } from './economy';
import type { Bundle, CosmeticItem, EffectCollection, Rarity, Slot } from './types';

/**
 * The cosmetic catalog (single source of truth for client shop/locker AND server loadout validation).
 * `ready` is true only for items that are actually built in the client renderer — unbuilt items are
 * never sold, never equippable and the server rejects them.
 */

type Opt = Partial<Omit<CosmeticItem, 'id' | 'slot' | 'name' | 'rarity' | 'price' | 'ready'>> & { step?: number; price?: number };
const d = (en: string, tr: string) => ({ en, tr });

const raw: Omit<CosmeticItem, 'ready'>[] = [];
function it(slot: Slot, key: string, name: string, rarity: Rarity, o: Opt = {}) {
  const { step, price, ...rest } = o;
  const free = !!o.free;
  const earned = !!o.unlock;
  raw.push({ id: `${slot}.${key}`, slot, name, rarity, price: free || earned ? 0 : (price ?? priceFor(rarity, step ?? 2)), ...rest });
}

// ───────── skin tones / hair / face ─────────
const SKINS: [string, string, string, Rarity?][] = [
  ['porcelain', 'Porcelain', '#f6d7c3'],
  ['peach', 'Peach', '#f1c27d'],
  ['honey', 'Honey', '#d9a066'],
  ['caramel', 'Caramel', '#b97a4a'],
  ['cocoa', 'Cocoa', '#8d5524'],
  ['ebony', 'Ebony', '#5a3825'],
  ['mint', 'Mint Alien', '#9be7b0', 'uncommon'],
  ['sky', 'Sky Blue', '#8fd3ff', 'uncommon'],
  ['lavender', 'Lavender', '#c8a6ff', 'uncommon'],
  ['gold', 'Gilded', '#ffd447', 'rare'],
];
SKINS.forEach(([k, n, c, r], i) => it('skin', k, n, r ?? 'common', { free: !r, data: { color: c }, step: i % 3 }));

const HAIR: [string, string, Rarity | null][] = [
  ['bald', 'Bald', null],
  ['short', 'Short Crop', null],
  ['spiky', 'Spiky', null],
  ['long', 'Long', null],
  ['bob', 'Bob', 'common'],
  ['ponytail', 'Ponytail', 'common'],
  ['curly', 'Curly', 'uncommon'],
  ['afro', 'Afro', 'uncommon'],
  ['mohawk', 'Mohawk', 'rare'],
  ['bun', 'Top Bun', 'common'],
  ['emo', 'Side Sweep', 'uncommon'],
  ['buzz', 'Buzz Cut', 'common'],
];
HAIR.forEach(([k, n, r], i) => it('hair', k, n, r ?? 'common', { free: !r, step: i % 4 }));

const HAIR_COLORS: [string, string, string, Rarity?][] = [
  ['black', 'Jet Black', '#1d1a22'],
  ['brown', 'Chestnut', '#5b3a24'],
  ['blonde', 'Blonde', '#e8c36a'],
  ['ginger', 'Ginger', '#c2562a'],
  ['grey', 'Silver', '#b9bcc6'],
  ['white', 'Snow', '#f2f2f2'],
  ['pink', 'Bubblegum', '#ff7bc0', 'uncommon'],
  ['blue', 'Electric Blue', '#3d8bff', 'uncommon'],
  ['green', 'Toxic Green', '#58e05a', 'uncommon'],
  ['purple', 'Royal Purple', '#8a4dff', 'uncommon'],
  ['rainbow', 'Rainbow', '#ff5ad2', 'epic'],
  ['fire', 'Fire Red', '#ff3b1f', 'rare'],
];
HAIR_COLORS.forEach(([k, n, c, r], i) => it('hairColor', k, n, r ?? 'common', { free: !r, data: { color: c }, step: i % 3 }));

const FACES: [string, string, Rarity | null][] = [
  ['happy', 'Happy', null],
  ['neutral', 'Neutral', null],
  ['determined', 'Determined', null],
  ['wink', 'Wink', 'common'],
  ['surprised', 'Surprised', 'common'],
  ['sleepy', 'Sleepy', 'uncommon'],
  ['angry', 'Angry', 'uncommon'],
  ['cool', 'Cool Smirk', 'rare'],
  ['silly', 'Tongue Out', 'uncommon'],
  ['starry', 'Starry Eyes', 'epic'],
];
FACES.forEach(([k, n, r], i) => it('face', k, n, r ?? 'common', { free: !r, step: i % 3 }));

// ───────── outfit ─────────
const TOPS: [string, string, Rarity | null, string, string][] = [
  ['tee', 'Classic Tee', null, '#3f7bd6', '#2a5aa8'],
  ['hoodie', 'Comfy Hoodie', null, '#e0533d', '#a83a2a'],
  ['jacket', 'Denim Jacket', null, '#4b6fa5', '#e8e2d4'],
  ['tank', 'Tank Top', 'common', '#f2f2f2', '#c8c8c8'],
  ['sweater', 'Knit Sweater', 'common', '#d98e3f', '#8f5a25'],
  ['stripes', 'Sailor Stripes', 'uncommon', '#ffffff', '#24356d'],
  ['hawaiian', 'Hawaiian Shirt', 'uncommon', '#ffb347', '#e64a8b'],
  ['varsity', 'Varsity Jacket', 'rare', '#b8262d', '#f5f0e6'],
  ['suit', 'Sharp Suit', 'rare', '#262a35', '#f5f5f5'],
  ['labcoat', 'Lab Coat', 'uncommon', '#f4f7fb', '#7ad3ff'],
  ['puffer', 'Puffer Jacket', 'rare', '#2ec4b6', '#1a7a72'],
  ['kimono', 'Kimono', 'epic', '#c2185b', '#ffd54f'],
  ['overalls', 'Overalls', 'common', '#3b5998', '#f0d264'],
  ['leather', 'Leather Jacket', 'epic', '#1f1b1b', '#c0a060'],
];
TOPS.forEach(([k, n, r, c, t], i) => it('top', k, n, r ?? 'common', { free: !r, data: { color: c, trim: t }, step: i % 4 }));

const BOTTOMS: [string, string, Rarity | null, string][] = [
  ['jeans', 'Blue Jeans', null, '#34507e'],
  ['shorts', 'Cargo Shorts', null, '#8a7a55'],
  ['track', 'Track Pants', null, '#2b2b33'],
  ['cargo', 'Cargo Pants', 'common', '#5d6b45'],
  ['skirt', 'Pleated Skirt', 'uncommon', '#7b2d8b'],
  ['plaid', 'Plaid Pants', 'uncommon', '#a5352b'],
  ['kilt', 'Highland Kilt', 'rare', '#1f6b3a'],
  ['golden', 'Golden Trousers', 'epic', '#e6b422'],
];
BOTTOMS.forEach(([k, n, r, c], i) => it('bottom', k, n, r ?? 'common', { free: !r, data: { color: c }, step: i % 4 }));

const SHOES: [string, string, Rarity | null, string][] = [
  ['sneakers', 'Sneakers', null, '#f2f2f2'],
  ['boots', 'Work Boots', null, '#5a3b22'],
  ['sandals', 'Sandals', 'common', '#c79a5b'],
  ['hightops', 'High-Tops', 'uncommon', '#e63946'],
  ['cowboy_boots', 'Cowboy Boots', 'uncommon', '#8b4a1c'],
  ['slippers', 'Bunny Slippers', 'rare', '#ffd1e8'],
  ['gold_kicks', 'Gold Kicks', 'epic', '#ffcc33'],
  ['rocket', 'Rocket Boots', 'legendary', '#9aa7b8'],
];
SHOES.forEach(([k, n, r, c], i) => it('shoes', k, n, r ?? 'common', { free: !r, data: { color: c }, step: i % 4 }));

// ───────── accessories ─────────
const HATS: [string, string, Rarity][] = [
  ['cap', 'Ball Cap', 'common'],
  ['beanie', 'Beanie', 'common'],
  ['headphones', 'Headphones', 'uncommon'],
  ['beret', 'Beret', 'uncommon'],
  ['party', 'Party Hat', 'uncommon'],
  ['chef', 'Chef Hat', 'rare'],
  ['cowboy', 'Cowboy Hat', 'rare'],
  ['top_hat', 'Top Hat', 'rare'],
  ['viking', 'Viking Helmet', 'epic'],
  ['wizard', 'Wizard Hat', 'epic'],
  ['crown', 'Crown', 'legendary'],
  ['halo', 'Halo', 'legendary'],
];
HATS.forEach(([k, n, r], i) => it('hat', k, n, r, { step: i % 4 }));
it('hat', 'propeller', 'Propeller Cap', 'rare', { unlock: { level: 7 } });

const GLASSES: [string, string, Rarity][] = [
  ['round', 'Round Specs', 'common'],
  ['nerd', 'Nerd Glasses', 'common'],
  ['shades', 'Shades', 'uncommon'],
  ['three_d', '3D Glasses', 'uncommon'],
  ['heart', 'Heart Glasses', 'rare'],
  ['star', 'Star Glasses', 'rare'],
  ['visor', 'Cyber Visor', 'epic'],
  ['monocle', 'Monocle', 'epic'],
];
GLASSES.forEach(([k, n, r], i) => it('glasses', k, n, r, { step: i % 4 }));

const MASKS: [string, string, Rarity, boolean][] = [
  ['bandana', 'Bandana', 'common', false],
  ['surgeon', 'Surgeon Mask', 'common', false],
  ['ninja', 'Ninja Mask', 'rare', true],
  ['hockey', 'Hockey Mask', 'rare', true],
  ['gas', 'Gas Mask', 'epic', true],
  ['luchador', 'Luchador Mask', 'epic', true],
];
MASKS.forEach(([k, n, r, full], i) => it('mask', k, n, r, { step: i % 4, blocks: full ? ['glasses'] : undefined, data: { full } }));

const BACKS: [string, string, Rarity, boolean][] = [
  ['backpack', 'Backpack', 'common', false],
  ['guitar', 'Rock Guitar', 'rare', false],
  ['sword', 'Hero Sword', 'rare', false],
  ['shield', 'Round Shield', 'rare', false],
  ['quiver', 'Quiver', 'uncommon', false],
  ['turtle', 'Turtle Shell', 'epic', false],
  ['cape', 'Hero Cape', 'epic', true],
  ['jetpack', 'Jetpack', 'legendary', true],
];
BACKS.forEach(([k, n, r, big], i) => it('back', k, n, r, { step: i % 4, blocks: big ? ['wings'] : undefined }));

const WINGS: [string, string, Rarity][] = [
  ['butterfly', 'Butterfly Wings', 'rare'],
  ['bat', 'Bat Wings', 'epic'],
  ['angel', 'Angel Wings', 'legendary'],
  ['dragon', 'Dragon Wings', 'legendary'],
  ['mech', 'Mech Wings', 'legendary'],
  ['pixel', 'Pixel Wings', 'epic'],
];
WINGS.forEach(([k, n, r], i) => it('wings', k, n, r, { step: i % 4, blocks: ['back'] }));
it('wings', 'level_thirty', 'Thirty Wings', 'mythic', { unlock: { level: 30 }, blocks: ['back'] });

// ───────── costumes (full character models) ─────────
const COSTUME_BLOCKS: Slot[] = ['hair', 'hat', 'top', 'bottom', 'shoes', 'mask'];
const COSTUMES: [string, string, Rarity, string, string, Slot[]?][] = [
  ['shadow_ninja', 'Shadow Ninja', 'epic', 'A silent warrior in midnight cloth with a red sash.', 'Kırmızı kuşaklı, gece rengi kıyafetli sessiz savaşçı.', ['glasses']],
  ['cyber_robot', 'Cyber Robot', 'legendary', 'Chrome plating, chest panel and a blinking antenna.', 'Krom kaplama, göğüs paneli ve yanıp sönen anten.', ['glasses']],
  ['astronaut', 'Astronaut', 'legendary', 'Space suit with helmet visor and oxygen pack.', 'Kasklı uzay giysisi ve oksijen tüpü.', ['glasses', 'back', 'wings']],
  ['samurai', 'Samurai', 'epic', 'Lacquered armour plates and a crested kabuto.', 'Cilalı zırh plakaları ve armalı kabuto.', []],
  ['pirate_captain', 'Pirate Captain', 'epic', 'Tricorn hat, long coat and an eye patch.', 'Üç köşeli şapka, uzun palto ve göz bandı.', ['glasses']],
  ['golden_knight', 'Golden Knight', 'mythic', 'Full golden plate armour with a plumed helm.', 'Tüylü miğferli tam altın zırh.', ['glasses']],
  ['zombie', 'Zombie', 'rare', 'Green skin, torn clothes, very hungry.', 'Yeşil ten, yırtık kıyafet, çok aç.', []],
  ['phantom', 'Phantom', 'legendary', 'A floating sheet with glowing eyes.', 'Parlayan gözlü, süzülen bir çarşaf.', ['glasses', 'back']],
  ['secret_agent', 'Secret Agent', 'epic', 'Black suit, tie and an earpiece.', 'Siyah takım, kravat ve kulaklık.', []],
  ['dinosaur', 'Dinosaur', 'legendary', 'A friendly T-rex suit with tail and spikes.', 'Kuyruklu ve dikenli sevimli T-rex kostümü.', ['glasses', 'back', 'wings']],
  ['fire_warrior', 'Fire Warrior', 'legendary', 'Ember armour with a burning crest.', 'Yanan armalı kor zırh.', []],
  ['ice_guardian', 'Ice Guardian', 'legendary', 'Frosted armour with crystal shoulders.', 'Kristal omuzlu buzlu zırh.', []],
  ['space_explorer', 'Space Explorer', 'epic', 'A sleek explorer suit with a bubble helmet.', 'Kabarcık kasklı şık kaşif giysisi.', ['glasses']],
  ['royal_king', 'Royal King', 'mythic', 'Crown, ermine cape and a royal robe.', 'Taç, kakım pelerin ve kraliyet cübbesi.', ['back', 'wings']],
  ['businessman', 'Businessman', 'rare', 'Suit, tie and a briefcase.', 'Takım elbise, kravat ve evrak çantası.', ['back']],
  ['cowboy', 'Cowboy', 'rare', 'Stetson, vest, bandana and boots.', 'Kovboy şapkası, yelek, bandana ve çizmeler.', []],
  ['gladiator', 'Gladiator', 'epic', 'Bronze helmet, chest strap and a skirt of plates.', 'Bronz miğfer, göğüs kayışı ve plakalı etek.', []],
  ['clown', 'Clown', 'rare', 'Red nose, wild hair and giant shoes.', 'Kırmızı burun, çılgın saç ve dev ayakkabılar.', ['glasses']],
  ['detective', 'Detective', 'rare', 'Trench coat, deerstalker hat and a pipe.', 'Trençkot, avcı şapkası ve pipo.', []],
  ['neon_runner', 'Neon Runner', 'epic', 'Glowing neon stripes on a black runner suit.', 'Siyah koşucu giysisinde parlayan neon çizgiler.', []],
  ['viking', 'Viking', 'epic', 'Horned helmet, braided beard and fur.', 'Boynuzlu miğfer, örgülü sakal ve kürk.', []],
  ['pumpkin_head', 'Pumpkin Head', 'epic', 'A carved pumpkin head on a scarecrow body.', 'Korkuluk gövdesinde oyulmuş balkabağı kafa.', ['glasses']],
  ['dark_wizard', 'Dark Wizard', 'legendary', 'Hooded robe, glowing staff and runes.', 'Kapüşonlu cübbe, parlayan asa ve rünler.', ['back']],
  ['stone_golem', 'Stone Golem', 'mythic', 'A bulky body of mossy stone with glowing cracks.', 'Parlayan çatlaklı, yosunlu taştan iri gövde.', ['glasses', 'back', 'wings']],
];
COSTUMES.forEach(([k, n, r, en, tr, extra], i) => it('costume', k, n, r, { step: i % 5, desc: d(en, tr), blocks: [...COSTUME_BLOCKS, ...(extra ?? [])] }));
// Character costume with its own signature kill effect (granted with the costume, equipped with it by default).
it('costume', 'emerald_druid', 'Emerald Druid', 'legendary', {
  step: 3,
  desc: d('A forest druid: leaf mantle, moss cloak, an antler crown and hands glowing with green spirit light. Comes with the Emerald Spirit kill effect.', 'Bir orman druidi: yaprak omuzluk, yosun pelerin, boynuz taç ve yeşil ruh ışığıyla parlayan eller. Zümrüt Ruh yok etme efektiyle gelir.'),
  blocks: [...COSTUME_BLOCKS, 'glasses', 'back'],
  grants: ['elimFx.emerald_spirit'],
});

// ───────── motion styles ─────────
const WALKS: [string, string, Rarity | null][] = [
  ['default', 'Default Walk', null],
  ['robot', 'Robot Walk', 'rare'],
  ['zombie', 'Zombie Walk', 'rare'],
  ['moonwalk', 'Moonwalk', 'legendary'],
  ['penguin', 'Penguin Walk', 'uncommon'],
  ['prancing', 'Prancing Walk', 'uncommon'],
  ['cowboy', 'Cowboy Walk', 'uncommon'],
  ['sneaky', 'Sneaky Walk', 'rare'],
  ['bouncy', 'Bouncy Walk', 'uncommon'],
  ['royal', 'Royal Walk', 'epic'],
  ['military', 'Military March', 'rare'],
  ['ghost', 'Ghost Glide', 'epic'],
];
WALKS.forEach(([k, n, r], i) => it('walk', k, n, r ?? 'common', { free: !r, step: i % 4 }));
const RUNS: [string, string, Rarity | null][] = [
  ['default', 'Default Run', null],
  ['ninja', 'Ninja Run', 'epic'],
  ['funny', 'Funny Run', 'rare'],
  ['cartoon', 'Cartoon Sprint', 'legendary'],
];
RUNS.forEach(([k, n, r], i) => it('run', k, n, r ?? 'common', { free: !r, step: i % 4 }));
const PUSHES: [string, string, Rarity | null][] = [
  ['default', 'Default Push', null],
  ['sumo', 'Sumo Push', 'rare'],
  ['robot', 'Robot Push', 'rare'],
  ['boxer', 'Boxer Push', 'epic'],
  ['double_hand', 'Double Hand Push', 'uncommon'],
  ['cartoon', 'Cartoon Push', 'rare'],
  ['ninja_palm', 'Ninja Palm', 'epic'],
  ['shoulder', 'Shoulder Push', 'uncommon'],
];
PUSHES.forEach(([k, n, r], i) => it('push', k, n, r ?? 'common', { free: !r, step: i % 4 }));

// ───────── trails ─────────
const TRAILS: [string, string, Rarity | null][] = [
  ['world', 'World Default', null],
  ['fire', 'Fire Trail', 'rare'],
  ['ice', 'Ice Trail', 'rare'],
  ['rainbow', 'Rainbow Trail', 'epic'],
  ['neon', 'Neon Trail', 'rare'],
  ['cosmic', 'Cosmic Trail', 'epic'],
  ['lightning', 'Lightning Trail', 'legendary'],
  ['flower', 'Flower Trail', 'uncommon'],
  ['golden_coins', 'Golden Coins', 'legendary'],
  ['pixel', 'Pixel Trail', 'uncommon'],
  ['ghost', 'Ghost Trail', 'rare'],
  ['butterfly', 'Butterfly Trail', 'epic'],
  ['music', 'Music Notes', 'rare'],
  ['paint', 'Paint Trail', 'uncommon'],
  ['shadow', 'Shadow Trail', 'epic'],
  ['cloud', 'Cloud Trail', 'uncommon'],
];
TRAILS.forEach(([k, n, r], i) => it('trail', k, n, r ?? 'common', { free: !r, step: i % 4 }));
it('trail', 'stardust', 'Stardust Trail', 'epic', { unlock: { level: 12 } });

// ───────── victory animations & emotes ─────────
const VICTORIES: [string, string, Rarity | null][] = [
  ['cheer', 'Cheer', null],
  ['victory_dance', 'Victory Dance', 'rare'],
  ['golden_crown', 'Golden Crown', 'legendary'],
  ['champion_pose', 'Champion Pose', 'rare'],
  ['confetti', 'Confetti Celebration', 'epic'],
  ['robot_dance', 'Robot Dance', 'epic'],
  ['bow', 'Bow', 'uncommon'],
  ['floating_throne', 'Floating Throne', 'mythic'],
  ['fireworks', 'Fireworks', 'legendary'],
  ['backflip', 'Backflip', 'epic'],
  ['royal_salute', 'Royal Salute', 'rare'],
];
VICTORIES.forEach(([k, n, r], i) => it('victory', k, n, r ?? 'common', { free: !r, step: i % 4 }));
it('victory', 'level_twenty', 'Level 20 Spotlight', 'epic', { unlock: { level: 20 } });

const EMOTES: [string, string, Rarity | null][] = [
  ['wave', 'Wave', null],
  ['laugh', 'Laugh', 'common'],
  ['clap', 'Clap', 'common'],
  ['heart', 'Heart Hands', 'uncommon'],
  ['dance', 'Little Dance', 'uncommon'],
  ['facepalm', 'Facepalm', 'uncommon'],
  ['flex', 'Flex', 'rare'],
  ['salute', 'Salute', 'common'],
  ['gg', 'GG', 'rare'],
  ['shrug', 'Shrug', 'common'],
];
EMOTES.forEach(([k, n, r], i) => it('emote', k, n, r ?? 'common', { free: !r, step: i % 4 }));
it('emote', 'thumbs_up', 'Thumbs Up', 'uncommon', { unlock: { level: 3 } });
it('emote', 'evil_laugh', 'Evil Laugh', 'epic', { unlock: { achievement: 'triple_trouble' } });

// ───────── Kill Effects (80 + the standard fall; slot id stays elimFx) ─────────
it('elimFx', 'classic_fall', 'Classic Fall', 'common', { free: true, desc: d('Rivals you eliminate take the classic tumble into the void (standard).', 'Elediğin rakipler klasik şekilde boşluğa düşer (standart).') });
const FX: [EffectCollection, Rarity, [string, string, string, string][]][] = [
  ['elemental', 'rare', [
    ['fire_soul', 'Fire Soul', 'Rivals you eliminate burn up into a rising spirit of flame.', 'Elediğin rakipler yükselen bir alev ruhuna dönüşerek yanar.'],
    ['ice_shatter', 'Ice Shatter', 'Rivals you eliminate freeze solid and crack into ice shards.', 'Elediğin rakipler donar ve buz kırıklarına ayrılır.'],
    ['thunder_body', 'Thunder Body', 'Rivals you eliminate are struck by lightning and lit up from the inside.', 'Elediğin rakiplere yıldırım çarpar ve içten aydınlanır.'],
    ['lava_melt', 'Lava Melt', 'Rivals you eliminate melt into a glowing puddle.', 'Elediğin rakipler parlayan bir birikintiye dönüşerek erir.'],
    ['water_splash', 'Water Splash', 'Rivals you eliminate burst into a splash of water.', 'Elediğin rakipler bir su sıçramasına dönüşür.'],
    ['tornado', 'Tornado', 'Rivals you eliminate are spun up and away by a whirlwind.', 'Elediğin rakipler bir hortumla dönerek uçar.'],
    ['sandstorm', 'Sandstorm', 'Rivals you eliminate crumble into blowing sand.', 'Elediğin rakipler savrulan kuma dönüşüp dağılır.'],
    ['poison_cloud', 'Poison Cloud', 'Rivals you eliminate dissolve in a bubbling green cloud.', 'Elediğin rakipler köpüren yeşil bir bulutta çözülür.'],
    ['crystal_break', 'Crystal Break', 'Rivals you eliminate turn to crystal and splinter.', 'Elediğin rakipler kristale dönüşür ve parçalanır.'],
    ['earthquake', 'Earthquake', 'Rivals you eliminate are swallowed by a cracking rock fissure.', 'Elediğin rakipler çatlayan bir kaya yarığı tarafından yutulur.'],
  ]],
  ['cosmic', 'epic', [
    ['black_hole', 'Black Hole', 'Rivals you eliminate are pulled into a black hole.', 'Elediğin rakipler kara deliğe çekilir.'],
    ['alien_abduction', 'Alien Abduction', 'Rivals you eliminate are abducted by a UFO.', 'Elediğin rakipler bir UFO tarafından kaçırılır.'],
    ['supernova', 'Supernova', 'Rivals you eliminate collapse, then explode like a star.', 'Elediğin rakipler çöker, sonra bir yıldız gibi patlar.'],
    ['galaxy_dust', 'Galaxy Dust', 'Rivals you eliminate drift apart as spiralling star dust.', 'Elediğin rakipler sarmal yıldız tozu olarak dağılır.'],
    ['meteor_ride', 'Meteor Ride', 'Rivals you eliminate ride a meteor off into the sky.', 'Elediğin rakipler bir meteora binip gökyüzüne uçar.'],
    ['star_explosion', 'Star Explosion', 'Rivals you eliminate pop into a burst of five-point stars.', 'Elediğin rakipler beş köşeli yıldızlara patlar.'],
    ['wormhole', 'Wormhole', 'Rivals you eliminate slip through a ringed wormhole.', 'Elediğin rakipler halkalı bir solucan deliğinden kayıp gider.'],
    ['moon_gravity', 'Moon Gravity', 'Rivals you eliminate float away in slow-motion low gravity.', 'Elediğin rakipler ağır çekim düşük yerçekiminde süzülüp gider.'],
    ['solar_flare', 'Solar Flare', 'Rivals you eliminate erupt in a blinding solar arc.', 'Elediğin rakipler göz alıcı bir güneş patlamasıyla püskürür.'],
    ['cosmic_portal', 'Cosmic Portal', 'Rivals you eliminate fall into a swirling space portal.', 'Elediğin rakipler dönen bir uzay portalına düşer.'],
  ]],
  ['funny', 'uncommon', [
    ['banana_slip', 'Banana Slip', 'Rivals you eliminate slip on a banana peel, legs in the air.', 'Elediğin rakipler muz kabuğuna basar, bacakları havada kalır.'],
    ['chicken_escape', 'Chicken Escape', 'Rivals you eliminate turn into a chicken and run off.', 'Elediğin rakipler tavuğa dönüşür ve kaçar.'],
    ['toilet_flush', 'Toilet Flush', 'Rivals you eliminate get flushed down a giant toilet.', 'Elediğin rakipler dev bir klozete sifonlanır.'],
    ['popcorn_explosion', 'Popcorn Explosion', 'Rivals you eliminate pop into a cloud of popcorn.', 'Elediğin rakipler patlamış mısır bulutuna dönüşür.'],
    ['rubber_duck', 'Rubber Duck', 'Rivals you eliminate become a squeaky rubber duck.', 'Elediğin rakipler gıcırdayan bir lastik ördeğe dönüşür.'],
    ['rocket_launch', 'Rocket Launch', 'Rivals you eliminate get strapped to a rocket and launched.', 'Elediğin rakipler bir rokete bağlanıp fırlatılır.'],
    ['pizza_slice', 'Pizza Slice', 'Rivals you eliminate get squashed into a pizza slice.', 'Elediğin rakipler bir pizza dilimine dönüşür.'],
    ['balloon_pop', 'Balloon Pop', 'Rivals you eliminate inflate like a balloon and pop.', 'Elediğin rakipler balon gibi şişer ve patlar.'],
    ['clown_box', 'Clown Box', 'Rivals you eliminate spring out of a jack-in-the-box.', 'Elediğin rakipler yaylı bir sürpriz kutusundan fırlar.'],
    ['ragdoll_spin', 'Ragdoll Spin', 'Rivals you eliminate flop and spin like a ragdoll.', 'Elediğin rakipler bez bebek gibi savrulup döner.'],
  ]],
  ['digital', 'rare', [
    ['pixel_death', 'Pixel Death', 'Rivals you eliminate break into big falling pixels.', 'Elediğin rakipler büyük düşen piksellere ayrılır.'],
    ['glitch_delete', 'Glitch Delete', 'Rivals you eliminate glitch out and get deleted.', 'Elediğin rakipler bozulur ve silinir.'],
    ['matrix_dissolve', 'Matrix Dissolve', 'Rivals you eliminate dissolve into falling green code.', 'Elediğin rakipler düşen yeşil koda dönüşerek çözülür.'],
    ['blue_screen', 'Blue Screen', 'Rivals you eliminate crash into a blue error panel.', 'Elediğin rakipler mavi bir hata ekranıyla çöker.'],
    ['error_404', 'Error 404', 'Rivals you eliminate return Error 404: player not found.', 'Elediğin rakipler 404 hatası verir: oyuncu bulunamadı.'],
    ['hologram_fade', 'Hologram Fade', 'Rivals you eliminate flicker like a hologram and fade.', 'Elediğin rakipler hologram gibi titreyip kaybolur.'],
    ['system_shutdown', 'System Shutdown', 'Rivals you eliminate power down like an old TV.', 'Elediğin rakipler eski bir televizyon gibi kapanır.'],
    ['digital_virus', 'Digital Virus', 'Rivals you eliminate get infected and eaten by virus blocks.', 'Elediğin rakipler virüs blokları tarafından yenir.'],
    ['data_corruption', 'Data Corruption', 'Rivals you eliminate slice into shifting corrupted strips.', 'Elediğin rakipler kayan bozuk şeritlere bölünür.'],
    ['bit_explosion', 'Bit Explosion', 'Rivals you eliminate explode into flying ones and zeros.', 'Elediğin rakipler uçuşan bir ve sıfırlara patlar.'],
  ]],
  ['magic', 'epic', [
    ['butterfly_escape', 'Butterfly Escape', 'Rivals you eliminate turn into a flutter of butterflies.', 'Elediğin rakipler bir kelebek sürüsüne dönüşür.'],
    ['ghost_soul', 'Ghost Soul', 'The souls of rivals you eliminate float up out of their bodies.', 'Elediğin rakiplerin ruhu bedenden çıkıp yükselir.'],
    ['dark_portal', 'Dark Portal', 'Rivals you eliminate are dragged down by a dark portal.', 'Elediğin rakipler karanlık bir portal tarafından aşağı çekilir.'],
    ['magic_dust', 'Magic Dust', 'Rivals you eliminate sparkle away in glittering dust.', 'Elediğin rakipler parıldayan bir tozla kaybolur.'],
    ['phoenix_flame', 'Phoenix Flame', 'Rivals you eliminate are reborn as a phoenix that flies away.', 'Elediğin rakipler uçup giden bir anka kuşu olarak yeniden doğar.'],
    ['dragon_spirit', 'Dragon Spirit', 'A spirit dragon coils around rivals you eliminate and carries them off.', 'Bir ruh ejderhası elediğin rakiplere sarılıp onları alıp götürür.'],
    ['flower_bloom', 'Flower Bloom', 'Rivals you eliminate blossom into a flower patch.', 'Elediğin rakipler bir çiçek tarhına dönüşür.'],
    ['shadow_clone', 'Shadow Clone', 'Rivals you eliminate split into shadow clones that vanish.', 'Elediğin rakipler kaybolan gölge klonlara bölünür.'],
    ['rainbow_burst', 'Rainbow Burst', 'Rivals you eliminate burst into a rainbow arc.', 'Elediğin rakipler bir gökkuşağı yayına patlar.'],
    ['fairy_wings', 'Fairy Wings', 'Rivals you eliminate sprout fairy wings and flutter off.', 'Elediğin rakipler peri kanatları çıkarıp uçar.'],
  ]],
  ['luxury', 'legendary', [
    ['golden_statue', 'Golden Statue', 'Rivals you eliminate turn into a solid gold statue and sink.', 'Elediğin rakipler som altın bir heykele dönüşüp batar.'],
    ['diamond_rain', 'Diamond Rain', 'Rivals you eliminate shatter into a rain of diamonds.', 'Elediğin rakipler bir elmas yağmuruna dağılır.'],
    ['jackpot', 'Jackpot', 'Rivals you eliminate hit the jackpot — coins everywhere.', 'Elediğin rakipler büyük ikramiyeye dönüşür — her yer bozuk para.'],
    ['money_shower', 'Money Shower', 'Rivals you eliminate explode into fluttering banknotes.', 'Elediğin rakipler uçuşan banknotlara patlar.'],
    ['royal_crown', 'Royal Crown', 'A crown drops and rivals you eliminate fade away.', 'Bir taç düşer, elediğin rakipler kaybolur.'],
    ['golden_wings', 'Golden Wings', 'Golden wings lift rivals you eliminate gracefully away.', 'Altın kanatlar elediğin rakipleri zarifçe alıp götürür.'],
    ['treasure_chest', 'Treasure Chest', 'Rivals you eliminate get locked away in a treasure chest.', 'Elediğin rakipler bir hazine sandığına kilitlenir.'],
    ['ruby_shatter', 'Ruby Shatter', 'Rivals you eliminate turn to ruby and shatter.', 'Elediğin rakipler yakuta dönüşür ve parçalanır.'],
    ['platinum_burst', 'Platinum Burst', 'Rivals you eliminate burst in a cold platinum shockwave.', 'Elediğin rakipler soğuk bir platin şok dalgasıyla patlar.'],
    ['royal_ascension', 'Royal Ascension', 'Rivals you eliminate ascend on a beam of light with trumpets.', 'Elediğin rakipler borazanlar eşliğinde bir ışıkla yükselir.'],
  ]],
  ['cartoon', 'uncommon', [
    ['comic_boom', 'Comic Boom', 'BOOM! Rivals you eliminate vanish in a comic explosion bubble.', 'BOOM! Elediğin rakipler çizgi roman patlamasında kaybolur.'],
    ['spring_launch', 'Spring Launch', 'A spring pops up and launches rivals you eliminate.', 'Bir yay fırlar ve elediğin rakipleri fırlatır.'],
    ['bubble_prison', 'Bubble Prison', 'Rivals you eliminate are trapped in a bubble that floats away.', 'Elediğin rakipler uçup giden bir baloncuğa hapsolur.'],
    ['paper_plane', 'Paper Plane', 'Rivals you eliminate fold into a paper plane and glide off.', 'Elediğin rakipler kağıt uçağa katlanıp süzülür.'],
    ['squeaky_toy', 'Squeaky Toy', 'Rivals you eliminate squash flat with a squeak.', 'Elediğin rakipler gıcırtıyla yassılaşır.'],
    ['confetti_party', 'Confetti Party', 'Rivals you eliminate pop into a confetti party.', 'Elediğin rakipler bir konfeti partisine patlar.'],
    ['ink_splash', 'Ink Splash', 'Rivals you eliminate splat into a puddle of ink.', 'Elediğin rakipler bir mürekkep birikintisine dönüşür.'],
    ['toy_blocks', 'Toy Blocks', 'Rivals you eliminate fall apart into toy blocks.', 'Elediğin rakipler oyuncak bloklara dağılır.'],
    ['paint_explosion', 'Paint Explosion', 'Rivals you eliminate explode into splats of paint.', 'Elediğin rakipler boya lekelerine patlar.'],
    ['cardboard_cutout', 'Cardboard Cutout', 'Rivals you eliminate turn out to be cardboard cutouts.', 'Elediğin rakipler meğer karton maketmiş.'],
  ]],
  ['mystery', 'epic', [
    ['time_rewind', 'Time Rewind', 'Rivals you eliminate rewind out of existence.', 'Elediğin rakipler geriye sarılarak yok olur.'],
    ['mirror_break', 'Mirror Break', 'Rivals you eliminate shatter like a mirror image.', 'Elediğin rakipler bir ayna görüntüsü gibi kırılır.'],
    ['shadow_hands', 'Shadow Hands', 'Rivals you eliminate are pulled under by shadow hands.', 'Elediğin rakipler gölge eller tarafından aşağı çekilir.'],
    ['invisible_fade', 'Invisible Fade', 'Rivals you eliminate slowly turn invisible.', 'Elediğin rakipler yavaşça görünmez olur.'],
    ['gravity_reverse', 'Gravity Reverse', 'Rivals you eliminate fall up into the sky.', 'Elediğin rakipler gökyüzüne doğru düşer.'],
    ['puppet_strings', 'Puppet Strings', 'Rivals you eliminate are yanked away on puppet strings.', 'Elediğin rakipler kukla iplerine çekilip götürülür.'],
    ['dimension_rift', 'Dimension Rift', 'Rivals you eliminate are sliced away by a rift in space.', 'Elediğin rakipler uzaydaki bir yarıkla kesilip gider.'],
    ['smoke_clone', 'Smoke Clone', 'Rivals you eliminate turn out to be smoke decoys — poof.', 'Elediğin rakipler meğer duman yemiymiş — puf.'],
    ['origami_fold', 'Origami Fold', 'Rivals you eliminate fold into an origami crane.', 'Elediğin rakipler origami turnaya katlanır.'],
    ['chess_pieces', 'Chess Pieces', 'Rivals you eliminate become a fallen chess king.', 'Elediğin rakipler devrilmiş bir satranç şahına dönüşür.'],
  ]],
];
const FX_RARITY_BUMP: Record<string, Rarity> = {
  black_hole: 'legendary',
  supernova: 'legendary',
  alien_abduction: 'legendary',
  golden_statue: 'mythic',
  royal_ascension: 'mythic',
  jackpot: 'mythic',
  phoenix_flame: 'legendary',
  dragon_spirit: 'legendary',
  time_rewind: 'legendary',
  dimension_rift: 'legendary',
  lava_melt: 'epic',
  thunder_body: 'epic',
  error_404: 'epic',
  rocket_launch: 'rare',
  toilet_flush: 'rare',
  comic_boom: 'rare',
};
for (const [col, rarity, list] of FX)
  list.forEach(([k, n, en, tr], i) => it('elimFx', k, n, FX_RARITY_BUMP[k] ?? rarity, { collection: col, desc: d(en, tr), step: i % 5 }));
// Signature kill effect of the Emerald Druid costume (not sold alone: it comes with the costume).
it('elimFx', 'emerald_spirit', 'Emerald Spirit', 'legendary', {
  collection: 'signature',
  price: 0,
  grantedBy: 'costume.emerald_druid',
  desc: d('Rivals you eliminate are bound by a green rune ring and vines, held in the air and dissolve into green spirit light.', 'Elediğin rakipleri yeşil bir rün halkası ve sarmaşıklar sarar, havada tutar ve yeşil ruh ışığına çözer.'),
});

// ───────── profile: titles & banners ─────────
it('title', 'newcomer', 'Newcomer', 'common', { free: true });
for (const [k, n, r] of [
  ['sneaky', 'Sneaky', 'common'],
  ['chill', 'Chill', 'common'],
  ['menace', 'Menace', 'uncommon'],
  ['chaos_agent', 'Chaos Agent', 'rare'],
  ['block_lord', 'Block Lord', 'epic'],
] as [string, string, Rarity][])
  it('title', k, n, r);
for (const [k, n] of [
  ['rookie', 'Rookie'],
  ['block_star', 'Block Star'],
  ['party_royal', 'Party Royal'],
] as [string, string][])
  it('title', k, n, 'rare', { unlock: { level: LEVEL_REWARDS.find((x) => x.item === `title.${k}`)!.level } });
const ACH_TITLES: [string, string, string][] = [
  ['first_blood', 'First Blood', 'first_blood'],
  ['winner', 'Winner', 'first_victory'],
  ['betrayer', 'Betrayer', 'betrayal_master'],
  ['brawl_king', 'Brawl King', 'brawl_king'],
  ['collector', 'Collector', 'collector'],
  ['fashion_icon', 'Fashion Icon', 'fashion_icon'],
  ['legend', 'Legend', 'legendary_survivor'],
  ['finalist', 'Final Master', 'final_master'],
  ['close_call', 'Close Call Expert', 'close_call_expert'],
  ['veteran', 'Veteran', 'veteran'],
  ['destroyer', 'The Destroyer', 'destroyer'],
];
ACH_TITLES.forEach(([k, n, a]) => it('title', k, n, 'epic', { unlock: { achievement: a } }));

const BANNERS: [string, string, Rarity | null, string, string][] = [
  ['default', 'Block Blue', null, '#2b6cd6', '#173a7a'],
  ['lava', 'Lava Flow', 'uncommon', '#ff6a1f', '#7a1a08'],
  ['ocean', 'Deep Ocean', 'uncommon', '#1fb6ff', '#0b3a75'],
  ['neon', 'Neon Night', 'rare', '#ff2bd6', '#23005c'],
  ['candy', 'Candy Pop', 'rare', '#ff9ad5', '#7fd8ff'],
  ['gold', 'Pure Gold', 'legendary', '#ffd447', '#a8700b'],
];
BANNERS.forEach(([k, n, r, a, b], i) => it('banner', k, n, r ?? 'common', { free: !r, data: { a, b }, step: i % 4 }));
for (const [k, n, a, b, unlock] of [
  ['sunrise', 'Sunrise', '#ffb347', '#ff5e62', { level: 5 }],
  ['galaxy', 'Galaxy', '#6a5cff', '#0b0628', { level: 15 }],
  ['original', 'The Original', '#3ddc84', '#0d5c33', { achievement: 'the_original' }],
  ['betrayal', 'Betrayal', '#d7263d', '#1b0a10', { achievement: 'betrayal_master' }],
  ['veteran', 'Veteran', '#9aa7b8', '#232a36', { achievement: 'veteran' }],
] as [string, string, string, string, CosmeticItem['unlock']][])
  it('banner', k, n, 'epic', { unlock, data: { a, b } });

// ───────── what is actually built (renderer) ─────────
/**
 * Built items per slot. `true` = every item of the slot is built; a list = only those keys.
 * Updated phase by phase; unbuilt items stay unsellable and invalid for loadouts.
 */
export const BUILT: Partial<Record<Slot, true | string[]>> = {
  // P3 — modular avatar + costumes + profile items
  skin: true,
  hair: true,
  hairColor: true,
  face: true,
  top: true,
  bottom: true,
  shoes: true,
  hat: true,
  glasses: true,
  mask: true,
  back: true,
  wings: true,
  costume: true,
  title: true,
  banner: true,
  // defaults (their collections are built in later phases)
  // P6 — motion styles, trails, victory animations, emotes
  walk: true,
  run: true,
  push: true,
  trail: true,
  // P4 (first 24) + P6 (52, then all 80) — personal elimination effects
  elimFx: true,
  victory: true,
  emote: true,
};

function isBuilt(item: Omit<CosmeticItem, 'ready'>) {
  const b = BUILT[item.slot];
  if (b === true) return true;
  return !!b && b.includes(item.id.slice(item.slot.length + 1));
}

export const CATALOG: CosmeticItem[] = raw.map((x) => ({ ...x, ready: false }));
const byId = new Map<string, CosmeticItem>();
/** Recomputes `ready` flags (call after changing BUILT — done once at module load). */
export function refreshCatalog() {
  byId.clear();
  for (const x of CATALOG) {
    x.ready = isBuilt(x);
    byId.set(x.id, x);
  }
}
refreshCatalog();

export const itemById = (id: string): CosmeticItem | undefined => byId.get(id);

// Sanity: granted extras exist and point back at the item that grants them.
for (const x of CATALOG) for (const g of x.grants ?? []) if (byId.get(g)?.grantedBy !== x.id) throw new Error(`catalog: ${x.id} grants ${g} without grantedBy`);

// Sanity: every achievement / level reward item exists.
for (const a of ACHIEVEMENTS) for (const id of Object.values(a.items ?? {})) if (!byId.has(id)) throw new Error(`catalog: missing ${id}`);
for (const l of LEVEL_REWARDS) if (!byId.has(l.item)) throw new Error(`catalog: missing ${l.item}`);

// ───────── bundles (themed packs, a discount on what you do not own yet) ─────────
export const BUNDLES: Bundle[] = [
  { id: 'bundle.ninja', name: 'Shadow Ninja Pack', rarity: 'epic', discount: 0.25, items: ['costume.shadow_ninja', 'run.ninja', 'push.ninja_palm', 'trail.shadow', 'elimFx.shadow_clone'], desc: d('Everything a silent assassin needs.', 'Sessiz bir suikastçının ihtiyacı olan her şey.') },
  { id: 'bundle.cosmic', name: 'Cosmic Pack', rarity: 'legendary', discount: 0.25, items: ['costume.astronaut', 'trail.cosmic', 'elimFx.black_hole', 'elimFx.alien_abduction', 'wings.mech'], desc: d('Leave the planet in style.', 'Gezegeni tarzla terk et.') },
  { id: 'bundle.party', name: 'Party Animal Pack', rarity: 'rare', discount: 0.3, items: ['hat.party', 'emote.dance', 'victory.confetti', 'elimFx.confetti_party', 'trail.music'], desc: d('Every round is a party.', 'Her tur bir parti.') },
  { id: 'bundle.royal', name: 'Royal Pack', rarity: 'mythic', discount: 0.25, items: ['costume.royal_king', 'walk.royal', 'victory.floating_throne', 'elimFx.royal_ascension', 'banner.gold'], desc: d('Rule the blocks.', 'Bloklara hükmet.') },
  { id: 'bundle.robot', name: 'Robot Pack', rarity: 'legendary', discount: 0.25, items: ['costume.cyber_robot', 'walk.robot', 'push.robot', 'victory.robot_dance', 'elimFx.system_shutdown'], desc: d('Beep boop, betrayal mode on.', 'Bip bop, ihanet modu açık.') },
  { id: 'bundle.spooky', name: 'Spooky Pack', rarity: 'epic', discount: 0.3, items: ['costume.pumpkin_head', 'walk.zombie', 'trail.ghost', 'elimFx.ghost_soul', 'wings.bat'], desc: d('Haunt the arena.', 'Arenaya musallat ol.') },
];

/** Items that can be bought in the shop right now (a costume's signature extras come with the costume instead). */
export const purchasable = (x: CosmeticItem) => x.ready && !x.free && !x.unlock && !x.grantedBy && x.price > 0;

/** Bundle price for a player: the not-owned purchasable items, discounted. 0 = nothing left to buy. */
export function bundlePrice(b: Bundle, owned: (id: string) => boolean): number {
  const rest = b.items.map(itemById).filter((x): x is CosmeticItem => !!x && purchasable(x) && !owned(x.id));
  const sum = rest.reduce((a, x) => a + x.price, 0);
  return Math.round((sum * (1 - b.discount)) / 50) * 50;
}

/** A bundle is sold only when every item in it is built. */
export const bundleReady = (b: Bundle) => b.items.every((id) => itemById(id)?.ready);
