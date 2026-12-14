# Party Royale demo (P2–P9)

A guest-only, database-free demo of the cosmetics, shop and progression layer. Everything a player owns or
earns is stored **in this browser** (`localStorage`, key `bb-demo-save`); the multiplayer game stays
server-authoritative. No accounts, no real money, no payment API, no paid random boxes. See
[ROADMAP.md](../ROADMAP.md) for what needs a real backend (P10, not started).

| Phase | What | Docs |
| --- | --- | --- |
| P2 | Versioned demo save + migrations, repository interfaces (profile, inventory, wallet, progression, quests, cosmetics, statistics) with a localStorage implementation, shared catalog / economy | [DEMO-DATA.md](DEMO-DATA.md) |
| P3 | Avatar Studio: live 3D voxel character, 22 slots, 360° rotation, previews, presets; server-validated looks | [COSMETICS.md](COSMETICS.md) |
| P4 | Personal Elimination Effect Engine + first 24 effects | [PERSONAL-EFFECTS.md](PERSONAL-EFFECTS.md) |
| P5 | Item Shop (categories, search, rarity, price sort, daily featured, bundles, favorites, confirm) and Locker (collections, NEW, presets), demo Block Coins | [DEMO-DATA.md](DEMO-DATA.md) |
| P6 | All 80 personal effects (lazy chunks), 24 costumes, walk / run / push / victory / emote styles, personal trails, synced emotes | [PERSONAL-EFFECTS.md](PERSONAL-EFFECTS.md), [COSMETICS.md](COSMETICS.md) |
| P7 | Rewards from the server's game-over data (once per match key), XP / levels / level rewards, daily + weekly missions, 15 tiered achievements, collection rewards, celebrations | [DEMO-DATA.md](DEMO-DATA.md) |
| P8 | Game-style main menu with my 3D avatar, level and coins; profile (stats, records, collection, history); titles / banners in the lobby; Web Share invite; quick rematch | — |
| P9 | Polish Lab Party Royale tools, lazy royale screens, material budget fix, regression | [POLISH.md](POLISH.md), [TEST-REPORT.md](TEST-REPORT.md) |

## Catalog (all built — nothing unbuilt is sold)

317 items, 36 free starters, 6 bundles. Per slot: skin 10, hair 12, hair colour 12, face 10, top 14, bottom 8,
shoes 8, hat 13, glasses 8, mask 6, back 8, wings 7, **costume 24**, walk 12, run 4, push 8, trail 17, victory 12,
emote 12, **elimination effect 81 (80 personal + classic fall)**, title 20, banner 11.
Prices follow the rarity ranges of the spec (Common 100–300 … Mythic 5,000–10,000 BC).

## Honest limits

- **Ownership is not verifiable without a database.** The server validates that every id exists, is built,
  fits its slot, the combination is valid and the payload is small — but it cannot know whether the player
  "bought" it. Editing the local save unlocks anything. Cosmetics give no gameplay advantage, so this is a
  demo-only trade-off (docs/SECURITY.md).
- The demo economy is not secure, not cross-device and can be reset by clearing site data.
- Offline practice runs the engine in the browser, so its rewards are not server-verified; that is why
  practice pays least (×0.25 coins, ×0.5 XP, 300 BC/day).
- No global leaderboard and no friends list (they would be fake without accounts).
