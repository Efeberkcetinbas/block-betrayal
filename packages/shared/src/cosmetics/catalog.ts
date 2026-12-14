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

// ───────── personal elimination effects (80 + default) ─────────
it('elimFx', 'classic_fall', 'Classic Fall', 'common', { free: true, desc: d('The original tumble into the void.', 'Boşluğa klasik düşüş.') });
const FX: [EffectCollection, Rarity, [string, string, string, string][]][] = [
  ['elemental', 'rare', [
    ['fire_soul', 'Fire Soul', 'Burns up into a rising spirit of flame.', 'Yükselen bir alev ruhuna dönüşerek yanar.'],
    ['ice_shatter', 'Ice Shatter', 'Freezes solid, then cracks into ice shards.', 'Donar, sonra buz kırıklarına ayrılır.'],
    ['thunder_body', 'Thunder Body', 'Struck and lit up from the inside.', 'Yıldırım çarpar, içten aydınlanır.'],
    ['lava_melt', 'Lava Melt', 'Melts into a glowing puddle.', 'Parlayan bir birikintiye dönüşerek erir.'],
    ['water_splash', 'Water Splash', 'Bursts into a splash of water.', 'Bir su sıçramasına dönüşür.'],
    ['tornado', 'Tornado', 'Spun up and away by a whirlwind.', 'Bir hortumla dönerek uçar.'],
    ['sandstorm', 'Sandstorm', 'Crumbles into blowing sand.', 'Savrulan kuma dönüşüp dağılır.'],
    ['poison_cloud', 'Poison Cloud', 'Dissolves in a bubbling green cloud.', 'Köpüren yeşil bir bulutta çözülür.'],
    ['crystal_break', 'Crystal Break', 'Turns to crystal and splinters.', 'Kristale dönüşür ve parçalanır.'],
    ['earthquake', 'Earthquake', 'Swallowed by a cracking rock fissure.', 'Çatlayan bir kaya yarığı tarafından yutulur.'],
  ]],
  ['cosmic', 'epic', [
    ['black_hole', 'Black Hole', 'Spaghettified into a tiny black hole.', 'Minik bir kara deliğe çekilir.'],
    ['alien_abduction', 'Alien Abduction', 'Beamed up by a UFO.', 'Bir UFO tarafından ışınlanır.'],
    ['supernova', 'Supernova', 'Collapses, then explodes like a star.', 'Çöker, sonra bir yıldız gibi patlar.'],
    ['galaxy_dust', 'Galaxy Dust', 'Drifts apart as spiralling star dust.', 'Sarmal yıldız tozu olarak dağılır.'],
    ['meteor_ride', 'Meteor Ride', 'Rides a meteor off into the sky.', 'Bir meteora binip gökyüzüne uçar.'],
    ['star_explosion', 'Star Explosion', 'Pops into a burst of five-point stars.', 'Beş köşeli yıldızlara patlar.'],
    ['wormhole', 'Wormhole', 'Slips through a ringed wormhole.', 'Halkalı bir solucan deliğinden kayar.'],
    ['moon_gravity', 'Moon Gravity', 'Floats away in slow-motion low gravity.', 'Ağır çekim düşük yerçekiminde süzülür.'],
    ['solar_flare', 'Solar Flare', 'Erupts in a blinding solar arc.', 'Göz alıcı bir güneş patlamasıyla püskürür.'],
    ['cosmic_portal', 'Cosmic Portal', 'Falls into a swirling space portal.', 'Dönen bir uzay portalına düşer.'],
  ]],
  ['funny', 'uncommon', [
    ['banana_slip', 'Banana Slip', 'Slips on a banana peel, legs in the air.', 'Muz kabuğuna basar, bacaklar havada.'],
    ['chicken_escape', 'Chicken Escape', 'Turns into a chicken and runs off.', 'Tavuğa dönüşür ve kaçar.'],
    ['toilet_flush', 'Toilet Flush', 'Flushed down a giant toilet.', 'Dev bir klozete sifonla gider.'],
    ['popcorn_explosion', 'Popcorn Explosion', 'Pops into a cloud of popcorn.', 'Patlamış mısır bulutuna patlar.'],
    ['rubber_duck', 'Rubber Duck', 'Becomes a squeaky rubber duck.', 'Gıcırdayan bir lastik ördeğe dönüşür.'],
    ['rocket_launch', 'Rocket Launch', 'Strapped to a rocket and launched.', 'Bir rokete bağlanıp fırlatılır.'],
    ['pizza_slice', 'Pizza Slice', 'Squashed into a pizza slice.', 'Bir pizza dilimine dönüşür.'],
    ['balloon_pop', 'Balloon Pop', 'Inflates like a balloon and pops.', 'Balon gibi şişer ve patlar.'],
    ['clown_box', 'Clown Box', 'Springs out of a jack-in-the-box.', 'Yaylı bir sürpriz kutusundan fırlar.'],
    ['ragdoll_spin', 'Ragdoll Spin', 'Flops and spins like a ragdoll.', 'Bez bebek gibi savrulup döner.'],
  ]],
  ['digital', 'rare', [
    ['pixel_death', 'Pixel Death', 'Breaks into big falling pixels.', 'Büyük düşen piksellere ayrılır.'],
    ['glitch_delete', 'Glitch Delete', 'Glitches out and gets deleted.', 'Bozulur ve silinir.'],
    ['matrix_dissolve', 'Matrix Dissolve', 'Dissolves into falling green code.', 'Düşen yeşil koda dönüşerek çözülür.'],
    ['blue_screen', 'Blue Screen', 'Crashes into a blue error panel.', 'Mavi bir hata ekranıyla çöker.'],
    ['error_404', 'Error 404', 'Player not found.', 'Oyuncu bulunamadı.'],
    ['hologram_fade', 'Hologram Fade', 'Flickers like a hologram and fades.', 'Hologram gibi titreyip kaybolur.'],
    ['system_shutdown', 'System Shutdown', 'Powers down like an old TV.', 'Eski bir televizyon gibi kapanır.'],
    ['digital_virus', 'Digital Virus', 'Infected and eaten by virus blocks.', 'Virüs blokları tarafından yenir.'],
    ['data_corruption', 'Data Corruption', 'Slices into shifting corrupted strips.', 'Kayan bozuk şeritlere bölünür.'],
    ['bit_explosion', 'Bit Explosion', 'Explodes into flying ones and zeros.', 'Uçuşan bir ve sıfırlara patlar.'],
  ]],
  ['magic', 'epic', [
    ['butterfly_escape', 'Butterfly Escape', 'Turns into a flutter of butterflies.', 'Bir kelebek sürüsüne dönüşür.'],
    ['ghost_soul', 'Ghost Soul', 'The soul floats up out of the body.', 'Ruh bedenden çıkıp yükselir.'],
    ['dark_portal', 'Dark Portal', 'Dragged down by a dark portal.', 'Karanlık bir portal tarafından aşağı çekilir.'],
    ['magic_dust', 'Magic Dust', 'Sparkles away in glittering dust.', 'Parıldayan bir tozla kaybolur.'],
    ['phoenix_flame', 'Phoenix Flame', 'Reborn as a phoenix that flies away.', 'Uçup giden bir anka kuşu olarak doğar.'],
    ['dragon_spirit', 'Dragon Spirit', 'A spirit dragon coils around and carries off.', 'Bir ruh ejderhası sarılıp alıp götürür.'],
    ['flower_bloom', 'Flower Bloom', 'Blossoms into a flower patch.', 'Bir çiçek tarhına dönüşür.'],
    ['shadow_clone', 'Shadow Clone', 'Splits into shadow clones that vanish.', 'Kaybolan gölge klonlara bölünür.'],
    ['rainbow_burst', 'Rainbow Burst', 'Bursts into a rainbow arc.', 'Bir gökkuşağı yayına patlar.'],
    ['fairy_wings', 'Fairy Wings', 'Sprouts fairy wings and flutters off.', 'Peri kanatları çıkarıp uçar.'],
  ]],
  ['luxury', 'legendary', [
    ['golden_statue', 'Golden Statue', 'Turns into a solid gold statue and sinks.', 'Som altın bir heykele dönüşüp batar.'],
    ['diamond_rain', 'Diamond Rain', 'Shatters into a rain of diamonds.', 'Bir elmas yağmuruna dağılır.'],
    ['jackpot', 'Jackpot', 'Hits the jackpot — coins everywhere.', 'Büyük ikramiye — her yer bozuk para.'],
    ['money_shower', 'Money Shower', 'Explodes into fluttering banknotes.', 'Uçuşan banknotlara patlar.'],
    ['royal_crown', 'Royal Crown', 'A crown drops, the royal fades away.', 'Bir taç düşer, kraliyet üyesi kaybolur.'],
    ['golden_wings', 'Golden Wings', 'Golden wings lift them gracefully away.', 'Altın kanatlar onu zarifçe kaldırır.'],
    ['treasure_chest', 'Treasure Chest', 'Locked away in a treasure chest.', 'Bir hazine sandığına kilitlenir.'],
    ['ruby_shatter', 'Ruby Shatter', 'Turns to ruby and shatters.', 'Yakuta dönüşür ve parçalanır.'],
    ['platinum_burst', 'Platinum Burst', 'A cold platinum shockwave burst.', 'Soğuk bir platin şok dalgasıyla patlar.'],
    ['royal_ascension', 'Royal Ascension', 'Ascends on a beam with trumpets.', 'Borazanlar eşliğinde bir ışıkla yükselir.'],
  ]],
  ['cartoon', 'uncommon', [
    ['comic_boom', 'Comic Boom', 'BOOM! A comic explosion bubble.', 'BOOM! Çizgi roman patlaması.'],
    ['spring_launch', 'Spring Launch', 'A spring pops up and launches them.', 'Bir yay fırlayıp onu fırlatır.'],
    ['bubble_prison', 'Bubble Prison', 'Trapped in a bubble that floats away.', 'Uçup giden bir baloncuğa hapsolur.'],
    ['paper_plane', 'Paper Plane', 'Folds into a paper plane and glides off.', 'Kağıt uçağa katlanıp süzülür.'],
    ['squeaky_toy', 'Squeaky Toy', 'Squashes flat with a squeak.', 'Gıcırtıyla yassılaşır.'],
    ['confetti_party', 'Confetti Party', 'Pops into a confetti party.', 'Bir konfeti partisine patlar.'],
    ['ink_splash', 'Ink Splash', 'Splats into a puddle of ink.', 'Bir mürekkep birikintisine sıçrar.'],
    ['toy_blocks', 'Toy Blocks', 'Falls apart into toy blocks.', 'Oyuncak bloklara dağılır.'],
    ['paint_explosion', 'Paint Explosion', 'Explodes into splats of paint.', 'Boya lekelerine patlar.'],
    ['cardboard_cutout', 'Cardboard Cutout', 'Was a cardboard cutout all along.', 'Meğer karton bir maketmiş.'],
  ]],
  ['mystery', 'epic', [
    ['time_rewind', 'Time Rewind', 'Rewinds out of existence.', 'Geriye sarılarak yok olur.'],
    ['mirror_break', 'Mirror Break', 'Shatters like a mirror image.', 'Bir ayna görüntüsü gibi kırılır.'],
    ['shadow_hands', 'Shadow Hands', 'Pulled under by shadow hands.', 'Gölge eller tarafından aşağı çekilir.'],
    ['invisible_fade', 'Invisible Fade', 'Slowly turns invisible.', 'Yavaşça görünmez olur.'],
    ['gravity_reverse', 'Gravity Reverse', 'Falls up into the sky.', 'Gökyüzüne doğru düşer.'],
    ['puppet_strings', 'Puppet Strings', 'Yanked away on puppet strings.', 'Kukla iplerine çekilip götürülür.'],
    ['dimension_rift', 'Dimension Rift', 'Sliced away by a rift in space.', 'Uzaydaki bir yarıkla kesilip gider.'],
    ['smoke_clone', 'Smoke Clone', 'Was a smoke decoy — poof.', 'Meğer duman yemiymiş — puf.'],
    ['origami_fold', 'Origami Fold', 'Folds itself into an origami crane.', 'Kendini origami turnaya katlar.'],
    ['chess_pieces', 'Chess Pieces', 'Becomes a fallen chess king.', 'Devrilmiş bir satranç şahına dönüşür.'],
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
  walk: ['default'],
  run: ['default'],
  push: ['default'],
  trail: ['world'],
  // P4 — personal elimination effects (first 24: 3 per collection)
  elimFx: ['classic_fall', 'fire_soul', 'ice_shatter', 'tornado', 'black_hole', 'alien_abduction', 'supernova', 'banana_slip', 'chicken_escape', 'rubber_duck', 'pixel_death', 'glitch_delete', 'error_404', 'butterfly_escape', 'ghost_soul', 'flower_bloom', 'golden_statue', 'jackpot', 'money_shower', 'comic_boom', 'bubble_prison', 'confetti_party', 'time_rewind', 'gravity_reverse', 'origami_fold'],
  victory: ['cheer'],
  emote: ['wave'],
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

/** Items that can be bought in the shop right now. */
export const purchasable = (x: CosmeticItem) => x.ready && !x.free && !x.unlock && x.price > 0;

/** Bundle price for a player: the not-owned purchasable items, discounted. 0 = nothing left to buy. */
export function bundlePrice(b: Bundle, owned: (id: string) => boolean): number {
  const rest = b.items.map(itemById).filter((x): x is CosmeticItem => !!x && purchasable(x) && !owned(x.id));
  const sum = rest.reduce((a, x) => a + x.price, 0);
  return Math.round((sum * (1 - b.discount)) / 50) * 50;
}

/** A bundle is sold only when every item in it is built. */
export const bundleReady = (b: Bundle) => b.items.every((id) => itemById(id)?.ready);
