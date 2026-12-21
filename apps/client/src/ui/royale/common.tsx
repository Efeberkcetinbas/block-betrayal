import { useRef } from 'react';
import { itemById, type CosmeticItem } from '@bb/shared';
import { useProfile } from '../../store/profile';
import { useUi, type PreviewAnim } from '../../store/ui';
import { audio } from '../../audio/AudioManager';
import { itemIcon, RARITY_COLOR, useRT } from './text';

export function CoinBadge({ amount, big = false }: { amount?: number; big?: boolean }) {
  const coins = useProfile((s) => s.coins);
  return (
    <span className={`coin-badge${big ? ' big' : ''}`} data-testid="coins" data-coins={amount ?? coins}>
      <i className="coin" aria-hidden />
      {(amount ?? coins).toLocaleString()}
    </span>
  );
}

export function LevelBadge() {
  const level = useProfile((s) => s.level);
  const into = useProfile((s) => s.xpInto);
  const need = useProfile((s) => s.xpNeed);
  return (
    <span className="level-badge" data-testid="level" data-level={level}>
      <b>{level}</b>
      <span className="xpbar">
        <i style={{ width: need ? `${(100 * into) / need}%` : '100%' }} />
      </span>
    </span>
  );
}

export function TopBar({ title, onBack }: { title: string; onBack?: () => void }) {
  const t = useRT();
  return (
    <div className="royale-top">
      <button className="royale-back" onClick={onBack ?? (() => useUi.getState().go('home'))} data-testid="royale-back">
        ← {t.back}
      </button>
      <h1>{title}</h1>
      <div className="royale-top-right">
        <LevelBadge />
        <CoinBadge />
      </div>
    </div>
  );
}

export function RarityTag({ item }: { item: CosmeticItem }) {
  const t = useRT();
  return (
    <span className="rarity-tag" style={{ background: RARITY_COLOR[item.rarity] }}>
      {t.rarity[item.rarity]}
    </span>
  );
}

/** Colour swatch for items that are a colour (skin, hair colour, outfit, banner); else a glyph. */
export function ItemIcon({ item }: { item: CosmeticItem }) {
  const c = item.data?.color ?? item.data?.a;
  if (c)
    return (
      <span className="item-swatch" style={{ background: item.data?.b ? `linear-gradient(135deg, ${c}, ${item.data.b})` : String(c), borderColor: item.data?.trim ? String(item.data.trim) : undefined }} />
    );
  return <span className="item-glyph">{itemIcon(item.id, item.slot)}</span>;
}

export type TileState = 'equipped' | 'owned' | 'buy' | 'earn';
export function itemState(item: CosmeticItem, equippedId: string | null, owned: (id: string) => boolean): TileState {
  if (equippedId === item.id) return 'equipped';
  if (item.free || owned(item.id)) return 'owned';
  return item.unlock || item.grantedBy ? 'earn' : 'buy';
}

export function ItemTile({ item, state, selected, onClick, fav, isNew }: { item: CosmeticItem; state: TileState; selected?: boolean; onClick: () => void; fav?: boolean; isNew?: boolean }) {
  const t = useRT();
  return (
    <button
      className={`item-tile r-${item.rarity}${selected ? ' sel' : ''} st-${state}`}
      style={{ ['--rc' as string]: RARITY_COLOR[item.rarity] }}
      onClick={() => {
        audio.play('click');
        onClick();
      }}
      data-testid="item-tile"
      data-id={item.id}
      data-state={state}
      title={item.name}
    >
      <ItemIcon item={item} />
      <span className="item-name">{item.name}</span>
      <span className="item-foot">
        {state === 'equipped' ? (
          <span className="st eq">✓ {t.equipped}</span>
        ) : state === 'owned' ? (
          <span className="st own">{item.free ? t.free : t.owned}</span>
        ) : state === 'earn' ? (
          <span className="st earn">🔒</span>
        ) : (
          <span className="st price">
            <i className="coin" />
            {item.price.toLocaleString()}
          </span>
        )}
      </span>
      {fav && <span className="fav-dot">★</span>}
      {isNew && <span className="new-dot">NEW</span>}
    </button>
  );
}

export function unlockText(item: CosmeticItem, t: ReturnType<typeof useRT>) {
  if (item.unlock?.level) return t.earnLevel(item.unlock.level);
  if (item.unlock?.achievement) return t.earnAchievement(item.unlock.achievement.replace(/_/g, ' '));
  return '';
}

/** Animation preview buttons + rotation + drag area for the 3D pedestal. */
export function PreviewControls({ anims }: { anims: PreviewAnim[] }) {
  const t = useRT();
  const anim = useUi((s) => s.anim);
  return (
    <div className="preview-controls">
      <div className="anim-row">
        {anims.map((a) => (
          <button key={a} className={anim === a ? 'on' : ''} onClick={() => useUi.getState().play(a)} data-testid={`anim-${a}`}>
            {t.anims[a]}
          </button>
        ))}
      </div>
      <div className="rot-row">
        <button onClick={() => useUi.getState().rotate(-Math.PI / 4)} aria-label="rotate left" title={t.dragHint}>
          ⟲
        </button>
        <button onClick={() => useUi.getState().zoomBy(1 / 1.18)} aria-label="zoom out" data-testid="preview-zoom-out">
          －
        </button>
        <button onClick={() => useUi.getState().zoomBy(1.18)} aria-label="zoom in" data-testid="preview-zoom-in">
          ＋
        </button>
        <button onClick={() => useUi.getState().rotate(Math.PI / 4)} aria-label="rotate right" title={t.dragHint}>
          ⟳
        </button>
      </div>
      <span className="rot-hint">{t.dragHint}</span>
    </div>
  );
}

/**
 * Transparent area over the 3D view: horizontal drag rotates the pedestal (mouse + touch); the mouse wheel or a
 * two-finger pinch zooms the preview (P14.7).
 */
export function DragRotate() {
  const last = useRef<number | null>(null);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const spread = () => {
    const [a, b] = [...pts.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : null;
  };
  const end = (id: number) => {
    pts.current.delete(id);
    pinch.current = null;
    last.current = null;
  };
  return (
    <div
      className="drag-rotate"
      data-testid="drag-rotate"
      onWheel={(e) => useUi.getState().zoomBy(Math.exp(-e.deltaY * 0.0012))}
      onPointerDown={(e) => {
        pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        last.current = pts.current.size === 1 ? e.clientX : null;
        pinch.current = spread();
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!pts.current.has(e.pointerId)) return;
        pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.current.size >= 2) {
          const d = spread();
          if (d && pinch.current) useUi.getState().zoomBy(d / pinch.current);
          pinch.current = d;
          return;
        }
        if (last.current === null) return;
        useUi.getState().rotate((e.clientX - last.current) * 0.012);
        last.current = e.clientX;
      }}
      onPointerUp={(e) => end(e.pointerId)}
      onPointerCancel={(e) => end(e.pointerId)}
    />
  );
}

export const animForSlot = (slot: string): PreviewAnim =>
  ({ walk: 'walk', run: 'run', push: 'push', elimFx: 'elim', victory: 'victory', emote: 'emote', trail: 'trail' })[slot] as PreviewAnim ?? 'idle';

export const nameOf = (id: string | null) => (id ? (itemById(id)?.name ?? id) : '');
