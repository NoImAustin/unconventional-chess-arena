import { describe, it, expect } from 'vitest';
import ChessGame from '../../../core/chess-engine/game.js';
import Blunderfish from '../bot.js';

describe('Blunderfish', () => {
  it('initializes with metadata', async () => {
    const bot = new Blunderfish('blunderfish', {
      name: 'Blunderfish',
      difficulty: 'hard',
      category: 'stockfish-based',
    });
    expect(bot.id).toBe('blunderfish');
    const info = bot.getUIInfo();
    expect(info.name).toBe('Blunderfish');
    expect(info.category).toBe('stockfish-based');
  });

  it('selects only legal moves (heuristic fallback, no stockfish)', async () => {
    const game = new ChessGame();
    const bot = new Blunderfish('blunderfish', {});
    bot.init({ game, color: 'b', config: { blunderProbability: 0, engineEnabled: false } });

    const result = await bot.selectMove(game);
    expect(result).not.toBeNull();
    expect(game.moves()).toContain(result.san);
  });

  it('never returns an illegal move even with 100% blunder', async () => {
    const game = new ChessGame();
    const bot = new Blunderfish('blunderfish', {});
    bot.init({ game, color: 'b', config: { blunderProbability: 100, engineEnabled: false } });

    for (let i = 0; i < 50; i++) {
      const result = await bot.selectMove(game);
      if (!result) break;
      expect(game.moves()).toContain(result.san);
      game.move(result.san);
      if (game.isGameOver()) break;
      // let the game continue with a random opponent move
      const opp = game.moves()[Math.floor(Math.random() * game.moves().length)];
      if (opp) game.move(opp);
    }
  });

  it('tracks blunders when probability > 0', async () => {
    const game = new ChessGame();
    const bot = new Blunderfish('blunderfish', {});
    // Force blunder every move
    bot.init({ game, color: 'b', config: { blunderProbability: 100, engineEnabled: false } });

    let sawBlunder = false;
    for (let i = 0; i < 20; i++) {
      const result = await bot.selectMove(game);
      if (!result) break;
      if (result.metadata && result.metadata.blundered) sawBlunder = true;
      game.move(result.san);
      if (game.isGameOver()) break;
      const opp = game.moves()[Math.floor(Math.random() * game.moves().length)];
      if (opp) game.move(opp);
    }
    // With heuristic fallback and 100% blunder, at least some should blunder (when >1 legal move)
    expect(sawBlunder).toBe(true);
  });

  it('respects 0% blunder probability (no blunders)', async () => {
    const game = new ChessGame();
    const bot = new Blunderfish('blunderfish', {});
    bot.init({ game, color: 'b', config: { blunderProbability: 0, engineEnabled: false } });

    let sawBlunder = false;
    for (let i = 0; i < 20; i++) {
      const result = await bot.selectMove(game);
      if (!result) break;
      if (result.metadata && result.metadata.blundered) sawBlunder = true;
      game.move(result.san);
      if (game.isGameOver()) break;
      const opp = game.moves()[Math.floor(Math.random() * game.moves().length)];
      if (opp) game.move(opp);
    }
    expect(sawBlunder).toBe(false);
  });

  it('reports stats after game', async () => {
    const game = new ChessGame();
    const bot = new Blunderfish('blunderfish', {});
    bot.init({ game, color: 'b', config: { engineEnabled: false } });
    const result = await bot.selectMove(game);
    game.move(result.san);
    bot.onGameEnd({ result: 'win', reason: 'checkmate' });
    const stats = bot.getStats();
    expect(stats.gamesPlayed).toBe(1);
    expect(stats.gamesWon).toBe(1);
  });

  it('disposes without error', () => {
    const bot = new Blunderfish('blunderfish', {});
    expect(() => bot.dispose()).not.toThrow();
  });
});
