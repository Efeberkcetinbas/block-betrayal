# Cosmetics (Party Royale P3+)

All cosmetics are **presentation only**: they never change speed, hitbox, physical support, stamina,
push power, attacks or any result. The game rules do not read them.

## Catalog

`packages/shared/src/cosmetics/` is the single source of truth for the client (studio, shop, locker) and the
server (validation): items, slots, rarities, prices, unlock requirements, bundles and compatibility rules.
An item has `ready: true` only when it is actually built in the renderer (`BUILT`); unbuilt items are hidden
from sale, cannot be equipped and are rejected by the server.

| Slot group | Items |
| --- | --- |
| Skin tone, hair, hair colour, face | 10 · 12 · 12 · 10 |
| Top, bottom, shoes | 14 · 8 · 8 |
| Hat, glasses, mask, back, wings | 13 · 8 · 6 · 8 · 7 |
| Costumes (full models) | 25 (24 + **Emerald Druid**, a character costume with its own kill effect) |
| Walk, run, push styles | 12 · 4 · 8 |
| Trails | 17 |
| Kill Effects (`elimFx`, play on the rivals you eliminate) | 80 + classic fall + 1 costume signature (Emerald Spirit) |
| Victory animations, emotes | 12 · 12 |
| Titles, banners | 20 · 11 |

## Character costume with a signature kill effect: Emerald Druid

`costume.emerald_druid` ("Zümrüt Druid", legendary, cosmetic only — same body size, hitbox, speed, stamina and push
as every character): bark-brown tunic with a rope belt, layered leaf mantle, moss cloak, a leaf circlet with a wooden
antler crown and green spirit light around both hands (a glowing core, a turning octagonal rune ring and orbiting
sparks — shared geometry, one additive material pair, 3 draw calls per hand). An original design.

- The costume `grants` its signature kill effect `elimFx.emerald_spirit` (`grantedBy`): bought together in one
  purchase (one price), never sold alone; a save that owns the costume without it is repaired on load.
- `equip`: putting the costume on equips Emerald Spirit when the kill effect is still the standard one (another
  effect the player chose is kept); taking the costume off (other costume, none, or an item it blocks) puts the
  standard one back. Emerald Spirit can still be equipped on its own afterwards.
- It works through the normal Kill Effects attribution ([PERSONAL-EFFECTS.md](PERSONAL-EFFECTS.md)): it plays on
  the rivals the druid eliminates; standard fall for edge falls, shrink and unattributable eliminations.

Compatibility rules (`blocks`): a costume replaces hair / hat / top / bottom / shoes / mask (some also glasses,
back or wings); full masks (ninja, hockey, gas, luchador) exclude glasses; capes / jetpacks and wings exclude
each other. Equipping an item unequips what it conflicts with (`equip`). Required slots (body, face, default
animations …) are refilled with the free default when nothing blocks them.

## Server validation (multiplayer sync)

The `cosmetic:set` input:

| Field | Rule |
| --- | --- |
| Payload | `{ look: string[] }`, Zod `.strict()`, at most 22 ids, each 3–40 characters matching `^[a-zA-Z]+\.[a-z0-9_]+$` (`BAD_PAYLOAD`) |
| Catalog | every id must exist in the catalog (`INVALID_COSMETIC`) |
| Slot | one id per slot (`INVALID_COSMETIC`) |
| Built | the item must be built (`ready`); unbuilt items are never accepted (`INVALID_COSMETIC`) |
| Combination | required slots must be filled unless an equipped item empties them; `blocks` rules must hold (`INVALID_COSMETIC`) |
| Phase | only in the lobby or after the match (or while not in the match). During a match the look is locked (`WRONG_PHASE`) |

What the server **cannot** check yet: **ownership**. The inventory lives in the browser (demo), so a modified
client could equip any *built* item without buying it. This is a demo limitation by design; with accounts
(ROADMAP P10) the server will check ownership from the database. Even then cosmetics give no advantage.

Bots get a random valid look from the presentation RNG (`fxRng`), never from the game RNG, so bot
behaviour and simulations are unchanged.

## Secrecy

- A look is a list of ids: it carries no position, no role and no timing information.
- It cannot change during a match, so it cannot be used to signal anything during the secret phases.
- Other players are still not rendered during `MOVEMENT` / `FREEZE` (no model, no trail, no sound): their costume,
  trail or walk style cannot reveal where they are. Own trail only during the secret phase (unchanged).

## Rendering

`apps/client/src/cosmetics/`:

| File | Content |
| --- | --- |
| `voxel.ts` | box / cylinder / torus / sphere helpers with baked vertex colours, merge |
| `parts.ts` | faces, hair (full / under a hat), hats, glasses, masks, back items, wings, tops, bottoms, shoes |
| `costumes.ts` | 25 costumes, each with its own head / body / limb geometry (`handAura`: glowing hands, `three/handAura.tsx`) |
| `avatar.ts` | builds a character from a loadout; geometry cache per look (LRU 96, disposes evicted geometry) |
| `motion.ts` | visual motion styles (walk / run / push / victory / emote) — offsets only, never root motion |

Draw calls per character: 5 (merged torso + 4 limbs), 7 with wings — one shared vertex-colour material.
Every costume keeps a small element in the player's colour (belt, badge or gem) so players stay recognizable.
Legs keep the hip pivot and reach the floor: the hitbox and the movement physics are untouched.

## Motion styles, trails, emotes (P6)

- **Walk (12), run (4), push (8), victory (12), emote (12)** styles live in `cosmetics/motion.ts`
  (`MOTION_TABLES`, `motionFor`). They only offset / rotate the rendered body and limbs; the server physics,
  hitbox and speed are the same for every style.
- **Personal trails (17 incl. none / default):** themes in `three/effects/trails.ts` (`PERSONAL_TRAILS`) on the
  existing fixed trail pool and budget. Own trail only during the secret phase, exactly like world trails —
  other players' trails are never drawn during `MOVEMENT` / `FREEZE`.
- **Emotes:** `player:emote` (no payload, `.strict()`), allowed only in `LOBBY` / `GAME_OVER`, one per 2.5 s per
  player; the server plays the emote equipped in the player's validated look (clients cannot choose an
  arbitrary id). Public state carries `emotes` (player, emote id, server time) only in those two phases.
  Tested with real socket clients in `tests/integration/cosmetics.test.ts`.

