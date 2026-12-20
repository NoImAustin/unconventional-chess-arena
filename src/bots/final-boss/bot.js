import { BotBase } from '../../core/bot-system/bot-base.js';
import { stockfishBestMove } from '../../core/bot-system/stockfish-client.js';

// Final Boss: engine play with a boss-like mix — occasional blunders,
// tactical sacrifices, and mostly strong (Stockfish-referenced) moves.
export default class FinalBoss extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._engineFailures = 0;
  }

  defaultConfig() { return { blunderChance: 10, sacrificeChance: 30, aggression: 80 }; }

  async init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._engineFailures = 0;
    return this;
  }

  selectMove(game) { return this._selectMoveAsync(game); }

  async _selectMoveAsync(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const { blunderChance = 10, sacrificeChance = 30, aggression = 80 } = this._config;

    let stockSan = null;
    try {
      const uci = await stockfishBestMove(game.fen(), { depth: 10, timeoutMs: 5000 });
      if (uci) stockSan = game.uciToSan ? game.uciToSan(uci) : null;
    } catch { this._engineFailures++; }

    // Aggression bonus on top of engine scores
    const scored = ranked.map((m) => {
      let s = m.score;
      if (m.san.includes('#')) s += 500;
      else if (m.san.includes('+')) s += aggression * 0.8;
      if (m.captured) s += 60;
      return { ...m, adjusted: s };
    }).sort((a, b) => b.adjusted - a.adjusted);

    let chosen = scored[0];
    let mode = 'strong';

    const roll = Math.random() * 100;
    if (roll < blunderChance && scored.length > 2) {
      const worse = scored.filter((m) => scored[0].score - m.score >= 150);
      const pool = worse.length ? worse : scored.slice(1);
      chosen = pool[Math.floor(Math.random() * Math.min(4, pool.length))];
      mode = 'blunder';
    } else if (roll < blunderChance + sacrificeChance) {
      const sacs = scored.filter((m) => {
        const h = BotBase.hangingAfter(game, m.san);
        return h.hangs && h.value >= 300 && !m.captured;
      });
      if (sacs.length) { chosen = sacs[Math.floor(Math.random() * sacs.length)]; mode = 'sacrifice'; }
    } else if (stockSan) {
      const found = scored.find((m) => m.san === stockSan);
      if (found) chosen = found;
    }

    return {
      san: chosen.san,
      metadata: { mode, stockfishBest: stockSan, engineScore: chosen.engineScore, capture: !!chosen.captured, engineFailed: this._engineFailures > 0 },
    };
  }

  getStats() { return { ...super.getStats(), engineFailures: this._engineFailures }; }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
