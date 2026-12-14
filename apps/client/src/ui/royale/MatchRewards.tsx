import { useEffect, useState } from 'react';
import { itemById, levelFromXp } from '@bb/shared';
import { useRewards } from '../../store/rewards';
import { useSettings } from '../../store/settings';
import { usePT } from './progressText';
import { itemIcon } from './text';

/** End-of-match coins / XP screen (part of the game-over panel). Numbers come from the reward service. */
export function MatchRewards() {
  const t = usePT();
  const lang = useSettings((s) => s.lang);
  const s = useRewards((x) => x.last);
  const reduced = useSettings((x) => x.reducedMotion);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!s?.processed) return;
    if (reduced) return setShown(s.totalCoins);
    let raf = 0;
    const t0 = performance.now();
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / 1200);
      setShown(Math.round(s.totalCoins * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [s, reduced]);
  if (!s || !s.processed) return null;
  const after = levelFromXp(s.xpAfter);
  const pct = after.need ? (100 * after.into) / after.need : 100;
  return (
    <div className="match-rewards" data-testid="match-rewards" data-coins={s.totalCoins} data-xp={s.totalXp}>
      <h3>{t.rewardsTitle}</h3>
      <div className="mr-cols">
        <div className="mr-lines">
          {s.coins.map((l) => (
            <div key={l.label} className="mr-line">
              <span>{t.lines[l.label] ?? l.label}</span>
              <b>+{l.amount}</b>
            </div>
          ))}
          {s.matchCoins !== s.coins.reduce((a, l) => a + l.amount, 0) && (
            <div className="mr-line sub">
              <span>{s.practiceCapped ? t.cappedShort : t.practiceShort}</span>
              <b>= {s.matchCoins}</b>
            </div>
          )}
          {s.bonus.map((l) => (
            <div key={l.label} className="mr-line bonus">
              <span>{t.bonus[l.label] ?? l.label}</span>
              <b>+{l.amount}</b>
            </div>
          ))}
          <div className="mr-total">
            <span>{t.total}</span>
            <span className="coin-badge big" data-testid="reward-coins">
              <i className="coin" aria-hidden />+{shown.toLocaleString(lang)}
            </span>
          </div>
          {s.practiceCapped ? <div className="mr-note warn">{t.capped}</div> : s.matchCoins < s.coins.reduce((a, l) => a + l.amount, 0) ? <div className="mr-note">{t.practiceNote}</div> : null}
        </div>
        <div className="mr-xp">
          <div className="mr-level">
            <span className="lv">{s.levelAfter}</span>
            <div>
              <div className="sm">
                {t.level} · +{s.totalXp} {t.xp}
              </div>
              <div className="xpbar big">
                <i style={{ width: `${pct}%` }} />
              </div>
              <div className="sm">{t.progress(after.into, after.need)}</div>
            </div>
          </div>
          {s.levelUps.length > 0 && (
            <div className="mr-levelup" data-testid="reward-levelup">
              ⬆ {t.levelUp(s.levelAfter)}
            </div>
          )}
          {s.questsProgressed.length > 0 && (
            <div className="mr-quests">
              <div className="sm">{t.questProgress}</div>
              {s.questsProgressed.slice(0, 4).map((q) => (
                <div key={q.id} className={`mr-quest${q.done ? ' done' : ''}`}>
                  <span>{q.text[lang === 'tr' ? 'tr' : 'en']}</span>
                  <b>{q.done ? '✓' : `${q.progress}/${q.goal}`}</b>
                </div>
              ))}
            </div>
          )}
          {s.records.length > 0 && (
            <div className="mr-records">
              {s.records.map((r) => (
                <div key={r}>
                  🏅 {t.newRecord}: {t.records[r]}
                </div>
              ))}
            </div>
          )}
          {s.newItems.length > 0 && (
            <div className="mr-items">
              {s.newItems.map((id) => {
                const it = itemById(id);
                return it ? (
                  <span key={id} className="mr-item" title={it.name}>
                    {itemIcon(id, it.slot)} {it.name}
                  </span>
                ) : null;
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
