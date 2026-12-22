/**
 * P15 Game Mode registry. Every mode runs on the same GameEngine (rooms, sockets, physics, secrecy, cosmetics,
 * effects, rewards, reconnect, spectators, rematch); a ModeDef only says WHICH rules apply. The server reads the
 * mode from the room settings it validated itself — a client can never choose its own rules.
 *
 * `ready: false` = not playable in this build (listed as "coming soon", refused by the server).
 */
import { GameBalanceConfig } from "./balance";
import type { MapId } from "./types";

export type ModeId =
  | "classic"
  | "chaos"
  | "brawl_royale"
  | "team"
  | "speed"
  | "powerup"
  | "madness"
  | "tournament"
  | "infection";
export const MODE_IDS: ModeId[] = [
  "classic",
  "chaos",
  "brawl_royale",
  "team",
  "speed",
  "powerup",
  "madness",
  "tournament",
  "infection",
];

export type TeamId = "red" | "blue";
export const TEAM_IDS: TeamId[] = ["red", "blue"];

/** Room settings a mode uses (the lobby disables the others and says why). */
export type ModeSettingKey =
  | "map"
  | "gridSize"
  | "moveSeconds"
  | "moveSpeed"
  | "sprint"
  | "suddenDeath"
  | "attackMode"
  | "targetLock"
  | "edgeFalling"
  | "botDifficulty"
  | "teamSize"
  | "series"
  | "boutSeconds"
  | "infectionRounds"
  | "madnessEdge"
  | "tournamentLength"
  | "tournamentModes";

/** How the secret destroyers of a round are drawn. */
export type DestroyerPolicy = "single" | "chaos" | "teams" | "infection";
export type BrawlPolicy = "normal" | "team" | "off" | "only";
export type HudFeature =
  | "destroyerCount"
  | "teams"
  | "power"
  | "modifier"
  | "series"
  | "tournament"
  | "infection";

export interface ModeText {
  name: string;
  short: string;
  /** Kind of play, e.g. "Hidden betrayal". */
  kind: string;
  rules: string[];
}

export interface ModeDef {
  id: ModeId;
  ready: boolean;
  icon: string;
  /** Accent colour of the mode (cards, lobby, HUD, banners). */
  color: string;
  minPlayers: number;
  maxPlayers: number;
  /** Equal Red / Blue teams of 2–5. */
  teams: boolean;
  /** Individual placements (comparable across matches — eligible for tournaments). */
  individual: boolean;
  practice: boolean;
  bots: boolean;
  destroyers: DestroyerPolicy;
  brawls: BrawlPolicy;
  powers: boolean;
  modifiers: boolean;
  /** Settings the mode uses; everything else is fixed by the mode. */
  settings: ModeSettingKey[];
  maps: "all" | MapId[];
  hud: HudFeature[];
  /**
   * Reward policy (client demo economy): coins / XP of a match are scaled by mul and by how long the match
   * really lasted (min(1, seconds / fullRewardSec)), so very short modes can't out-earn the others.
   */
  rewards: { mul: number; fullRewardSec: number };
  text: { tr: ModeText; en: ModeText };
}

const CORE: ModeSettingKey[] = [
  "map",
  "gridSize",
  "moveSpeed",
  "sprint",
  "edgeFalling",
  "botDifficulty",
];
const ROUNDS: ModeSettingKey[] = [
  ...CORE,
  "moveSeconds",
  "suddenDeath",
  "attackMode",
  "targetLock",
];

export const MODES: Record<ModeId, ModeDef> = {
  classic: {
    id: "classic",
    ready: true,
    icon: "🧱",
    color: "#ff7a1a",
    minPlayers: 2,
    maxPlayers: 10,
    teams: false,
    individual: true,
    practice: true,
    bots: true,
    destroyers: "single",
    brawls: "normal",
    powers: false,
    modifiers: false,
    settings: ROUNDS,
    maps: "all",
    hud: [],
    rewards: { mul: 1, fullRewardSec: 90 },
    text: {
      tr: {
        name: "Classic",
        short: "Bir gizli ebe, tek hayatta kalan.",
        kind: "Gizli ihanet",
        rules: [
          "Her tur bir oyuncu gizlice ebe olur.",
          "Ebe blok seçer, diğerleri gizlice kaçar.",
          "Bloklar yıkılınca üzerindekiler düşer.",
          "Son hayatta kalan kazanır.",
        ],
      },
      en: {
        name: "Classic",
        short: "One hidden destroyer, one survivor.",
        kind: "Hidden betrayal",
        rules: [
          "Each round one player secretly becomes the destroyer.",
          "The destroyer picks blocks, everyone else moves in secret.",
          "Players on destroyed blocks fall.",
          "The last one standing wins.",
        ],
      },
    },
  },
  chaos: {
    id: "chaos",
    ready: true,
    icon: "🌪️",
    color: "#ff3d6e",
    minPlayers: 5,
    maxPlayers: 10,
    teams: false,
    individual: true,
    practice: true,
    bots: true,
    destroyers: "chaos",
    brawls: "normal",
    powers: false,
    modifiers: false,
    settings: ROUNDS,
    maps: "all",
    hud: ["destroyerCount"],
    rewards: { mul: 1, fullRewardSec: 90 },
    text: {
      tr: {
        name: "Chaos",
        short: "Aynı turda 2–3 gizli ebe.",
        kind: "Kaotik ihanet",
        rules: [
          "5–7 kişide 2, 8–10 kişide 3 gizli ebe (2–4 kişide 1).",
          "Ebeler birbirini bilmez; herkes kendi hedefini seçer.",
          "Bütün saldırılar aynı anda düşer; ebeler de düşebilir.",
          "Son hayatta kalan kazanır.",
        ],
      },
      en: {
        name: "Chaos",
        short: "2–3 hidden destroyers in the same round.",
        kind: "Chaotic betrayal",
        rules: [
          "2 hidden destroyers at 5–7 players, 3 at 8–10 (1 at 2–4).",
          "Destroyers don’t know each other; each picks their own target.",
          "All attacks land at the same time; destroyers can fall too.",
          "The last one standing wins.",
        ],
      },
    },
  },
  brawl_royale: {
    id: "brawl_royale",
    ready: true,
    icon: "🥊",
    color: "#ffb02e",
    minPlayers: 2,
    maxPlayers: 10,
    teams: false,
    individual: true,
    practice: true,
    bots: true,
    destroyers: "single",
    brawls: "only",
    powers: false,
    modifiers: false,
    settings: ["map", "botDifficulty", "series", "boutSeconds"],
    maps: "all",
    hud: ["series"],
    rewards: { mul: 0.8, fullRewardSec: 75 },
    text: {
      tr: {
        name: "Brawl Royale",
        short: "Herkes tek blokta: it, düşür, kazan.",
        kind: "İtiş mücadelesi",
        rules: [
          "Gizli hareket ve ebe yok: 3 saniyelik geri sayım, sonra itiş.",
          "PC: SPACE · Mobil: PUSH (saniyede en çok 15 geçerli basış).",
          "Son iki oyuncu Final Showdown yapar.",
          "Tek maç, Best of 3 veya Best of 5.",
        ],
      },
      en: {
        name: "Brawl Royale",
        short: "Everyone on one block: push, drop, win.",
        kind: "Push brawl",
        rules: [
          "No secret phase, no destroyer: 3-second countdown, then push.",
          "PC: SPACE · Mobile: PUSH (at most 15 valid presses per second).",
          "The last two play the Final Showdown.",
          "Single bout, best of 3 or best of 5.",
        ],
      },
    },
  },
  team: {
    id: "team",
    ready: true,
    icon: "⚔️",
    color: "#5aa8ff",
    minPlayers: 4,
    maxPlayers: 10,
    teams: true,
    individual: false,
    practice: true,
    bots: true,
    destroyers: "teams",
    brawls: "team",
    powers: false,
    modifiers: false,
    settings: [...ROUNDS, "teamSize"],
    maps: "all",
    hud: ["teams", "destroyerCount"],
    rewards: { mul: 1, fullRewardSec: 120 },
    text: {
      tr: {
        name: "Team Betrayal",
        short: "Kırmızı ve Mavi: 2v2 – 5v5.",
        kind: "Takım ihaneti",
        rules: [
          "Her takımdan bir gizli ebe (bir takımda tek kişi kalınca herkese tek ebe).",
          "Ebe takım arkadaşlarına da gizlidir; yıkım takım ayırmaz.",
          "Takım arkadaşını elemek ödül kazandırmaz.",
          "Rakip takımın hepsi elenince takımın kazanır.",
        ],
      },
      en: {
        name: "Team Betrayal",
        short: "Red vs Blue: 2v2 – 5v5.",
        kind: "Team betrayal",
        rules: [
          "One hidden destroyer per team (one for everyone once a team is down to one player).",
          "Destroyers stay hidden from teammates too; destruction hits both teams.",
          "Eliminating a teammate gives no reward.",
          "Your team wins when every opponent is out.",
        ],
      },
    },
  },
  speed: {
    id: "speed",
    ready: true,
    icon: "⚡",
    color: "#2ee6c8",
    minPlayers: 2,
    maxPlayers: 10,
    teams: false,
    individual: true,
    practice: true,
    bots: true,
    destroyers: "single",
    brawls: "normal",
    powers: false,
    modifiers: false,
    settings: [...CORE, "suddenDeath", "attackMode", "targetLock"],
    maps: "all",
    hud: [],
    rewards: { mul: 0.9, fullRewardSec: 75 },
    text: {
      tr: {
        name: "Speed",
        short: "5–7 saniyelik turlar, hızlı karar.",
        kind: "Refleks",
        rules: [
          "Gizli hareket 5–7 saniye; kısa reveal ve bekleme.",
          "Sudden Death daha erken başlar.",
          "Block Brawl ve Final Showdown daha kısa.",
          "Son hayatta kalan kazanır.",
        ],
      },
      en: {
        name: "Speed",
        short: "5–7 second rounds, quick decisions.",
        kind: "Reflex",
        rules: [
          "Secret movement 5–7 s; short reveal and pauses.",
          "Sudden death starts earlier.",
          "Shorter Block Brawl and Final Showdown.",
          "The last one standing wins.",
        ],
      },
    },
  },
  powerup: {
    id: "powerup",
    ready: false,
    icon: "🔋",
    color: "#b46bff",
    minPlayers: 2,
    maxPlayers: 10,
    teams: false,
    individual: true,
    practice: true,
    bots: true,
    destroyers: "single",
    brawls: "normal",
    powers: true,
    modifiers: false,
    settings: ROUNDS,
    maps: "all",
    hud: ["power"],
    rewards: { mul: 1, fullRewardSec: 120 },
    text: {
      tr: {
        name: "Power-Up",
        short: "Sınırlı kullanımlı yeteneklerle Classic.",
        kind: "Yetenek",
        rules: [
          "Herkes bir güçle başlar; her 2 turda gücü olmayan herkes yenisini alır.",
          "Aynı anda en fazla bir güç; mağazayla ilgisi yok.",
          "PC: F · Mobil: POWER. Sunucu doğrular.",
          "Son hayatta kalan kazanır.",
        ],
      },
      en: {
        name: "Power-Up",
        short: "Classic with limited-use abilities.",
        kind: "Abilities",
        rules: [
          "Everyone starts with one power; every 2 rounds everyone without one gets a new one.",
          "One power at a time; nothing to do with the shop.",
          "PC: F · Mobile: POWER. The server validates every use.",
          "The last one standing wins.",
        ],
      },
    },
  },
  madness: {
    id: "madness",
    ready: false,
    icon: "🎲",
    color: "#ff4fd8",
    minPlayers: 2,
    maxPlayers: 10,
    teams: false,
    individual: true,
    practice: true,
    bots: true,
    destroyers: "single",
    brawls: "normal",
    powers: false,
    modifiers: true,
    settings: [...ROUNDS, "madnessEdge"],
    maps: "all",
    hud: ["modifier"],
    rewards: { mul: 1, fullRewardSec: 100 },
    text: {
      tr: {
        name: "Random Madness",
        short: "Her tur yeni, sürpriz bir kural.",
        kind: "Sürpriz",
        rules: [
          "Her turun başında sunucu bir kural seçer ve herkese gösterir.",
          "Kural yalnızca o turda geçerlidir; aynı kural art arda gelmez.",
          "Kenar ayarını değiştiren kurallar oda sahibi izin verirse gelir.",
          "Son hayatta kalan kazanır.",
        ],
      },
      en: {
        name: "Random Madness",
        short: "A new surprise rule every round.",
        kind: "Surprise",
        rules: [
          "At the start of each round the server picks a rule and shows it to everyone.",
          "It only lasts that round; the same rule never comes twice in a row.",
          "Rules that change Edge Falling only come if the host allows it.",
          "The last one standing wins.",
        ],
      },
    },
  },
  tournament: {
    id: "tournament",
    ready: false,
    icon: "🏆",
    color: "#ffd23f",
    minPlayers: 3,
    maxPlayers: 10,
    teams: false,
    individual: true,
    practice: true,
    bots: true,
    destroyers: "single",
    brawls: "normal",
    powers: false,
    modifiers: false,
    settings: [...CORE, "tournamentLength", "tournamentModes"],
    maps: "all",
    hud: ["tournament"],
    rewards: { mul: 1, fullRewardSec: 90 },
    text: {
      tr: {
        name: "Tournament",
        short: "Aynı odada 3, 5 veya 10 maçlık şampiyona.",
        kind: "Şampiyona",
        rules: [
          "Bireysel modlar sırayla oynanır; oda kodu tekrar girilmez.",
          "Puan: 1. 15 · 2. 12 · 3. 10 · 4. 8 … 10. 1 (eşit sıra = ortalama).",
          "Eşitlik: galibiyet, ikincilik, sonraki dereceler; tam eşitlikte ortak şampiyon.",
          "Sonda ilk üç için podyum.",
        ],
      },
      en: {
        name: "Tournament",
        short: "A 3, 5 or 10-match championship in one room.",
        kind: "Championship",
        rules: [
          "Individual modes are played in turn; nobody re-enters a room code.",
          "Points: 1st 15 · 2nd 12 · 3rd 10 · 4th 8 … 10th 1 (shared place = average).",
          "Ties: wins, then 2nd places, then the next places; a full tie = co-champions.",
          "A podium for the top three at the end.",
        ],
      },
    },
  },
  infection: {
    id: "infection",
    ready: false,
    icon: "🧟",
    color: "#4be37a",
    minPlayers: 3,
    maxPlayers: 10,
    teams: false,
    individual: false,
    practice: true,
    bots: true,
    destroyers: "infection",
    brawls: "off",
    powers: false,
    modifiers: false,
    settings: [...CORE, "attackMode", "infectionRounds"],
    maps: "all",
    hud: ["infection"],
    rewards: { mul: 1, fullRewardSec: 120 },
    text: {
      tr: {
        name: "Infection",
        short: "Elenen hayatta kalan enfekte olur ve geri döner.",
        kind: "Hayatta kalma",
        rules: [
          "Bir oyuncu enfekte başlar; en fazla iki enfekte gizlice saldırır.",
          "Düşen hayatta kalan (saldırı, kenar veya küçülme) enfekte olur ve sonraki tur doğar.",
          "Enfekteler bütün hayatta kalanları çevirirse kazanır.",
          "Tur sınırına kadar biri hayatta kalırsa Survivor kazanır.",
        ],
      },
      en: {
        name: "Infection",
        short: "Fallen survivors turn infected and come back.",
        kind: "Survival",
        rules: [
          "One player starts infected; at most two infected attack in secret.",
          "A survivor who falls (attack, edge or shrink) turns infected and respawns next round.",
          "The infected win once every survivor is turned.",
          "Survivors win if one is still standing at the round limit.",
        ],
      },
    },
  },
};

/** Modes whose placements are comparable (Tournament uses only these). */
export const TOURNAMENT_MODES: ModeId[] = MODE_IDS.filter(
  (m) => MODES[m].individual && m !== "tournament",
);

export const modeOf = (mode: string | undefined | null): ModeDef =>
  MODES[(mode ?? "classic") as ModeId] ?? MODES.classic;

/** Chaos: number of hidden destroyers for a number of living players. */
export function chaosDestroyers(alive: number): number {
  const rows = GameBalanceConfig.modes.chaos.destroyersByAlive;
  return (rows.find((r) => alive <= r.maxAlive) ?? rows[rows.length - 1])
    .destroyers;
}

/**
 * Brawl Royale arena (presentation): the brawl block is drawn as a 3×3 island (5×5 from 6 fighters) and the ring is
 * shown 3× (5×) larger around its centre, so up to 10 fighters stand apart. The server model (progress to the edge, presses, results) is the same
 * one-block Block Brawl — only the drawing is scaled.
 */
export const brawlArenaScale = (
  matchMode: ModeId | undefined | null,
  fighters = 2,
) => (matchMode !== "brawl_royale" ? 1 : fighters >= 6 ? 5 : 3);
