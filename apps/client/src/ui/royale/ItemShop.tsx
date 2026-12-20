import { useEffect, useMemo, useState } from 'react';
import { BUNDLES, bundlePrice, bundleReady, CATALOG, equip, itemById, purchasable, RARITIES, SLOT_CATEGORY, type Bundle, type CosmeticItem, type Rarity, type ShopCategory } from '@bb/shared';
import { data, shop } from '../../data';
import { useProfile } from '../../store/profile';
import { useUi } from '../../store/ui';
import { useGame } from '../../store/game';
import { useSettings } from '../../store/settings';
import { audio } from '../../audio/AudioManager';
import { animForSlot, DragRotate, ItemIcon, ItemTile, itemState, PreviewControls, RarityTag, TopBar } from './common';
import { RARITY_COLOR, useRT } from './text';

const CATS: ShopCategory[] = ['featured', 'bundles', 'costumes', 'effects', 'skins', 'outfits', 'accessories', 'walking', 'running', 'pushes', 'trails', 'victories', 'emotes', 'profile'];
type Sort = 'featured' | 'priceAsc' | 'priceDesc' | 'rarity' | 'name';

/** Daily featured rotation (deterministic per UTC day, sellable items of mixed rarity). */
function featured(day: string): CosmeticItem[] {
  let h = 0;
  for (const c of day) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  const pool = CATALOG.filter(purchasable);
  const out: CosmeticItem[] = [];
  for (const r of ['mythic', 'legendary', 'legendary', 'epic', 'epic', 'rare', 'rare', 'uncommon'] as Rarity[]) {
    const cands = pool.filter((x) => x.rarity === r && !out.includes(x));
    if (!cands.length) continue;
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
    out.push(cands[h % cands.length]);
  }
  return out;
}

/**
 * Item Shop (demo economy): browse by category, search, filter by rarity / collection, sort by price,
 * favourites, themed bundles, preview anything on your own character, buy with Block Coins (local demo
 * save — prices from the shared catalog), equip right away.
 */
export function ItemShop() {
  const t = useRT();
  const lang = useSettings((s) => s.lang);
  const owned = useProfile((s) => s.owned);
  const coins = useProfile((s) => s.coins);
  const favs = useProfile((s) => s.save.inventory.favorites);
  const loadout = useProfile((s) => s.loadout);
  const [cat, setCat] = useState<ShopCategory>('featured');
  const [q, setQ] = useState('');
  const [rarity, setRarity] = useState<Rarity | ''>('');
  const [coll, setColl] = useState('');
  const [sort, setSort] = useState<Sort>('featured');
  const [hideOwned, setHideOwned] = useState(false);
  const [favOnly, setFavOnly] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ item?: CosmeticItem; bundle?: Bundle } | null>(null);
  const [justBought, setJustBought] = useState<string | null>(null);

  useEffect(() => {
    useUi.getState().setPreview({ ...useProfile.getState().loadout });
    useUi.getState().play('idle');
    return () => useUi.getState().setPreview(null);
  }, []);

  const day = new Date().toISOString().slice(0, 10);
  const today = useMemo(() => featured(day), [day]);
  const list = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let items = cat === 'featured' ? today : CATALOG.filter((x) => x.ready && !x.free && SLOT_CATEGORY[x.slot] === cat);
    if (cat === 'featured' && (ql || rarity || coll)) items = CATALOG.filter((x) => x.ready && !x.free);
    if (ql) items = items.filter((x) => x.name.toLowerCase().includes(ql) || x.id.includes(ql) || (x.collection ?? '').includes(ql));
    if (rarity) items = items.filter((x) => x.rarity === rarity);
    if (coll) items = items.filter((x) => x.collection === coll);
    if (hideOwned) items = items.filter((x) => !owned(x.id));
    if (favOnly) items = items.filter((x) => favs.includes(x.id));
    const r = (x: CosmeticItem) => RARITIES.indexOf(x.rarity);
    const sorted = [...items];
    if (sort === 'priceAsc') sorted.sort((a, b) => a.price - b.price);
    else if (sort === 'priceDesc') sorted.sort((a, b) => b.price - a.price);
    else if (sort === 'rarity') sorted.sort((a, b) => r(b) - r(a) || b.price - a.price);
    else if (sort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
    return sorted;
  }, [cat, q, rarity, coll, sort, hideOwned, favOnly, today, owned, favs]);
  const soon = cat !== 'featured' && cat !== 'bundles' ? CATALOG.filter((x) => !x.ready && SLOT_CATEGORY[x.slot] === cat).length : 0;
  const item = sel ? itemById(sel) : undefined;

  const select = (x: CosmeticItem) => {
    setSel(x.id);
    useUi.getState().setPreview(equip(useProfile.getState().loadout, x.slot, x.id));
    useUi.getState().play(animForSlot(x.slot));
  };
  const doBuy = async () => {
    if (!confirm) return;
    const r = confirm.item ? await shop.buy(confirm.item.id) : await shop.buyBundle(confirm.bundle!.id);
    setConfirm(null);
    if (!r.ok) {
      audio.play('deny');
      useGame.getState().toast(r.error === 'INSUFFICIENT_FUNDS' ? t.notEnough : r.error, 'error');
      return;
    }
    audio.play('victory');
    const name = confirm.item?.name ?? confirm.bundle!.name;
    setJustBought(confirm.item?.id ?? r.granted[0]);
    useGame.getState().toast(t.bought(name), 'success');
  };

  return (
    <div className="royale-screen shop" data-testid="item-shop">
      <TopBar title={t.shop} />
      <DragRotate />
      <nav className="shop-cats" data-testid="shop-cats">
        {CATS.map((c) => (
          <button key={c} className={c === cat ? 'on' : ''} onClick={() => setCat(c)} data-testid={`cat-${c}`}>
            {t.cats[c]}
          </button>
        ))}
      </nav>
      <aside className="item-panel panel shop-panel">
        <div className="shop-filters">
          <input className="input" placeholder={t.search} value={q} onChange={(e) => setQ(e.target.value)} data-testid="shop-search" />
          <select className="input" value={rarity} onChange={(e) => setRarity(e.target.value as Rarity | '')} data-testid="shop-rarity">
            <option value="">{t.allRarities}</option>
            {RARITIES.map((r) => (
              <option key={r} value={r}>
                {t.rarity[r]}
              </option>
            ))}
          </select>
          <select className="input" value={sort} onChange={(e) => setSort(e.target.value as Sort)} data-testid="shop-sort">
            {(Object.keys(t.sort) as Sort[]).map((k) => (
              <option key={k} value={k}>
                {t.sort[k]}
              </option>
            ))}
          </select>
          {cat === 'effects' && (
            <select className="input" value={coll} onChange={(e) => setColl(e.target.value)} data-testid="shop-collection">
              <option value="">{t.allCollections}</option>
              {Object.keys(t.collections).map((c) => (
                <option key={c} value={c}>
                  {t.collections[c]}
                </option>
              ))}
            </select>
          )}
          <label className="chk">
            <input type="checkbox" checked={hideOwned} onChange={(e) => setHideOwned(e.target.checked)} data-testid="shop-hide-owned" /> {t.hideOwned}
          </label>
          <label className="chk">
            <input type="checkbox" checked={favOnly} onChange={(e) => setFavOnly(e.target.checked)} /> ★ {t.favOnly}
          </label>
        </div>
        {cat === 'bundles' ? (
          <div className="bundle-list" data-testid="bundles">
            {BUNDLES.filter((b) => !bundleReady(b)).length > 0 && <p className="soon">+{BUNDLES.filter((b) => !bundleReady(b)).length} · {t.comingSoon}</p>}
            {BUNDLES.filter(bundleReady).map((b) => {
              const price = bundlePrice(b, owned);
              const full = b.items.reduce((a, id) => a + (owned(id) ? 0 : (itemById(id)?.price ?? 0)), 0);
              return (
                <div key={b.id} className="bundle-card" style={{ ['--rc' as string]: RARITY_COLOR[b.rarity] }} data-testid="bundle" data-id={b.id}>
                  <div className="bundle-head">
                    <b>{b.name}</b>
                    <span className="disc">{t.discount(Math.round(b.discount * 100))}</span>
                  </div>
                  <p>{lang === 'tr' ? b.desc.tr : b.desc.en}</p>
                  <div className="bundle-items">
                    {b.items.map((id) => {
                      const x = itemById(id)!;
                      return (
                        <button key={id} className={`mini${owned(id) ? ' own' : ''}`} onClick={() => select(x)} title={x.name}>
                          <ItemIcon item={x} />
                        </button>
                      );
                    })}
                  </div>
                  <div className="bundle-buy">
                    {price > 0 ? (
                      <>
                        {full > price && <s>{full.toLocaleString()}</s>}
                        <button className="btn small orange" disabled={coins < price} onClick={() => setConfirm({ bundle: b })} data-testid="bundle-buy">
                          <i className="coin" />
                          {price.toLocaleString()}
                        </button>
                      </>
                    ) : (
                      <span className="own-all">✓ {t.ownedAll}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <>
            {cat === 'featured' && !q && !rarity && <h3 className="feat-h">⭐ {t.featuredToday}</h3>}
            <div className="item-grid" data-testid="shop-grid">
              {list.map((x) => (
                <ItemTile key={x.id} item={x} state={itemState(x, loadout[x.slot], owned)} selected={sel === x.id} onClick={() => select(x)} fav={favs.includes(x.id)} />
              ))}
              {!list.length && <p className="soon">{t.empty}</p>}
            </div>
            {soon > 0 && !q && <p className="soon">+{soon} · {t.comingSoon}</p>}
          </>
        )}
        {item && (
          <div className="item-detail shop-detail" data-testid="shop-detail" data-id={item.id}>
            <div className="row-between">
              <b>{item.name}</b> <RarityTag item={item} />
            </div>
            {item.desc && <p>{lang === 'tr' ? item.desc.tr : item.desc.en}</p>}
            {item.slot === 'elimFx' && (
              <p className="kill-note" data-testid="kill-note">
                🎯 {t.killNote}
              </p>
            )}
            {item.grantedBy && (
              <p className="earn" data-testid="comes-with">
                🌿 {t.comesWith(itemById(item.grantedBy)?.name ?? item.grantedBy)}
              </p>
            )}
            {item.collection && <p className="coll">{t.collection}: {t.collections[item.collection] ?? item.collection}</p>}
            <div className="detail-actions">
              <button className="btn small ghost" onClick={() => useUi.getState().play(animForSlot(item.slot))} data-testid="shop-preview">
                ▶ {t.preview}
              </button>
              <button className="btn small ghost" onClick={() => void data.inventory.toggleFavorite(item.id)} data-testid="shop-fav">
                {favs.includes(item.id) ? '★' : '☆'}
              </button>
              {owned(item.id) || item.free ? (
                loadout[item.slot] === item.id ? (
                  <span className="st eq">✓ {t.equipped}</span>
                ) : (
                  <button className="btn small green" onClick={() => void shop.equip(item.slot, item.id)} data-testid="shop-equip">
                    {t.equip}
                  </button>
                )
              ) : purchasable(item) ? (
                <button className="btn small orange" disabled={coins < item.price} onClick={() => setConfirm({ item })} data-testid="shop-buy">
                  <i className="coin" />
                  {item.price.toLocaleString()}
                </button>
              ) : null}
            </div>
            {justBought === item.id && loadout[item.slot] !== item.id && owned(item.id) && (
              <button className="btn green" onClick={() => void shop.equip(item.slot, item.id)} data-testid="shop-equip-now">
                {t.equipNow}
              </button>
            )}
          </div>
        )}
      </aside>
      <div className="studio-bottom">
        <PreviewControls anims={['idle', 'walk', 'run', 'push', 'elim', 'victory', 'emote']} />
        <p className="demo-note">💰 {t.demoEconomy}</p>
      </div>
      {confirm && (
        <div className="modal-back" onClick={() => setConfirm(null)}>
          <div className="modal panel confirm-buy" onClick={(e) => e.stopPropagation()} data-testid="confirm-buy">
            <h2>{t.confirmBuy(confirm.item?.name ?? confirm.bundle!.name)}</h2>
            {(() => {
              const price = confirm.item?.price ?? bundlePrice(confirm.bundle!, owned);
              return (
                <p>
                  <i className="coin" />
                  <b>{price.toLocaleString()}</b> · {t.balanceAfter}: {(coins - price).toLocaleString()}
                </p>
              );
            })()}
            <div className="row">
              <button className="btn ghost" onClick={() => setConfirm(null)}>
                {t.cancel}
              </button>
              <button className="btn orange" onClick={doBuy} data-testid="confirm-buy-ok">
                {t.buy}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
