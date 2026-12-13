/**
 * GameBalanceConfig — every tunable gameplay number in one place.
 *
 * Values were tuned with the bot simulator (`npm run simulate`, see docs/BALANCE-REPORT.md).
 * Bot simulations do NOT replace play-testing with real players: treat these as a starting point.
 */
import type { AttackType } from './attacks';

export const GameBalanceConfig = {
  movement: {
    /** Fixed simulation rate shared by client prediction, server and bots. */
    tickRate: 20,
    /** Walking speed presets (blocks per second) selectable in room settings. */
    speeds: { slow: 2.2, normal: 2.7, fast: 3.2 },
    defaultSpeed: 'normal' as const,
    sprintMultiplier: 1.5,
    /** Seconds of continuous sprint with a full bar. */
    staminaMax: 3,
    /** Stamina regained per second when not sprinting. */
    staminaRegenPerSec: 0.8,
    /** Pause after sprinting before stamina regenerates. */
    staminaRegenDelay: 0.4,
    /** Snappy start (blocks/s²): ~0.09 s to walking speed. */
    acceleration: 30,
    /** Short stop: ~0.12 blocks of slide from walking speed after releasing the keys. */
    deceleration: 32,
    /** Radius of the footprint used for support checks (blocks). */
    footRadius: 0.12,
    /** Max distance per physics sub-step (prevents skipping over gaps at high speed). */
    maxSubstep: 0.1,
    /** Inputs the server accepts ahead of real time (absorbs jitter). */
    inputBurst: 6,
    maxInputsPerMessage: 12,
  },

  /** Secret movement length by number of LIVING players (seconds). */
  roundTime: {
    byAlive: [
      { maxAlive: 3, seconds: 6 },
      { maxAlive: 6, seconds: 9 },
      { maxAlive: 10, seconds: 12 },
    ],
    suddenDeathSeconds: 5,
    minSeconds: 5,
    /** −1 s after this many rounds in a row without eliminations. */
    stallRoundsForFaster: 2,
    /** −1 s when every living player has fewer walkable blocks than this. */
    crampedBlocksPerPlayer: 4,
    /** −1 s once the match runs longer than this (seconds). */
    lateMatchSeconds: 150,
  },

  phases: {
    countdownMs: 3000,
    /** Observation: everyone visible at their start position, roles assigned privately. */
    observeMs: 2000,
    freezeMs: 450,
    revealMs: 850,
    dangerMs: 900,
    collapseMs: 1400,
    roundResultMs: 1300,
    gameOverAutoLobbyMs: 90_000,
  },

  attacks: {
    /** 'classic' = single block only (default). 'mixed' = experimental attack shapes. */
    defaultMode: 'classic' as const,
    mixedWeights: { single: 34, double: 24, triple: 14, square: 10, cross: 8, diagonal: 10 } as Record<AttackType, number>,
    suddenDeathWeights: { single: 0, double: 30, triple: 25, square: 25, cross: 20, diagonal: 0 } as Record<AttackType, number>,
    /** Final duel in sudden death: medium attacks only, so one blow rarely wipes out both players (fewer draws). */
    suddenDeathDuelWeights: { single: 20, double: 45, triple: 20, square: 0, cross: 0, diagonal: 15 } as Record<AttackType, number>,
    /** Optional rule: the destroyer's target locks this many seconds before the end (0 = off). */
    lockLastSeconds: 2,
  },

  suddenDeath: {
    /** Starts after this many rounds in a row without anyone being eliminated… */
    afterStallRounds: 5,
    /** …or once the match is this old (seconds)… */
    afterMatchSeconds: 300,
    /** …or from this round on. */
    afterRound: 20,
    /** The outer ring of the platform is announced a full round ahead and collapses with the attack. */
    shrinkPlatform: true,
    /** Shrink on the 1st sudden-death round, then every N-th one. */
    shrinkEvery: 2,
    /** Never shrink below this many walkable blocks per living player. */
    minBlocksPerPlayer: 4,
  },

  /** Secret destroyer selection (server only; never sent to clients). */
  roles: {
    /** weight = 1 + roundsWithoutDestroyer × waitWeight … */
    waitWeight: 0.75,
    /** … capped at maxWeight. */
    maxWeight: 6,
    /** A player can be the destroyer at most this many rounds in a row (if anyone else is alive). */
    maxConsecutive: 2,
  },
  /**
   * Final Showdown: the last two players on the last standing block push each other (server only).
   * Presses are counted in fixed server-time windows; every window accepts at most
   * maxPressRate × windowMs / 1000 presses per player (same cap for keyboard and touch).
   */
  showdown: {
    introMs: 4500,
    duelMs: 30_000,
    /** Presses that arrive this long after the duel clock ends still count (network transit). */
    lateGraceMs: 120,
    resultMs: 3500,
    maxPressRate: 15,
    windowMs: 200,
    /** Press lead that pushes the opponent off the block (offset reaches ±1). */
    leadToWin: 24,
    /** Bot press rates (presses / s) by difficulty — bots use the same validated press path. */
    botRate: { easy: 6, normal: 9, hard: 12 },
    // ── Block Brawl (2–10 players on one unreachable block). The FINAL brawl uses duelMs / introMs /
    // resultMs above; LOCAL brawls (other players alive elsewhere) are shorter and do not end the match.
    localIntroMs: 3000,
    localResultMs: 2500,
    /** Local brawl clock: base + per extra player, capped (2 players 10 s … 10 players 15 s). */
    localBaseMs: 10_000,
    localPerPlayerMs: 625,
    localMaxMs: 15_000,
    /** Weakest-player eliminations happen in the first `elimShare` of the clock (3+ players). */
    elimShare: 0.6,
    minIntervalMs: 1500,
    maxIntervalMs: 5000,
    /** Exact-tie resolution window (only the tied players' presses count). */
    tiebreakMs: 1500,
    /** Presses below the group mean (cumulative) that push a player off the block in the ring stage. */
    pushDeficit: 14,
  },
  match: {
    /** Hard end: after this many rounds or this much time, survivors share a draw. */
    maxRounds: 40,
    maxMatchSeconds: 600,
  },
} as const;

export type BalanceConfig = typeof GameBalanceConfig;
