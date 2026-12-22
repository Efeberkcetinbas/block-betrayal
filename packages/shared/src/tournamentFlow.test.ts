import { describe, expect, it } from 'vitest';
import { botRoom } from './sim';
import { GameBalanceConfig } from './balance';

/** P15.10 Tournament on the real engine (bots, virtual clock): one room, several matches, server-side scoring. */
describe('P15.10 Tournament flow', () => {
  it('plays the scheduled modes in one room; standings after every match; podium at the end; back to the lobby', () => {
    const room = botRoom(4, { mode: 'tournament', tournamentLength: 3, tournamentModes: ['classic', 'speed'] }, 31, { humans: 1, capture: true });
    const e = room.engine;
    expect(e.startMatch('h0')).toBeNull();
    const modes: string[] = [];
    const totals: number[] = [];
    let lastIndex = -1;
    room.clock.runUntil(() => {
      if (e.phase === 'COUNTDOWN' && e.tour && e.tour.index !== lastIndex) {
        lastIndex = e.tour.index;
        modes.push(e.matchMode);
      }
      if (e.phase === 'GAME_OVER' && e.gameOver?.tournament && totals.length === e.gameOver.tournament.index) {
        const t = e.gameOver.tournament;
        totals.push(Object.values(t.points).reduce((a, b) => a + b, 0));
        if (!t.final) {
          // Lobby / settings are locked while the tournament runs; the next match comes by itself.
          expect(e.toLobby('h0')).toBe(e.ceremonyRunning() ? 'CEREMONY_RUNNING' : 'TOURNAMENT_RUNNING');
          expect(e.updateSettings('h0', { mode: 'classic' })).toBe('WRONG_PHASE');
          expect(e.tour!.nextAt).toBeGreaterThan(e.ceremonyUntil - 1);
        }
      }
      return e.phase === 'GAME_OVER' && !!e.gameOver?.tournament?.final;
    }, 6 * 3_600_000);
    expect(modes).toEqual(['classic', 'speed', 'classic']);
    // Every match hands out exactly the points of the places that were played (ties share, nothing created or lost).
    const pts = GameBalanceConfig.modes.tournament.points.slice(0, 4).reduce((a, b) => a + b, 0);
    for (const t of totals) expect(t).toBeCloseTo(pts, 1);
    const go = e.gameOver!;
    expect(go.tournament!.final).toBe(true);
    expect(go.ceremony?.kind).toBe('podium');
    expect(go.ceremony!.cast!.length).toBe(3);
    expect(go.ceremony!.cast![0].id).toBe(go.tournament!.standings[0].playerId);
    const sum = go.tournament!.standings.reduce((a, s) => a + s.points, 0);
    expect(sum).toBeCloseTo(3 * pts, 1);
    // After the finale the room goes back to the lobby (tournament cleared).
    room.clock.runUntil(() => e.phase === 'LOBBY', room.clock.t + 200_000);
    expect(e.tour).toBeNull();
  });

  it('the roster is fixed: a late joiner watches; a player who leaves keeps their points; the host can start the next match early', () => {
    const room = botRoom(4, { mode: 'tournament', tournamentLength: 3, tournamentModes: ['classic'] }, 7, { humans: 1 });
    const e = room.engine;
    e.startMatch('h0');
    room.clock.runUntil(() => e.phase === 'GAME_OVER', 3_600_000);
    e.addMember('late', 'Late');
    const leaver = e.tour!.roster.find((id) => id !== 'h0')!;
    const before = e.tournamentState()!.standings.find((s) => s.playerId === leaver)!.points;
    e.removeMember(leaver);
    room.clock.advance(Math.max(0, e.ceremonyUntil - room.clock.t + 1)); // the ceremony ends (no timer of its own)
    expect(e.phase).toBe('GAME_OVER');
    expect(e.playAgain('h0')).toBeNull(); // host: next match now
    expect(e.members.get('late')!.inMatch).toBe(false);
    room.clock.runUntil(() => e.phase === 'GAME_OVER', room.clock.t + 3_600_000);
    const st = e.tournamentState()!.standings;
    const l = st.find((s) => s.playerId === leaver)!;
    expect(l.left).toBe(true);
    expect(l.points).toBe(before);
    expect(st.find((s) => s.playerId === 'late')).toBeUndefined();
  });
});
