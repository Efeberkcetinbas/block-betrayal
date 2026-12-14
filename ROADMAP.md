# Roadmap

## Party Royale — current demo (P2–P9)

The Party Royale content (Avatar Studio, Item Shop, Locker, personal elimination effects, XP, missions,
achievements, profile) runs as a **demo**: progress, Block Coins and inventory are stored in the browser
(`localStorage`, versioned document — see [docs/DEMO-DATA.md](docs/DEMO-DATA.md)). This is deliberate so the
content can be built and played before a database exists. **Demo data is not a secure account and not a real
economy**: a player can edit their own browser storage.

## P10 — Deferred (not started)

These are intentionally NOT part of the demo and must not be faked:

| System | Why it is deferred | What it needs |
| --- | --- | --- |
| Supabase / PostgreSQL | Owner decision: no external database during the demo | A project + connection string set ONLY as Render environment variables (never in the frontend / repo) |
| Real user accounts (email, sign-in / sign-out) | Needs a database + session signing secret | Auth provider (e.g. Supabase Auth), `SESSION_SECRET` on Render |
| Google OAuth / Discord OAuth | Needs registered OAuth apps | Client ids/secrets on the server side only |
| Cross-device sync | Needs accounts | Server implementations of the `DataLayer` interfaces (`apps/client/src/data/repositories.ts`) |
| Moving guest progress into an account | Needs accounts | One-time import of the local demo document, re-validated on the server (owned items, coins capped) |
| Persistent global / weekly leaderboards | Needs verified, stored match results | Server-side match records; practice / private rooms excluded or separated |
| Persistent friends list, friend requests, parties | Needs accounts | Rate-limited requests, block / report, privacy settings |
| Secure (server-authoritative) economy | Needs a database with atomic transactions | Server-owned balance + inventory, purchase transactions, audit log, duplicate-reward protection, rate limits |
| Real-money payments | Out of scope | Not planned for the demo. No paid random boxes, ever |
| Highlight video export (9:16) | Needs a replay recorder + encoder | Replay data only from safe phases; not shown as working until built |

### Migration path

1. The UI only uses the `DataLayer` interfaces. Add a server implementation (HTTP to the Render backend) and
   pick it in `apps/client/src/data/index.ts`.
2. Server: purchases and match rewards become server transactions (`gameOver` is already produced by the
   authoritative engine; rewards then come from the server's record, not the client).
3. Loadout ownership: the server already validates catalog ids, slots and combinations (`cosmetic:set`);
   with accounts it additionally checks ownership from the database.
4. Repository visibility / private hosting: see docs/SECURITY.md (no visibility change without the owner's approval).
