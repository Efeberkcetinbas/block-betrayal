import { useEffect } from 'react';
import { itemById } from '@bb/shared';
import { audio } from '../../audio/AudioManager';
import { useRewards, type Celebration } from '../../store/rewards';
import { useSettings } from '../../store/settings';
import { usePT } from './progressText';
import { useCeremonyActive } from '../VictoryCeremony';
import { RARITY_COLOR, itemIcon, useRT } from './text';

/**
 * Level-up / unlock / achievement / collection celebrations, one at a time on top of any screen.
 * Each closes by itself (or on click). Reduced Motion: no burst animation, same information.
 */
export function Celebrations() {
  const queue = useRewards((s) => s.queue);
  const ceremony = useCeremonyActive();
  const cur = queue[0];
  // Reward banners wait for the Victory Ceremony (the winner has the screen first).
  if (!cur || ceremony) return null;
  return <One key={cur.id} c={cur} more={queue.length - 1} />;
}

function One({ c, more }: { c: Celebration; more: number }) {
  const t = usePT();
  const rt = useRT();
  const reduced = useSettings((s) => s.reducedMotion);
  const pop = useRewards((s) => s.pop);
  useEffect(() => {
    audio.synth(
      c.kind === 'level'
        ? [
            { tone: 523, at: 0, dur: 0.12, type: 'square', vol: 0.5 },
            { tone: 659, at: 0.1, dur: 0.12, type: 'square', vol: 0.5 },
            { tone: 784, at: 0.2, dur: 0.12, type: 'square', vol: 0.5 },
            { tone: 1047, at: 0.3, dur: 0.4, type: 'triangle' },
          ]
        : [
            { tone: 880, at: 0, dur: 0.1, type: 'triangle' },
            { tone: 1320, at: 0.08, dur: 0.3, type: 'sine', slide: 1760 },
          ],
      1.4,
    );
    const id = setTimeout(() => pop(c.id), c.kind === 'level' ? 3200 : 2600);
    return () => clearTimeout(id);
  }, [c, pop]);
  const item = c.item ? itemById(c.item) : undefined;
  let head = '';
  let title = c.title;
  if (c.kind === 'level') {
    head = t.levelUp(Number(c.title));
    title = '';
  } else if (c.kind === 'achievement') {
    head = t.achievementUnlocked;
    title = `${c.title}${c.detail && c.detail !== '1' ? ` · ${t.tier(Number(c.detail))}` : ''}`;
  } else if (c.kind === 'collection') {
    head = t.collectionDone;
    title = rt.collections[c.title] ?? c.title;
  } else if (c.kind === 'item') {
    head = t.newItem;
    title = item?.name ?? c.title;
  } else if (c.kind === 'first') {
    head = c.title === 'firstWin' ? t.firstWin : t.firstMatch;
    title = '';
  }
  return (
    <div className={`celebrate ${c.kind}${reduced ? ' still' : ''}`} data-testid="celebration" data-kind={c.kind} role="status">
      {!reduced && <div className="celebrate-burst" aria-hidden />}
      <div className="celebrate-card" onClick={() => pop(c.id)} style={item ? { borderColor: RARITY_COLOR[item.rarity] } : undefined}>
        <div className="celebrate-head">{head}</div>
        {c.kind === 'level' && <div className="celebrate-level">{c.title}</div>}
        {title && <div className="celebrate-title">{title}</div>}
        {item && (
          <div className="celebrate-item">
            <span className="glyph">{itemIcon(item.id, item.slot)}</span>
            <span>{item.name}</span>
          </div>
        )}
        {!!c.coins && (
          <div className="coin-badge">
            <i className="coin" aria-hidden />+{c.coins}
          </div>
        )}
        {more > 0 && <div className="sm">{t.more(more)}</div>}
      </div>
    </div>
  );
}
