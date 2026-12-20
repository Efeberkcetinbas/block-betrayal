import { useEffect, useMemo, useState } from 'react';
import { CATALOG, equip, itemById, purchasable, REQUIRED_SLOTS, type Loadout, type Slot } from '@bb/shared';
import { data, shop } from '../../data';
import { useProfile } from '../../store/profile';
import { useUi } from '../../store/ui';
import { useGame } from '../../store/game';
import { useSettings } from '../../store/settings';
import { audio } from '../../audio/AudioManager';
import { animForSlot, DragRotate, ItemTile, itemState, PreviewControls, RarityTag, TopBar, unlockText } from './common';
import { useRT } from './text';

/** Slots edited in the studio (profile items live in the Locker / Profile). */
export const STUDIO_SLOTS: Slot[] = ['costume', 'skin', 'hair', 'hairColor', 'face', 'top', 'bottom', 'shoes', 'hat', 'glasses', 'mask', 'back', 'wings', 'walk', 'run', 'push', 'trail', 'elimFx', 'victory', 'emote'];

/**
 * Avatar Studio: try anything on (live 3D, 360°), preview every animation / effect, save the look and up
 * to 6 presets. Saving keeps only items the player owns (free, bought or earned) — the rest is a try-on.
 */
export function AvatarStudio() {
  const t = useRT();
  const saved = useProfile((s) => s.loadout);
  const owned = useProfile((s) => s.owned);
  const presets = useProfile((s) => s.save.cosmetics.presets);
  const slot = useUi((s) => s.slot);
  const draft = useUi((s) => s.preview) ?? saved;
  const [selected, setSelected] = useState<string | null>(null);
  const [presetName, setPresetName] = useState('');
  const lang = useSettings((s) => s.lang);
  const coins = useProfile((s) => s.coins);
  const [armed, setArmed] = useState<string | null>(null);

  useEffect(() => {
    useUi.getState().setPreview({ ...useProfile.getState().loadout });
    useUi.getState().play('idle');
    return () => useUi.getState().setPreview(null);
  }, []);

  const items = useMemo(() => CATALOG.filter((x) => x.slot === slot && x.ready), [slot]);
  const soon = useMemo(() => CATALOG.filter((x) => x.slot === slot && !x.ready).length, [slot]);
  const unowned = Object.values(draft).filter((id) => id && !itemById(id)?.free && !owned(id));
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const sel = selected ? itemById(selected) : undefined;

  const tryOn = (s: Slot, id: string | null) => {
    useUi.getState().setPreview(equip(draft, s, id));
    setSelected(id);
    useUi.getState().play(animForSlot(s));
  };

  const save = async (l: Loadout) => {
    const had = Object.values(l).filter((id) => id && !itemById(id)?.free && !useProfile.getState().owned(id)).length;
    const out = await data.cosmetics.setLoadout(l);
    useUi.getState().setPreview({ ...out });
    audio.play(had ? 'click' : 'confirm');
    useGame.getState().toast(had ? t.savedOwnedOnly : t.saved, had ? 'info' : 'success');
  };

  return (
    <div className="royale-screen studio" data-testid="avatar-studio">
      <TopBar title={t.studio} />
      <DragRotate />
      <nav className="slot-tabs" data-testid="slot-tabs">
        {STUDIO_SLOTS.map((s) => (
          <button key={s} className={s === slot ? 'on' : ''} onClick={() => useUi.getState().setSlot(s)} data-testid={`slot-${s}`}>
            {t.slots[s]}
            {draft[s] && !itemById(draft[s]!)?.free && !owned(draft[s]!) && <i className="try-dot" />}
          </button>
        ))}
      </nav>
      <aside className="item-panel panel">
        <h3>
          {t.slots[slot]} <small>{items.length}</small>
        </h3>
        {slot === 'elimFx' && <p className="kill-note">🎯 {t.killNote}</p>}
        <div className="item-grid" data-testid="item-grid">
          {!REQUIRED_SLOTS.includes(slot) && (
            <button className={`item-tile none${draft[slot] === null ? ' sel st-equipped' : ''}`} onClick={() => tryOn(slot, null)} data-testid="item-none">
              <span className="item-glyph">∅</span>
              <span className="item-name">{t.none}</span>
            </button>
          )}
          {items.map((x) => (
            <ItemTile key={x.id} item={x} state={itemState(x, draft[slot], owned)} selected={selected === x.id} onClick={() => tryOn(slot, x.id)} />
          ))}
        </div>
        {soon > 0 && <p className="soon">+{soon} · {t.comingSoon}</p>}
        {sel && (
          <div className="item-detail" data-testid="item-detail">
            <b>{sel.name}</b> <RarityTag item={sel} />
            {sel.desc && <p>{lang === 'tr' ? sel.desc.tr : sel.desc.en}</p>}
            {sel.unlock && !owned(sel.id) && <p className="earn">🔒 {unlockText(sel, t)}</p>}
            {sel.grantedBy && (
              <p className="earn" data-testid="comes-with">
                🌿 {t.comesWith(itemById(sel.grantedBy)?.name ?? sel.grantedBy)}
              </p>
            )}
            {purchasable(sel) && !owned(sel.id) && (
              <div className="detail-actions">
                {armed !== sel.id ? (
                  <button className="btn small orange" disabled={coins < sel.price} onClick={() => setArmed(sel.id)} data-testid="studio-buy">
                    <i className="coin" />
                    {sel.price.toLocaleString()}
                  </button>
                ) : (
                  <>
                    <span>{t.confirmBuy(sel.name)}</span>
                    <button
                      className="btn small green"
                      data-testid="studio-buy-ok"
                      onClick={async () => {
                        const r = await shop.buy(sel.id);
                        setArmed(null);
                        if (r.ok) {
                          audio.play('victory');
                          useGame.getState().toast(t.bought(sel.name), 'success');
                        } else useGame.getState().toast(r.error === 'INSUFFICIENT_FUNDS' ? t.notEnough : r.error, 'error');
                      }}
                    >
                      {t.buy}
                    </button>
                    <button className="btn small ghost" onClick={() => setArmed(null)}>
                      {t.cancel}
                    </button>
                  </>
                )}
              </div>
            )}
            {sel.blocks?.length ? (
              <p className="blocks">
                {t.blocks}: {sel.blocks.map((b) => t.slots[b]).join(', ')}
              </p>
            ) : null}
          </div>
        )}
      </aside>
      <div className="studio-bottom">
        <PreviewControls anims={['idle', 'walk', 'run', 'sprint', 'push', 'elim', 'victory', 'emote']} />
        {unowned.length > 0 && <p className="try-note">👀 {t.notOwned(unowned.length)}</p>}
        <div className="save-row">
          <button className="btn ghost small" disabled={!dirty} onClick={() => useUi.getState().setPreview({ ...saved })} data-testid="studio-revert">
            {t.revert}
          </button>
          <button className="btn orange" onClick={() => save(draft)} data-testid="studio-save">
            💾 {t.save}
          </button>
        </div>
        <details className="presets" data-testid="presets">
          <summary>
            {t.presets} ({presets.length}/6)
          </summary>
          <div className="preset-list">
            {presets.map((p) => (
              <div key={p.id} className="preset" data-testid="preset">
                <span>{p.name}</span>
                <button className="btn small blue" onClick={() => useUi.getState().setPreview({ ...p.loadout })}>
                  {t.load}
                </button>
                <button className="btn small ghost" onClick={() => void data.cosmetics.deletePreset(p.id)}>
                  {t.remove}
                </button>
              </div>
            ))}
            <div className="preset new">
              <input className="input" maxLength={20} placeholder={t.presetName} value={presetName} onChange={(e) => setPresetName(e.target.value)} data-testid="preset-name" />
              <button
                className="btn small green"
                data-testid="preset-save"
                onClick={async () => {
                  const r = await data.cosmetics.savePreset({ name: presetName, loadout: draft });
                  if (!r) useGame.getState().toast(t.presetsFull, 'error');
                  else setPresetName('');
                }}
              >
                {t.savePreset}
              </button>
            </div>
          </div>
        </details>
        <p className="demo-note">{t.demoNote}</p>
      </div>
    </div>
  );
}

