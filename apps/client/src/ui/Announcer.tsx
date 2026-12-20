import { useEffect, useRef, useState } from 'react';
import type { GameplayMoment, PublicRoomState } from '@bb/shared';
import { useT } from '../i18n';
import { useGame } from '../store/game';
import { COLLAPSE_BREAK_AT } from '../three/Board';

/**
 * Short animated banners with a priority queue. Only ONE banner shows at a time; a more important
 * one replaces a less important one, stale items are dropped, and at most a couple of moments per
 * round are announced (the server already limits them). Everything shown here is public data that
 * is already visible at that phase — never the destroyer, never early eliminations.
 */
interface Banner {
  id: number;
  title: string;
  sub?: string;
  kind: 'start' | 'destroyed' | 'survived' | 'eliminated' | 'final' | 'moment' | 'winner' | 'draw';
  priority: number;
  ttl: number;
  at: number;
}

let nextId = 1;

function momentText(t: ReturnType<typeof useT>, m: GameplayMoment, room: PublicRoomState) {
  const names = m.playerIds.map((id) => room.players.find((p) => p.id === id)?.name.replace(/^BOT /, '') ?? '').filter(Boolean);
  return { title: t.moments[m.kind], sub: m.kind === 'closeCall' || m.kind === 'lastSecond' || m.kind === 'finalTwo' || m.kind === 'finalSurvivor' ? names.join(' · ') : undefined };
}

export function Announcer() {
  const t = useT();
  const room = useGame((s) => s.room)!;
  const playerId = useGame((s) => s.playerId);
  const [current, setCurrent] = useState<Banner | null>(null);
  const queue = useRef<Banner[]>([]);
  const seen = useRef<string>('');

  const push = (b: Omit<Banner, 'id' | 'at'>, delay = 0) => {
    const add = () => {
      const item = { ...b, id: nextId++, at: Date.now() };
      setCurrent((cur) => {
        if (!cur || item.priority >= cur.priority || Date.now() - cur.at > cur.ttl * 0.6) return item;
        queue.current.push(item);
        queue.current.sort((a, c) => c.priority - a.priority);
        return cur;
      });
    };
    if (delay) setTimeout(add, delay);
    else add();
  };

  // Advance / expire.
  useEffect(() => {
    if (!current) return;
    const id = setTimeout(() => {
      const now = Date.now();
      queue.current = queue.current.filter((q) => now - q.at < 2500);
      setCurrent(queue.current.shift() ?? null);
    }, current.ttl);
    return () => clearTimeout(id);
  }, [current]);

  // Phase-driven announcements (once per phase per round).
  useEffect(() => {
    const key = `${room.matchId}:${room.round}:${room.phase}`;
    if (seen.current === key) return;
    seen.current = key;
    const me = room.players.find((p) => p.id === playerId);
    switch (room.phase) {
      case 'MOVEMENT':
        push({ title: `${t.roundN} ${room.round}`, sub: t.go, kind: 'start', priority: 20, ttl: 900 });
        break;
      case 'COLLAPSE': {
        const n = (room.destruction?.targets.length ?? 0) + (room.destruction?.shrink.length ?? 0);
        if (n) push({ title: n > 1 ? t.blocksDestroyed : t.blockDestroyed, sub: room.effect ? t.effects[room.effect.id] : undefined, kind: 'destroyed', priority: 50, ttl: 1000 }, COLLAPSE_BREAK_AT * 1000 + 60);
        break;
      }
      case 'ROUND_RESULT': {
        const last = room.history[room.history.length - 1];
        const fallen = last ? [...last.eliminated, ...last.fellDuringMove] : [];
        if (me?.inMatch && fallen.includes(me.id)) push({ title: t.eliminatedBanner, kind: 'eliminated', priority: 90, ttl: 1200 });
        // Server-verified highlight moments (already limited and prioritized by the server).
        room.moments.forEach((m, i) => {
          const { title, sub } = momentText(t, m, room);
          push({ title, sub, kind: m.kind === 'finalTwo' || m.kind === 'finalSurvivor' ? 'final' : 'moment', priority: m.kind === 'finalTwo' ? 80 : 60 - i, ttl: 1100 }, 150 + i * 80);
        });
        break;
      }
      case 'GAME_OVER': {
        const go = room.gameOver;
        if (go?.draw) push({ title: t.draw, kind: 'draw', priority: 100, ttl: 2200 });
        // A winner gets the Victory Ceremony banner instead (no duplicate announcement).
        else if (go?.winnerId && !go.ceremony) push({ title: t.winnerBanner, sub: room.players.find((p) => p.id === go.winnerId)?.name.replace(/^BOT /, ''), kind: 'winner', priority: 100, ttl: 2400 });
        break;
      }
    }
  }, [room, playerId, t]);

  if (!current) return null;
  return (
    <div className="announcer" aria-live="polite">
      <div key={current.id} className={`banner ${current.kind}`} data-testid="announcer" data-kind={current.kind}>
        <b>{current.title}</b>
        {current.sub && <span>{current.sub}</span>}
      </div>
    </div>
  );
}
