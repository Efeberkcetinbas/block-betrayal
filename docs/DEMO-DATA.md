# Demo data layer (Party Royale P2)

**Demo only.** Everything below lives in the player's browser. It is not an account, not synced between
devices and not a secure economy — a player can edit it. No real money exists anywhere in the game.

## Document

One JSON document per browser under `localStorage["bb-demo-save"]` (`apps/client/src/data/save.ts`):

| Part | Content |
| --- | --- |
| `profile` | random local id, display name, created at |
| `wallet` | Block Coins balance + ledger (last 120 entries, each with a transaction id) |
| `inventory` | owned item ids (+ acquired time), seen ids (NEW badges), favorites |
| `cosmetics` | equipped loadout, up to 6 presets |
| `progression` | total XP, claimed level rewards, first match / first win flags |
| `quests` | current daily + weekly period, quest progress, claimed flags, worlds played |
| `achievements` | progress + claimed tier per achievement |
| `stats` | matches, wins, rounds survived, eliminations, brawl / final wins, close calls, records … |
| `processed` | keys of matches already rewarded (dedupe, last 300) |
| `history` | last 30 match summaries |
| `prefs` | small UI preferences |

New profiles start with **10 000 Block Coins** (`ECONOMY.startCoins`, `packages/shared/src/cosmetics/economy.ts`).

## Robustness

- `version` + `MIGRATIONS[n]` (v(n−1) → v(n)); bump `SAVE_VERSION` and add a migration for every shape change.
- Loading never throws: invalid JSON, wrong types, negative / NaN / huge numbers, unknown items, too-long
  strings or arrays are repaired field by field (`sanitize`); a document from a newer build keeps the known fields.
- Loadouts are re-normalized on load: unknown, unbuilt or not-owned items fall back to the free defaults.
- No localStorage (private mode / blocked / quota): the game keeps working from memory.
- Every change re-reads the stored document first (another tab may have changed it), applies the change to
  a copy and writes it in one go; a failing change writes nothing.

## Layers

```
UI components ─▶ stores (store/profile.ts) ─▶ services (purchase, rewards …) ─▶ DataLayer interfaces
                                                                          └─▶ LocalDemoBackend (today)
                                                                          └─▶ server API (P10, later)
```

Interfaces (`apps/client/src/data/repositories.ts`): `PlayerProfileRepository`, `WalletRepository`,
`InventoryRepository`, `CosmeticRepository`, `ProgressionRepository`, `QuestRepository`,
`StatisticsRepository` + `DemoTransactions` for multi-domain atomic changes. All async, so a server
implementation can replace the local one without UI changes.

## What the demo protects against (normal use) — and what it cannot

| Rule | Demo behaviour |
| --- | --- |
| Negative balance | impossible through the API (debit checks the balance) |
| Buying the same item twice | rejected (already owned) |
| Same purchase / reward applied twice | transaction ids are unique; matches are rewarded once (`processed`) |
| Unbuilt items | never sold, never equippable, rejected by the server |
| Bot / practice farming | reduced practice rewards + daily cap (`ECONOMY.practice`) |
| **Editing localStorage** | **not preventable** — the demo economy is not secure by design (see ROADMAP P10) |
