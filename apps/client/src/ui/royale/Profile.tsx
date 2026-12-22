import { useState } from 'react';
import { CATALOG, itemById, RARITIES, WORLDS, type MapId } from '@bb/shared';
import { data } from '../../data';
import { collectionProgress } from '../../data/services';
import { useProfile } from '../../store/profile';
import { useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { usePT } from './progressText';
import { PlayerCard, titleName } from './PlayerCard';
import { RarityTag, TopBar } from './common';
import { itemIcon, useRT } from './text';
import { ModeStatsTable } from '../modes/ModeStats';

const dur = (ms: number) => {
  const m = Math.round(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, '0')}`;
const COLLS = ['elemental', 'cosmic', 'funny', 'digital', 'magic', 'luxury', 'cartoon', 'mystery'];

/** Local demo profile: stats, records, collection, recent matches (this browser only). */
export function Profile() {
  const t = usePT();
  const rt = useRT();
  const lang = useSettings((s) => s.lang);
  const save = useProfile((s) => s.save);
  const owned = useProfile((s) => s.owned);
  const loadout = useProfile((s) => s.loadout);
  const [confirmReset, setConfirmReset] = useState(false);
  const s = save.stats;
  const all = collectionProgress(owned);
  const rarest = Object.keys(save.inventory.owned)
    .map((id) => itemById(id))
    .filter((x) => !!x)
    .sort((a, b) => RARITIES.indexOf(b!.rarity) - RARITIES.indexOf(a!.rarity) || b!.price - a!.price)[0];
  const banner = itemById(loadout.banner ?? '');
  const stat = (label: string, value: string | number) => (
    <div className="pstat" key={label}>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
  return (
    <div className="royale-screen profile" data-testid="profile">
      <TopBar title={rt.profile} />
      <div className="profile-panel">
        <PlayerCard big />
        <div className="profile-equip">
          <span>
            {t.prof.title}: <b>{titleName(loadout) || '—'}</b>
          </span>
          <span>
            {t.prof.banner}: <b>{banner?.name ?? '—'}</b>
          </span>
          <button className="btn small ghost" onClick={() => useUi.getState().go('locker')}>
            {t.prof.change}
          </button>
        </div>

        <h3>{t.prof.stats}</h3>
        <div className="pstats" data-testid="profile-stats" data-matches={s.matches}>
          {stat(t.prof.matches, s.matches)}
          {stat(t.prof.wins, s.wins)}
          {stat(t.prof.winRate, s.matches ? `${Math.round((100 * s.wins) / s.matches)}%` : '—')}
          {stat(t.prof.elims, s.elims)}
          {stat(t.prof.rounds, s.roundsSurvived)}
          {stat(t.prof.brawls, s.brawlWins)}
          {stat(t.prof.finals, s.finalWins)}
          {stat(t.prof.closeCalls, s.closeCalls)}
          {stat(t.prof.destroyer, s.timesDestroyer)}
          {stat(t.prof.multi, s.multiElims)}
          {stat(t.prof.playTime, dur(s.playMs))}
        </div>

        <ModeStatsTable />

        <h3>{t.prof.records}</h3>
        <div className="precords">
          <div>
            {t.records.mostElimsMatch}: <b>{s.records.mostElimsMatch}</b>
          </div>
          <div>
            {t.records.mostRoundsMatch}: <b>{s.records.mostRoundsMatch}</b>
          </div>
          <div>
            {t.records.longestMatchMs}: <b>{s.records.longestMatchMs ? mmss(s.records.longestMatchMs) : '—'}</b>
          </div>
          <div>
            {t.records.fastestWinMs}: <b>{s.records.fastestWinMs ? mmss(s.records.fastestWinMs) : '—'}</b>
          </div>
        </div>

        <h3>{t.prof.collection}</h3>
        <div className="locker-stats">
          <div>
            {rt.owns(all.have, all.total)} · {all.pct}%
          </div>
          <div className="bar">
            <i style={{ width: `${all.pct}%` }} />
          </div>
          <div className="coll-chips">
            {COLLS.map((c) => {
              const p = collectionProgress(owned, (id) => CATALOG.find((x) => x.id === id)?.collection === c);
              return (
                <span key={c} className={`chip${p.have === p.total ? ' done' : ''}`}>
                  {rt.collections[c]} {p.have}/{p.total}
                </span>
              );
            })}
          </div>
          {rarest && (
            <div className="rarest">
              {t.prof.rarest}: <span className="glyph">{itemIcon(rarest.id, rarest.slot)}</span> <b>{rarest.name}</b> <RarityTag item={rarest} />
            </div>
          )}
        </div>

        <h3>{t.prof.history}</h3>
        <div className="phistory">
          {save.history.length === 0 && <div className="sm">{t.prof.none}</div>}
          {[...save.history]
            .reverse()
            .slice(0, 10)
            .map((h) => (
              <div key={h.key} className={`phist${h.won ? ' won' : ''}`}>
                <span>{h.won ? '🏆' : '🎮'}</span>
                <span>{t.prof.place(h.place, h.players)}</span>
                <span className="sm">
                  {WORLDS[h.mapId as MapId]?.name[lang] ?? h.mapId}
                  {h.practice ? ` · ${t.prof.practice}` : ''}
                </span>
                <span className="coin-badge">
                  <i className="coin" aria-hidden />+{h.coins}
                </span>
                <span className="sm">+{h.xp} XP</span>
              </div>
            ))}
        </div>

        <p className="royale-note">{t.prof.local}</p>
        {!confirmReset ? (
          <button className="btn small ghost" onClick={() => setConfirmReset(true)} data-testid="profile-reset">
            {t.prof.reset}
          </button>
        ) : (
          <div className="reset-confirm">
            <span>{t.prof.resetConfirm}</span>
            <button
              className="btn small red"
              onClick={() => {
                void data.tx.reset(true);
                setConfirmReset(false);
              }}
              data-testid="profile-reset-ok"
            >
              {t.prof.reset}
            </button>
            <button className="btn small ghost" onClick={() => setConfirmReset(false)}>
              {rt.cancel}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
