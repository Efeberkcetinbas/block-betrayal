import { useEffect, useMemo, useState } from 'react';
import { CATALOG, itemById, REQUIRED_SLOTS, RARITIES, SLOTS, type Rarity, type Slot } from '@bb/shared';
import { data, shop } from '../../data';
import { collectionProgress } from '../../data/services';
import { useProfile } from '../../store/profile';
import { useUi } from '../../store/ui';
import { useSettings } from '../../store/settings';
import { animForSlot, DragRotate, ItemTile, itemState, PreviewControls, RarityTag, TopBar } from './common';
import { useRT } from './text';

/**
 * Locker: everything the player owns (free starter items, purchases, earned rewards). Equip / unequip
 * straight onto the saved look (used in matches), favourites, rarity filter, collection completion,
 * NEW badges for unseen items, presets.
 */
export function Locker() {
  const t = useRT();
  const lang = useSettings((s) => s.lang);
  const owned = useProfile((s) => s.owned);
  const save = useProfile((s) => s.save);
  const loadout = useProfile((s) => s.loadout);
  const [slot, setSlot] = useState<Slot | 'all'>('all');
  const [rarity, setRarity] = useState<Rarity | ''>('');
  const [favOnly, setFavOnly] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [presetName, setPresetName] = useState('');
  const seenAtOpen = useMemo(() => new Set(save.inventory.seen), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    useUi.getState().setPreview(null); // the pedestal shows the saved look
    useUi.getState().play('idle');
    // Everything owned now counts as seen next time (NEW badges show once).
    void data.inventory.markSeen(Object.keys(useProfile.getState().save.inventory.owned));
  }, []);

  const mine = useMemo(() => CATALOG.filter((x) => x.ready && (x.free || owned(x.id))), [owned]);
  const list = mine.filter((x) => (slot === 'all' || x.slot === slot) && (!rarity || x.rarity === rarity) && (!favOnly || save.inventory.favorites.includes(x.id)));
  const total = collectionProgress(owned);
  const fxColl = ['elemental', 'cosmic', 'funny', 'digital', 'magic', 'luxury', 'cartoon', 'mystery'].map((c) => ({ c, ...collectionProgress(owned, (id) => itemById(id)?.collection === c) }));
  const fresh = (id: string) => !itemById(id)?.free && !seenAtOpen.has(id);
  const newCount = mine.filter((x) => fresh(x.id)).length;
  const item = sel ? itemById(sel) : undefined;

  return (
    <div className="royale-screen locker" data-testid="locker">
      <TopBar title={t.locker} />
      <DragRotate />
      <nav className="slot-tabs" data-testid="locker-slots">
        <button className={slot === 'all' ? 'on' : ''} onClick={() => setSlot('all')}>
          {t.allSlots} <small>{mine.length}</small>
        </button>
        {SLOTS.map((s) => {
          const n = mine.filter((x) => x.slot === s).length;
          return (
            <button key={s} className={slot === s ? 'on' : ''} onClick={() => setSlot(s)} data-testid={`locker-slot-${s}`}>
              {t.slots[s]} <small>{n}</small>
            </button>
          );
        })}
      </nav>
      <aside className="item-panel panel">
        <div className="locker-stats" data-testid="collection" data-pct={total.pct}>
          <div>
            {t.completion}: <b>{total.pct}%</b> <small>({t.owns(total.have, total.total)})</small>
            {newCount > 0 && <span className="new-dot inline">{t.newCount(newCount)}</span>}
          </div>
          <div className="bar">
            <i style={{ width: `${total.pct}%` }} />
          </div>
          <div className="coll-chips">
            {fxColl.map((c) => (
              <span key={c.c} className={`chip${c.have === c.total && c.total ? ' done' : ''}`} title={t.collections[c.c]}>
                {t.collections[c.c]} {c.have}/{c.total}
              </span>
            ))}
          </div>
        </div>
        <div className="shop-filters">
          <select className="input" value={rarity} onChange={(e) => setRarity(e.target.value as Rarity | '')}>
            <option value="">{t.allRarities}</option>
            {RARITIES.map((r) => (
              <option key={r} value={r}>
                {t.rarity[r]}
              </option>
            ))}
          </select>
          <label className="chk">
            <input type="checkbox" checked={favOnly} onChange={(e) => setFavOnly(e.target.checked)} /> ★ {t.favOnly}
          </label>
        </div>
        <div className="item-grid" data-testid="locker-grid">
          {list.map((x) => (
            <ItemTile
              key={x.id}
              item={x}
              state={itemState(x, loadout[x.slot], owned)}
              selected={sel === x.id}
              fav={save.inventory.favorites.includes(x.id)}
              isNew={fresh(x.id)}
              onClick={() => {
                setSel(x.id);
                useUi.getState().play(animForSlot(x.slot));
              }}
            />
          ))}
          {!list.length && <p className="soon">{t.empty}</p>}
        </div>
        {item && (
          <div className="item-detail" data-testid="locker-detail">
            <div className="row-between">
              <b>{item.name}</b> <RarityTag item={item} />
            </div>
            {item.desc && <p>{lang === 'tr' ? item.desc.tr : item.desc.en}</p>}
            {item.slot === 'elimFx' && <p className="kill-note">🎯 {t.killNote}</p>}
            {item.grantedBy && <p className="earn">🌿 {t.comesWith(itemById(item.grantedBy)?.name ?? item.grantedBy)}</p>}
            <div className="detail-actions">
              {loadout[item.slot] === item.id ? (
                !REQUIRED_SLOTS.includes(item.slot) && (
                  <button className="btn small ghost" onClick={() => void shop.equip(item.slot, null)} data-testid="locker-unequip">
                    {t.unequip}
                  </button>
                )
              ) : (
                <button className="btn small green" onClick={() => void shop.equip(item.slot, item.id)} data-testid="locker-equip">
                  {t.equip}
                </button>
              )}
              <button className="btn small ghost" onClick={() => void data.inventory.toggleFavorite(item.id)}>
                {save.inventory.favorites.includes(item.id) ? '★' : '☆'}
              </button>
            </div>
          </div>
        )}
      </aside>
      <div className="studio-bottom">
        <PreviewControls anims={['idle', 'walk', 'run', 'push', 'elim', 'victory', 'emote']} />
        <div className="save-row">
          <button className="btn small blue" onClick={() => useUi.getState().go('studio')}>
            🧍 {t.openStudio}
          </button>
          <button className="btn small orange" onClick={() => useUi.getState().go('shop')}>
            🛒 {t.useInShop}
          </button>
        </div>
        <details className="presets" data-testid="locker-presets">
          <summary>
            {t.presets} ({save.cosmetics.presets.length}/6)
          </summary>
          <div className="preset-list">
            {save.cosmetics.presets.map((p) => (
              <div key={p.id} className="preset">
                <span>{p.name}</span>
                <button className="btn small blue" onClick={() => void data.cosmetics.setLoadout(p.loadout)} data-testid="preset-wear">
                  {t.applyPreset}
                </button>
                <button className="btn small ghost" onClick={() => void data.cosmetics.deletePreset(p.id)}>
                  {t.remove}
                </button>
              </div>
            ))}
            <div className="preset new">
              <input className="input" maxLength={20} placeholder={t.presetName} value={presetName} onChange={(e) => setPresetName(e.target.value)} />
              <button
                className="btn small green"
                onClick={async () => {
                  if (await data.cosmetics.savePreset({ name: presetName, loadout })) setPresetName('');
                }}
              >
                {t.saveCurrent}
              </button>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}
