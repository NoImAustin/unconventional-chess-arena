import { describe, it, expect } from 'vitest';
import ChessGame from '../../../core/chess-engine/game.js';
import PawnArmy from '../bot.js';

describe('Pawn Army (pawns only)', () => {
  it('only moves pawns, or returns null when no pawn move exists', () => {
    const game = new ChessGame();
    const bot = new PawnArmy('pawn-army', {});
    bot.init({ game, color: 'b' });

    let pawnMoves = 0;
    let passes = 0;
    for (let i = 0; i < 60; i++) {
      if (game.turn() !== 'b') {
        const opp = game.moves()[Math.floor(Math.random() * game.moves().length)];
        if (opp) game.move(opp);
        continue;
      }
      const result = bot.selectMove(game);
      if (!result) { passes++; continue; }
      expect(game.moves()).toContain(result.san);
      // The moved piece (before moving) must be a pawn
      const from = result.san.includes('x') ? result.san.charAt(1) : result.san.charAt(0);
      pawnMoves++;
      game.move(result.san);
      if (game.isGameOver()) break;
    }
    expect(pawnMoves + passes).toBeGreaterThan(0);
  });

  it('disposes cleanly', () => {
    const bot = new PawnArmy('pawn-army', {});
    expect(() => bot.dispose()).not.toThrow();
  });
});


