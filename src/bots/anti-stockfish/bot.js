import { BotBase } from '../../core/bot-system/bot-base.js';
import { stockfishBestMove } from '../../core/bot-system/stockfish-client.js';

// Anti-Stockfish: specifically avoids the engine's top choice and looks for
// the offbeat moves traditional engines overlook (still engine-ranked sane-ish).
export default class AntiStockfish extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._engineFailures = 0;
  }

  defaultConfig() { return { avoidBestMoveChance: 75 }; }

  async init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._engineFailures = 0;
    return this;
  }

  selectMove(game) { return this._selectMoveAsync(game); }

  async _selectMoveAsync(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const avoidChance = Number(this._config.avoidBestMoveChance) || 75;
    let bestSan = ranked[0].san;
    try {
      const uci = await stockfishBestMove(game.fen(), { depth: 10, timeoutMs: 5000 });
      if (uci) {
        const san = game.uciToSan ? game.uciToSan(uci) : null;
        if (san && ranked.some((m) => m.san === san)) bestSan = san;
      }
    } catch { this._engineFailures++; }

    let chosen;
    if (Math.random() * 100 < avoidChance) {
      const others = ranked.filter((m) => m.san !== bestSan);
      // Interesting unconventional moves: mostly from the upper-middle of the ranking
      const mid = others.slice(0, Math.max(1, Math.floor(others.length / 2)));
      chosen = mid[Math.floor(Math.random() * mid.length)] || ranked[0];
    } else {
      chosen = ranked.find((m) => m.san === bestSan) || ranked[0];
    }

    return {
      san: chosen.san,
      metadata: {
        avoidedBestMove: chosen.san !== bestSan,
        stockfishBest: bestSan,
        engineScore: chosen.engineScore,
        engineFailed: this._engineFailures > 0,
      },
    };
  }

  getStats() { return { ...super.getStats(), engineFailures: this._engineFailures }; }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
