# Blunderfish

A Stockfish-powered engine with a configurable independent chance to blunder on every move.

## How it works
1. Stockfish calculates the best move at a configurable depth (default 12).
2. Before playing, Blunderfish rolls the blunder probability (default 5%).
3. On a blunder, it rejects the best move and plays a legal but significantly worse move.
   - Severity varies: minor inaccuracy, moderate blunder, or catastrophic gift.
4. Blunders are tracked and reported after the game.

## Configuration
| Key | Type | Default | Description |
|-----|------|---------|-------------|
| blunderProbability | number (0-100) | 5 | Chance to blunder on any move, in percent |
| stockfishDepth | number (1-20) | 12 | Stockfish search depth |

## Folder deletion
Delete `src/bots/blunderfish/` and Blunderfish disappears from the arena. Nothing else references it.

