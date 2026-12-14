import type { GameOverData } from '@bb/shared';
import { useGame } from '../../store/game';
import { usePT } from './progressText';

export interface Highlight {
  kind: 'win' | 'final' | 'brawl' | 'multi' | 'close' | 'survivor' | 'destroyer';
  value?: number;
}

/** My highlights of a finished match, derived only from the public game-over data. */
export function highlightsFor(go: GameOverData, me: string): Highlight[] {
  const r = go.rankings.find((x) => x.playerId === me);
  if (!r) return [];
  const out: Highlight[] = [];
  if (go.winnerId === me) out.push({ kind: 'win' });
  if (go.brawls?.some((b) => b.final && b.winnerId === me)) out.push({ kind: 'final' });
  const lb = go.brawls?.filter((b) => !b.final && b.winnerId === me).length ?? 0;
  if (lb) out.push({ kind: 'brawl', value: lb });
  const multi = Math.max(0, ...go.destroyerHistory.filter((h) => h.playerId === me).map((h) => h.eliminated?.length ?? 0));
  if (multi >= 2) out.push({ kind: 'multi', value: multi });
  if (r.stats.closeCalls) out.push({ kind: 'close', value: r.stats.closeCalls });
  if (r.stats.timesDestroyer) out.push({ kind: 'destroyer', value: r.stats.timesDestroyer });
  if (r.stats.roundsSurvived >= 3 && go.winnerId !== me) out.push({ kind: 'survivor', value: r.stats.roundsSurvived });
  return out.slice(0, 5);
}

const GLYPH: Record<Highlight['kind'], string> = { win: '🏆', final: '⚔️', brawl: '🥊', multi: '💥', close: '😅', survivor: '🛡️', destroyer: '💀' };

export function Highlights() {
  const t = usePT();
  const go = useGame((s) => s.room?.gameOver);
  const me = useGame((s) => s.playerId);
  if (!go || !me) return null;
  const list = highlightsFor(go, me);
  if (!list.length) return null;
  return (
    <div className="highlights" data-testid="highlights">
      {list.map((h) => (
        <div key={h.kind} className={`hl-card ${h.kind}`} data-kind={h.kind}>
          <span className="glyph">{GLYPH[h.kind]}</span>
          <b>{t.hl[h.kind]}</b>
          {h.value !== undefined && h.value > 1 && <span className="sm">×{h.value}</span>}
        </div>
      ))}
    </div>
  );
}
