import { BotBase } from '../../core/bot-system/bot-base.js';
import { stockfishBestMove } from '../../core/bot-system/stockfish-client.js';

// Reverse Stockfish: knows the best move (Stockfish + search agree almost
// always) and deliberately avoids it, seeking the moves engines hate.
export default class ReverseStockfish extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._engineFailures = 0;
  }

  defaultConfig() { return { unconventionality: 70, stockfishDepth: 10 }; }

  async init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._engineFailures = 0;
    return this;
  }

  selectMove(game) { return this._selectMoveAsync(game); }

  async _selectMoveAsync(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const unconventionality = Number(this._config.unconventionality) || 70;

    let bestSan = ranked[0].san;
    try {
      const uci = await stockfishBestMove(game.fen(), { depth: this._config.stockfishDepth || 10, timeoutMs: 5000 });
      if (uci) {
        const san = game.uciToSan ? game.uciToSan(uci) : null;
        if (san && ranked.some((m) => m.san === san)) bestSan = san;
      }
    } catch { this._engineFailures++; }

    let chosen;
    if (Math.random() * 100 < unconventionality) {
      // Avoid the engine's best; bias toward the worst moves
      const worse = ranked.filter((m) => m.san !== bestSan);
      if (worse.length) {
        const idx = Math.min(worse.length - 1, Math.floor(Math.pow(Math.random(), 0.6) * worse.length));
        // idx 0 = second-best; bias toward the END (worst) instead:
        chosen = worse[worse.length - 1 - idx];
      } else chosen = ranked[0];
    } else {
      chosen = ranked.find((m) => m.san === bestSan) || ranked[ranked.length - 1];
    }

    return {
      san: chosen.san,
      metadata: {
        unconventional: chosen.san !== bestSan,
        stockfishBest: bestSan,
        engineScore: chosen.engineScore,
        bestScore: ranked[0].engineScore,
        engineFailed: this._engineFailures > 0,
      },
    };
  }

  getStats() { return { ...super.getStats(), engineFailures: this._engineFailures }; }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
