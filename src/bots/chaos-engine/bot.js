import { BotBase } from '../../core/bot-system/bot-base.js';

// Chaos Engine: weighted random pick from the engine's ranked moves.
// Low chaosLevel = usually the best move; high = nearly uniform random.
export default class ChaosEngine extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
  }

  defaultConfig() { return { chaosLevel: 50 }; }

  init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    return this;
  }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const chaos = Number(this._config.chaosLevel) || 50;
    const n = ranked.length;
    let index;
    if (chaos <= 5) index = 0;
    else if (chaos >= 95) index = Math.floor(Math.random() * n);
    else {
      const skew = 1 + (chaos / 100) * 4;
      index = Math.min(n - 1, Math.floor(Math.pow(Math.random(), skew) * n));
    }
    const chosen = ranked[index];

    return {
      san: chosen.san,
      metadata: {
        rank: index + 1,
        of: n,
        chaosLevel: chaos,
        engineScore: chosen.engineScore,
        capture: !!chosen.captured,
      },
    };
  }

  getStats() { return super.getStats(); }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
