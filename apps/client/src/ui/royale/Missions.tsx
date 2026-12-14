import { useEffect, useState } from 'react';
import { ACHIEVEMENTS, itemById, LEVEL_REWARDS } from '@bb/shared';
import { rewards } from '../../data';
import { questDef } from '../../data/rewards';
import { useProfile } from '../../store/profile';
import { celebrate } from '../../store/rewards';
import { useSettings } from '../../store/settings';
import { usePT } from './progressText';
import { TopBar } from './common';
import { itemIcon, useRT } from './text';

function untilUtc(kind: 'day' | 'week') {
  const now = new Date();
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  if (kind === 'week') end.setUTCDate(end.getUTCDate() + ((7 - ((now.getUTCDay() + 6) % 7) - 1 + 7) % 7));
  const ms = end.getTime() - now.getTime();
  return [Math.floor(ms / 3600000), Math.floor((ms % 3600000) / 60000)] as const;
}

/** Daily + weekly missions with one-time claims (demo, local). */
export function Missions() {
  const t = usePT();
  const rt = useRT();
  const lang = useSettings((s) => (s.lang === 'tr' ? 'tr' : 'en'));
  const save = useProfile((s) => s.save);
  const [, force] = useState(0);
  useEffect(() => {
    void rewards.refresh(Date.now());
    const id = setInterval(() => force((x) => x + 1), 30_000);
    return () => clearInterval(id);
  }, []);
  const level = useProfile((s) => s.level);
  const claim = async (id: string) => {
    const r = await rewards.claimQuest(id, Date.now());
    if (r.ok) celebrate({ levelUps: r.levelUps, achievements: r.achievements, newItems: r.items, collections: [] });
  };
  const section = (kind: 'day' | 'week', title: string, list: typeof save.quests.daily.list) => {
    const [h, m] = untilUtc(kind);
    return (
      <section className="missions-col">
        <div className="missions-head">
          <h2>{title}</h2>
          <span className="sm">{t.resetsIn(h, m)}</span>
        </div>
        {list.map((q) => {
          const def = questDef(q.id);
          if (!def) return null;
          const done = q.progress >= def.goal;
          return (
            <div key={q.id} className={`mission${done ? ' done' : ''}${q.claimed ? ' claimed' : ''}`} data-testid="mission" data-id={q.id}>
              <div className="mission-main">
                <div className="mission-text">{def.text[lang]}</div>
                <div className="xpbar big">
                  <i style={{ width: `${(100 * Math.min(q.progress, def.goal)) / def.goal}%` }} />
                </div>
                <div className="sm">{t.progress(Math.min(q.progress, def.goal), def.goal)}</div>
              </div>
              <div className="mission-reward">
                <span className="coin-badge">
                  <i className="coin" aria-hidden />
                  {def.coins}
                </span>
                <span className="sm">+{def.xp} XP</span>
                {q.claimed ? (
                  <span className="pill">{t.claimed}</span>
                ) : (
                  <button className="btn orange small" disabled={!done} onClick={() => void claim(q.id)} data-testid="mission-claim">
                    {t.claim}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </section>
    );
  };
  return (
    <div className="royale-screen missions" data-testid="missions">
      <TopBar title={rt.missions} />
      <div className="royale-body missions-body">
        <p className="royale-note">{t.missionsNote}</p>
        <div className="missions-grid">
          {section('day', t.daily, save.quests.daily.list)}
          {section('week', t.weekly, save.quests.weekly.list)}
        </div>
        <section className="missions-col">
          <h2>{t.levelRewards}</h2>
          <div className="level-road">
            {LEVEL_REWARDS.map((r) => {
              const it = itemById(r.item);
              return (
                <div key={r.level} className={`road-step${level >= r.level ? ' got' : ''}`} title={it?.name}>
                  <b>{r.level}</b>
                  <span className="glyph">{it ? itemIcon(it.id, it.slot) : '🎁'}</span>
                  <span className="sm">{it?.name}</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

/** Achievements with tiers and their rewards (auto-granted). */
export function Achievements() {
  const t = usePT();
  const rt = useRT();
  const lang = useSettings((s) => (s.lang === 'tr' ? 'tr' : 'en'));
  const save = useProfile((s) => s.save);
  const total = ACHIEVEMENTS.reduce((a, x) => a + x.tiers.length, 0);
  const got = ACHIEVEMENTS.reduce((a, x) => a + (save.achievements[x.id]?.tier ?? 0), 0);
  return (
    <div className="royale-screen achievements" data-testid="achievements">
      <TopBar title={rt.achievements} />
      <div className="royale-body">
        <p className="royale-note">
          {t.achievementsNote} · {t.progress(got, total)}
        </p>
        <div className="ach-grid">
          {ACHIEVEMENTS.map((a) => {
            const st = save.achievements[a.id] ?? { progress: 0, tier: 0 };
            const maxed = st.tier >= a.tiers.length;
            const goal = a.tiers[Math.min(st.tier, a.tiers.length - 1)];
            const nextItem = a.items?.[Math.min(st.tier, a.tiers.length - 1)];
            const item = nextItem ? itemById(nextItem) : undefined;
            return (
              <div key={a.id} className={`ach${maxed ? ' maxed' : ''}${st.tier > 0 ? ' some' : ''}`} data-testid="achievement" data-id={a.id} data-tier={st.tier}>
                <div className="ach-medal">{maxed ? '🏆' : st.tier > 0 ? '🥇' : '🔒'}</div>
                <div className="ach-main">
                  <div className="ach-name">
                    {a.name}
                    {a.tiers.length > 1 && (
                      <span className="sm">
                        {' '}
                        · {t.tier(Math.min(st.tier + (maxed ? 0 : 1), a.tiers.length))}/{a.tiers.length}
                      </span>
                    )}
                  </div>
                  <div className="sm">{a.text[lang]}</div>
                  <div className="xpbar">
                    <i style={{ width: `${maxed ? 100 : (100 * Math.min(st.progress, goal)) / goal}%` }} />
                  </div>
                  <div className="sm">{maxed ? t.completed : t.progress(Math.min(st.progress, goal), goal)}</div>
                </div>
                {!maxed && (
                  <div className="ach-reward">
                    <span className="coin-badge">
                      <i className="coin" aria-hidden />
                      {a.coins[st.tier]}
                    </span>
                    {item && (
                      <span className="sm" title={item.name}>
                        {itemIcon(item.id, item.slot)} {item.name}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
