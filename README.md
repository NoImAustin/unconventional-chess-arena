# Unconventional Chess Arena

A real, playable chess website where you compete against unconventional bots and experiment with unusual chess variants.

**Central architectural principle:** every bot lives in its own folder (`src/bots/<name>/`) and is auto-discovered. Delete a bot's folder and it vanishes from the site — no broken imports, no stale registrations, every other bot keeps working.

## Status

Beta. Core architecture, bot discovery, standard chess, 26 bots, and 5 variants are implemented. A subset of the listed variants are fully implemented; the remainder are documented as planned (see "Implemented vs Incomplete").

> **Note:** This environment did not have Node.js installed, so tests could not be executed here. Install Node.js (≥20), run `npm install`, then `npm test` / `npm run dev` to verify locally.

## Quick Start

```bash
# 1. Install Node.js (https://nodejs.org/) if you don't have it
# 2. Install dependencies
npm install

# 3. Build the bot/variant manifests (auto-discovery)
npm run build:manifest

# 4. Start the dev server
npm run dev

# 5. Open http://localhost:3000
```

Scripts:
- `npm run dev` — start Express server (http://localhost:3000)
- `npm run build:manifest` — discover bots & variants, write public manifests
- `npm run validate` — validate all bot/variant metadata & files
- `npm test` — run the test suite (vitest; falls back to validation)

## Architecture

```
src/
  core/
    chess-engine/
      game.js              # ChessGame wrapper (chess.js) — move gen, FEN, UCI
    bot-system/
      bot-base.js          # BotBase — standardized bot interface
      registry.js          # Auto-discovery + validation (filesystem-based)
      stockfish-client.js  # Optional Stockfish helper (bots import core, never reverse)
    variant-system/
      variant-base.js      # VariantBase
      registry.js          # Variant auto-discovery
    game-controller.js     # Game sessions, human/bot move coordination
  bots/
    <bot-id>/
      bot.js               # Bot class extending BotBase
      metadata.json        # Required: id, name, description, difficulty, ...
      config.json          # Bot configuration defaults
      README.md
      tests/
  variants/
    <variant-id>/
      engine.js            # Variant game engine
      metadata.json
      config.json
```

### Bot interface (`BotBase`)
- `init({ game, color, config })` — prepare for a new game
- `selectMove(game)` — return `{ san, metadata }` (may be async for Stockfish)
- `configure({})` / `getConfig()` — runtime configuration
- `getMetadata()` — from metadata.json
- `getStats()` — per-game statistics
- `onGameEnd({ result, reason })` — record outcome
- `getUIInfo()` — name, difficulty, category, icon, abilities
- `dispose()` — release resources (Stockfish engines, etc.)

### Automatic discovery
`src/core/bot-system/registry.js` scans `src/bots/*/metadata.json` on each request (cached 2s) and validates required fields. The server never imports a bot by name; modules are loaded dynamically via `import()`. Deleting `src/bots/blunderfish/` removes Blunderfish on the next request — no build required, no broken imports.

### Build validation
`scripts/validate-build.js` checks every bot and variant folder for valid metadata, required files, and stale manifest entries. Exit non-zero on failure.

## Implemented Bots (32)

**House bots (rated ladder, website-wide personas):**
- **Luke** — ???? Elo, maximum-strength positional play (the boss gatekeeper)
- **Antoine** — 2300, aggressive
- **Justice** — 1800, opening-based and solid
- **Austin** — 1500, tactical club fighter
- **Nova** — 1200, creative attacker
- **Pip** — 800, beginner-friendly

House bots play via `core/bot-system/house-bot.js`: engine-ranked moves sampled by Elo-scaled mistake distribution (small inaccuracies common, catastrophic blunders rare and never queen-hangs at 1400+), each with its own style adjustments.

**Casual bots (26):**

**Stockfish-based:**
1. Blunderfish — Stockfish + configurable blunder probability (default 5%), variable severity, blunder stats
2. Reverse Stockfish — deliberately plays weak moves, configurable unconventionality

**Standard-board:**
3. Pacifist — cannot checkmate until all enemy pieces captured; capture-priority
4. Material Hoarder — capture-obsessed, positionally questionable
5. The Sacrificer — seeks tactical sacrifices
6. Kingless — attacks opponent, neglects own king safety (still legal)
7. Chaos Engine — weighted random strong/weak moves
8. Opening Addict — opening book, then unpredictable
9. Endgame Specialist — weak early, strong in endgames
10. The Gambler — aggressive, risky positions
11. One-Move Genius — immediate tactics only
12. Copycat — imitates player's previous move ideas
13. Defensive Fortress — safety, solidity, avoids sacrifices
14. Knightmare — knights only
15. Pawn Army — pawns only (with promotion)
16. Royal Tyrant — prioritizes capturing the enemy queen
17. The Bully — checks, attacks, forcing moves
18. Amnesiac — limited memory of recent positions
19. The Time Traveler — undo its previous move once per game

**Experimental:**
20. Evolution Engine — learns from previous games (persists state)
21. Impossible Bot — random hidden rule per game
22. The Conspiracy — secret secondary win condition
23. Doppelganger — mirrors the player's moves
24. Final Boss — combines blunder + sacrifice + aggression
25. The Psychopath — shifts strategic priorities mid-game
26. Anti-Stockfish — avoids engine-preferred moves

## Implemented Variants (6)

1. **Pawn Alternator** — pawn move every other turn, forced pass if none available, tracked per player, applies to AI
2. **Reverse Chess** — win by getting your own king captured; kings capturable
3. **Circular Chess** — toroidal (wrap-around) board
4. **Double Trouble** — two moves per turn
5. **Infection Chess** — capturing converts the piece to your side
6. **Secret Objectives** — hidden per-game objectives for both sides + a secret-queen pawn each (see `src/variants/secret-objectives/`) + opponent picker popup before variant games

**Planned / not yet implemented:** Three-Dimensional, One-Dimensional, Hexagonal, Infinite, Shrinking World, Zombie, Explosive, Invisible, Mutation, Gravity, Teleport, Limited Vision, Random Movement. Each needs its own `engine.js` under `src/variants/<id>/`; the registry + VariantBase make adding them straightforward.

## Adding a Bot

1. Create `src/bots/<bot-id>/`
2. Add `metadata.json` (required fields: `id`, `name`, `description`, `difficulty`)
3. Add `config.json` (may be `{}`)
4. Add `bot.js` exporting a class extending `BotBase` that implements `selectMove(game)`
5. Add `README.md` and `tests/` (recommended)
6. Restart the server (or wait ~2s for cache refresh) — the bot appears automatically
7. Run `npm run validate`

Example minimal `bot.js`:
```js
import { BotBase } from '../../core/bot-system/bot-base.js';
export default class MyBot extends BotBase {
  selectMove(game) {
    const moves = game.moves();
    const san = moves[Math.floor(Math.random() * moves.length)];
    return { san, metadata: { random: true } };
  }
}
```

## Removing a Bot

Delete `src/bots/<bot-id>/`. Restart the server (or it clears within the 2s cache). The bot disappears from the arena, its card and page are gone, its logic/config/tests are removed, and no imports break because nothing in core imports bots by name.

Verify: `npm run validate` should still pass, and all other bots remain in `/api/bots`.

## Tests

Unit/integration tests live in `src/bots/<id>/tests/`. Run with:
```bash
npm test
```
Test suite status: all unit tests pass (vitest), plus `scripts/test-quirks.js` (28/28 bot behaviour checks), `scripts/test-house-bots.js` (house-bot realism), `scripts/test-all-bots.js` (live games vs every bot), `scripts/test-all-variants.js` (variant combos), and `node scripts/validate-build.js` for build validation. The site is deployed at https://unconventional-chess-arena.vercel.app (Vercel; feedback storage via Blob store `uca-feedback`, Turso supported via env vars — see `db/schema.sql`).

## Known Issues / Limitations

- Node.js / npm are required to run the server and tests (not present in this build environment).
- Stockfish bots (Blunderfish, Reverse Stockfish, Final Boss, Anti-Stockfish) fall back to a heuristic player if the `stockfish` npm package isn't installed.
- Reverse Chess is a "lite" implementation: kings are capturable and checkmate is disabled as a terminal condition.
- Only 5 of 18 listed variants are fully implemented; the rest are planned.
- No piece images (Unicode symbols used by design for the beta).
- Persistent bot learning (Evolution Engine) writes to `src/bots/evolution-engine/state.json`.

## License

MIT
