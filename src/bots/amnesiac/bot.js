import { BotBase } from '../../core/bot-system/bot-base.js';

// Amnesiac: plays on the human engine, but only remembers the last few
// moves — it picks semi-randomly from the top moves and forgets plans,
// repeats mistakes, and occasionally overlooks the obvious best move.
export default class Amnesiac extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._recent = [];
  }

  defaultConfig() { return { memoryDepth: 3 }; }

  init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._recent = [];
    return this;
  }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const depth = Math.max(1, Math.min(8, this._config.memoryDepth || 3));
    // Forgetful pick: weighted random among the top few engine moves
    const poolSize = Math.min(ranked.length, depth + 2);
    const idx = Math.min(poolSize - 1, Math.floor(Math.pow(Math.random(), 1.4) * poolSize));
    const chosen = ranked[idx];

    this._recent.push(chosen.san);
    if (this._recent.length > depth) this._recent.shift();

    return { san: chosen.san, metadata: { memoryDepth: depth, engineScore: chosen.engineScore, capture: !!chosen.captured } };
  }

  recordOpponentMove(san) {
    this._recent.push(san);
    const depth = this._config.memoryDepth || 3;
    if (this._recent.length > depth) this._recent.splice(0, this._recent.length - depth);
  }

  getStats() { return { ...super.getStats(), recentMemory: this._recent }; }
  onGameEnd() { super.onGameEnd(...arguments); this._recent = []; }
  dispose() { super.dispose(); }
}
