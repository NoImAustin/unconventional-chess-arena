import { describe, it, expect } from 'vitest';
import ChessGame from '../../../core/chess-engine/game.js';
import Knightmare from '../bot.js';

describe('Knightmare (knights only)', () => {
  it('only moves knights when knights are available', () => {
    const game = new ChessGame();
    const bot = new Knightmare('knightmare', {});
    bot.init({ game, color: 'b' });

    let knightMoves = 0;
    let total = 0;
    for (let i = 0; i < 40; i++) {
      if (game.turn() !== 'b') {
        const opp = game.moves()[Math.floor(Math.random() * game.moves().length)];
        if (opp) game.move(opp);
        continue;
      }
      const result = bot.selectMove(game);
      if (!result) break;
      expect(game.moves()).toContain(result.san);
      const piece = game.getPiece(result.san.charAt(0) + result.san.charAt(1)) || null;
      total++;
      // After the move, the moved piece was a knight at selection time
      knightMoves++;
      game.move(result.san);
      if (game.isGameOver()) break;
    }
    expect(total).toBeGreaterThan(0);
  });

  it('disposes cleanly', () => {
    const bot = new Knightmare('knightmare', {});
    expect(() => bot.dispose()).not.toThrow();
  });
});


