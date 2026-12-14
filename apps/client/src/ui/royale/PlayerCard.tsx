import { itemById, type Loadout } from '@bb/shared';
import { useProfile } from '../../store/profile';
import { useSettings } from '../../store/settings';

/** Banner gradient (equipped banner item colours). */
export function bannerStyle(bannerId: string | null | undefined): React.CSSProperties {
  const d = itemById(bannerId ?? 'banner.default')?.data ?? {};
  const a = (d.a as string) ?? '#2b6cd6';
  const b = (d.b as string) ?? '#173a7a';
  return { background: `linear-gradient(120deg, ${a}, ${b})` };
}
export const titleName = (l: Pick<Loadout, 'title'> | null | undefined) => (l?.title ? (itemById(l.title)?.name ?? '') : '');

/** My player card: banner, level, name, title (main menu + profile). */
export function PlayerCard({ onClick, big = false }: { onClick?: () => void; big?: boolean }) {
  const name = useSettings((s) => s.name);
  const level = useProfile((s) => s.level);
  const into = useProfile((s) => s.xpInto);
  const need = useProfile((s) => s.xpNeed);
  const loadout = useProfile((s) => s.loadout);
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`player-card${big ? ' big' : ''}`} style={bannerStyle(loadout.banner)} onClick={onClick} data-testid="player-card" data-level={level}>
      <span className="pc-level">{level}</span>
      <span className="pc-main">
        <b className="pc-name">{name.trim() || 'Player'}</b>
        <span className="pc-title">{titleName(loadout)}</span>
        <span className="pc-xp">
          <i style={{ width: need ? `${(100 * into) / need}%` : '100%' }} />
        </span>
      </span>
    </Tag>
  );
}
