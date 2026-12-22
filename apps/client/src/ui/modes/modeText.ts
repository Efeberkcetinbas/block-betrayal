/** P15 Game Modes — UI texts (TR / EN). Mode names, descriptions and rules come from the shared registry. */
import {
  MODES,
  MODIFIER_TEXT,
  POWERS,
  type ModeId,
  type ModifierId,
  type PowerId,
  type TeamId,
} from "@bb/shared";
import { useSettings } from "../../store/settings";

const en = {
  play: "PLAY",
  playSub: "9 game modes",
  title: "Game modes",
  back: "Back",
  players: (a: number, b: number) =>
    a === b ? `${a} players` : `${a}–${b} players`,
  teamsReq: "Equal Red / Blue teams (2v2 – 5v5)",
  noTeams: "Every player for themselves",
  practiceYes: "Practice with bots",
  practiceNo: "No practice",
  duration: "Typical match",
  durationBots: (lo: string, hi: string, n: number) =>
    `${lo}–${hi} (bot simulation, ${n} matches)`,
  durationUnknown: "not measured yet",
  kind: "Type",
  rules: "Rules",
  comingSoon: "Coming soon",
  notReadyHint: "Not playable in this version yet.",
  create: "Create room",
  join: "Join with code",
  practice: "Practice with bots",
  bots: "Bots",
  teamSize: "Team size",
  needsOnline: "Online rooms need the game server.",
  inviteHint: "After creating the room, share the invite link from the lobby.",
  // lobby
  modeLbl: "Game mode",
  changeMode: "Change mode",
  notInMode: "Not used in this mode",
  fixedByMode: "Set by the mode",
  series: "Series",
  seriesOpts: { 1: "Single bout", 3: "Best of 3", 5: "Best of 5" } as Record<
    number,
    string
  >,
  boutSeconds: "Bout clock",
  infectionRounds: "Round limit",
  madnessEdge: "Madness may change Edge Falling",
  madnessEdgeHint:
    "Allows EDGE DANGER for one round even though Edge Falling is OFF.",
  tournamentLength: "Matches",
  randomTournament: "Random (5)",
  tournamentModes: "Modes in the tournament",
  red: "Red Team",
  blue: "Blue Team",
  teamName: { red: "RED", blue: "BLUE" } as Record<TeamId, string>,
  joinTeam: "Join",
  autoBalance: "Balance teams",
  randomTeams: "Random teams",
  fillBots: "Fill with bots",
  uneven: (r: number, b: number) =>
    `Teams are uneven (${r} vs ${b}) — balance them or add bots to start.`,
  needMin: (n: number) => `This mode needs at least ${n} players.`,
  // HUD
  destroyers: (n: number) =>
    n === 1 ? "1 HIDDEN DESTROYER" : `${n} HIDDEN DESTROYERS`,
  chaosRound: "CHAOS ROUND",
  runnerMany: (n: number) =>
    `${n} hidden destroyers this round — nobody knows who. Move, and remember where everyone stood.`,
  destroyerMany: (n: number, cap: number | null) =>
    `You are one of ${n} — you don't know the others${cap ? ` · up to ${cap} block${cap > 1 ? "s" : ""}` : ""}. They might hit you too!`,
  attacks: (n: number) => `${n} attacks`,
  power: "POWER",
  powerKey: "F",
  powerActive: "active",
  powerReady: "ready",
  powerNone: "no power",
  powerTemp: "this round only",
  repairHint: "Tap a red-outlined destroyed block next to you to rebuild it.",
  bout: (n: number, of: number) => `BOUT ${n}/${of}`,
  firstTo: (n: number) => `first to ${n}`,
  tournament: "TOURNAMENT",
  matchOf: (i: number, n: number) => `Match ${i}/${n}`,
  standings: "Standings",
  pts: "pts",
  nextMatch: "Next match",
  nextMatchIn: (s: number) => `Next match in ${s}s`,
  champion: "CHAMPION",
  coChampions: "CO-CHAMPIONS",
  survivors: "Survivors",
  infected: "Infected",
  youInfected: "YOU ARE INFECTED",
  youSurvivor: "SURVIVE",
  roundLimit: (r: number, l: number) => `Round ${r}/${l}`,
  infectedGoal: "Turn every survivor. Stay alive to attack next round.",
  survivorGoal: "Stay standing until the round limit.",
  turned: "turned",
  teamWins: (t: string) => `${t} TEAM WINS`,
  mvp: "MVP",
  teamStats: "Team stats",
  elims: "Eliminations",
  friendly: "Friendly fire",
  alive: "Alive",
  survivorsWin: "SURVIVORS WIN",
  infectedWin: "INFECTION WINS",
  seriesWinner: "SERIES WINNER",
};

const tr: typeof en = {
  play: "OYNA",
  playSub: "9 oyun modu",
  title: "Oyun modları",
  back: "Geri",
  players: (a, b) => (a === b ? `${a} oyuncu` : `${a}–${b} oyuncu`),
  teamsReq: "Eşit Kırmızı / Mavi takımlar (2v2 – 5v5)",
  noTeams: "Herkes kendi için",
  practiceYes: "Botlarla pratik",
  practiceNo: "Pratik yok",
  duration: "Tipik maç",
  durationBots: (lo, hi, n) => `${lo}–${hi} (bot simülasyonu, ${n} maç)`,
  durationUnknown: "henüz ölçülmedi",
  kind: "Tür",
  rules: "Kurallar",
  comingSoon: "Yakında",
  notReadyHint: "Bu sürümde henüz oynanamaz.",
  create: "Oda oluştur",
  join: "Kodla katıl",
  practice: "Botlarla pratik",
  bots: "Bot",
  teamSize: "Takım boyutu",
  needsOnline: "Online odalar oyun sunucusunu gerektirir.",
  inviteHint: "Odayı kurduktan sonra davet bağlantısını lobiden paylaş.",
  modeLbl: "Oyun modu",
  changeMode: "Modu değiştir",
  notInMode: "Bu modda kullanılmaz",
  fixedByMode: "Mod belirler",
  series: "Seri",
  seriesOpts: { 1: "Tek mücadele", 3: "Best of 3", 5: "Best of 5" },
  boutSeconds: "Mücadele süresi",
  infectionRounds: "Tur sınırı",
  madnessEdge: "Madness kenar ayarını değiştirebilir",
  madnessEdgeHint:
    "Kenardan Düşme KAPALI olsa da tek turluk EDGE DANGER’a izin verir.",
  tournamentLength: "Maç sayısı",
  randomTournament: "Rastgele (5)",
  tournamentModes: "Turnuvadaki modlar",
  red: "Kırmızı Takım",
  blue: "Mavi Takım",
  teamName: { red: "KIRMIZI", blue: "MAVİ" },
  joinTeam: "Katıl",
  autoBalance: "Takımları dengele",
  randomTeams: "Rastgele takımlar",
  fillBots: "Botla tamamla",
  uneven: (r, b) =>
    `Takımlar eşit değil (${r} – ${b}) — başlamak için dengele veya bot ekle.`,
  needMin: (n) => `Bu mod en az ${n} oyuncu ister.`,
  destroyers: (n) => (n === 1 ? "1 GİZLİ EBE" : `${n} GİZLİ EBE`),
  chaosRound: "CHAOS TURU",
  runnerMany: (n) =>
    `Bu tur ${n} gizli ebe var — kim olduklarını kimse bilmiyor. Hareket et, herkesin yerini aklında tut.`,
  destroyerMany: (n, cap) =>
    `${n} ebeden birisin — diğerlerini bilmiyorsun${cap ? ` · en fazla ${cap} blok` : ""}. Seni de vurabilirler!`,
  attacks: (n) => `${n} saldırı`,
  power: "GÜÇ",
  powerKey: "F",
  powerActive: "aktif",
  powerReady: "hazır",
  powerNone: "güç yok",
  powerTemp: "yalnızca bu tur",
  repairHint: "Yanındaki kırmızı çerçeveli yıkık bloğa dokunarak onar.",
  bout: (n, of) => `MÜCADELE ${n}/${of}`,
  firstTo: (n) => `${n} galibiyet alan kazanır`,
  tournament: "TURNUVA",
  matchOf: (i, n) => `Maç ${i}/${n}`,
  standings: "Puan durumu",
  pts: "puan",
  nextMatch: "Sonraki maç",
  nextMatchIn: (s) => `Sonraki maç ${s} sn sonra`,
  champion: "ŞAMPİYON",
  coChampions: "ORTAK ŞAMPİYONLAR",
  survivors: "Hayatta kalanlar",
  infected: "Enfekte",
  youInfected: "ENFEKTE OLDUN",
  youSurvivor: "HAYATTA KAL",
  roundLimit: (r, l) => `Tur ${r}/${l}`,
  infectedGoal:
    "Bütün hayatta kalanları çevir. Ayakta kalırsan sonraki tur saldırabilirsin.",
  survivorGoal: "Tur sınırına kadar ayakta kal.",
  turned: "çevrildi",
  teamWins: (t) => `${t} TAKIM KAZANDI`,
  mvp: "MVP",
  teamStats: "Takım istatistikleri",
  elims: "Elemeler",
  friendly: "Dost ateşi",
  alive: "Hayatta",
  survivorsWin: "HAYATTA KALANLAR KAZANDI",
  infectedWin: "ENFEKSİYON KAZANDI",
  seriesWinner: "SERİ ŞAMPİYONU",
};

export type ModeTexts = typeof en;

export function useMT(): ModeTexts {
  return useSettings((s) => s.lang) === "tr" ? tr : en;
}
export const getMT = (): ModeTexts =>
  useSettings.getState().lang === "tr" ? tr : en;

export function modeName(id: ModeId | undefined, lang: "tr" | "en"): string {
  return MODES[id ?? "classic"]?.text[lang].name ?? "Classic";
}

export function modifierText(id: ModifierId, lang: "tr" | "en") {
  const m = MODIFIER_TEXT[id];
  return { icon: m.icon, title: m[lang][0], sub: m[lang][1] };
}

export function powerText(id: PowerId, lang: "tr" | "en") {
  const p = POWERS[id];
  return { icon: p.icon, name: p.name[lang], desc: p.desc[lang] };
}
