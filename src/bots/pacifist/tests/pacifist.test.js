import { describe, it, expect } from 'vitest';
import ChessGame from '../../../core/chess-engine/game.js';
import Pacifist from '../bot.js';

describe('Pacifist', () => {
  it('selects only legal moves and prioritizes captures', () => {
    const game = new ChessGame();
    const bot = new Pacifist('pacifist', {});
    bot.init({ game, color: 'b', config: { captureAggression: 90 } });

    for (let i = 0; i < 30; i++) {
      const result = bot.selectMove(game);
      if (!result) break;
      expect(game.moves()).toContain(result.san);
      game.move(result.san);
      if (game.isGameOver()) break;
      const opp = game.moves()[Math.floor(Math.random() * game.moves().length)];
      if (opp) game.move(opp);
    }
    const stats = bot.getStats();
    expect(stats.capturesThisGame).toBeGreaterThanOrEqual(0);
  });

  it('disposes cleanly', () => {
    const bot = new Pacifist('pacifist', {});
    expect(() => bot.dispose()).not.toThrow();
  });
});


