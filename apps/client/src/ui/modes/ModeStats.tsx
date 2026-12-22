/** P15.13 per-mode statistics on the profile (demo save, this browser only). */
import { MODES, MODE_IDS } from '@bb/shared';
import { useProfile } from '../../store/profile';
import { useSettings } from '../../store/settings';

const T = {
  en: {
    title: 'Game modes',
    mode: 'Mode',
    matches: 'Played',
    wins: 'Wins',
    rate: 'Win rate',
    elims: 'Elims',
    best: 'Best',
    extra: 'Special',
    none: 'Play a mode to see its stats here.',
  },
  tr: {
    title: 'Oyun modları',
    mode: 'Mod',
    matches: 'Maç',
    wins: 'Galibiyet',
    rate: 'Oran',
    elims: 'Eleme',
    best: 'En iyi',
    extra: 'Özel',
    none: 'İstatistikler için bir mod oyna.',
  },
};

export function ModeStatsTable() {
  const lang = useSettings((s) => s.lang);
  const save = useProfile((s) => s.save);
  const t = T[lang];
  const ms = save.modeStats;
  if (!ms) return null;
  const rows = MODE_IDS.filter((m) => ms[m]?.matches > 0);
  return (
    <>
      <h3>{t.title}</h3>
      {rows.length === 0 ? (
        <div className="sm">{t.none}</div>
      ) : (
        <table className="stats" data-testid="mode-stats">
          <thead>
            <tr>
              <th>{t.mode}</th>
              <th>{t.matches}</th>
              <th>{t.wins}</th>
              <th>{t.rate}</th>
              <th>{t.elims}</th>
              <th>{t.best}</th>
              <th>{t.extra}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => {
              const x = ms[m];
              const extra =
                m === 'team'
                  ? `⚔ ${x.teamWins}`
                  : m === 'infection'
                    ? `🧍 ${x.survivorWins} · 🧟 ${x.infectionWins}`
                    : m === 'tournament'
                      ? `🏆 ${x.tournamentWins}`
                      : m === 'brawl_royale'
                        ? `🥊 ${x.brawlWins}`
                        : x.brawlWins
                          ? `🥊 ${x.brawlWins}`
                          : '';
              return (
                <tr key={m}>
                  <td>
                    {MODES[m].icon} {MODES[m].text[lang].name}
                  </td>
                  <td>{x.matches}</td>
                  <td>{x.wins}</td>
                  <td>{x.matches ? `${Math.round((100 * x.wins) / x.matches)}%` : '—'}</td>
                  <td>{x.elims}</td>
                  <td>{x.bestPlace ? `#${x.bestPlace}` : '—'}</td>
                  <td>{extra}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
