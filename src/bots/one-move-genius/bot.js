import { BotBase } from '../../core/bot-system/bot-base.js';

// One-Move Genius: depth-1 engine only — it sees captures, checks and mates
// right now, and literally nothing beyond that. Fast and tactical, blind
// to combinations and traps.
export default class OneMoveGenius extends BotBase {
  constructor(id, metadata = {}) { super(id, metadata); }

  defaultConfig() { return { tacticBonus: 80 }; }

  init({ game, color, config = {} } = {}) { super.init({ game, color, config }); return this; }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 1 });
    if (!ranked.length) return null;

    const bonus = Number(this._config.tacticBonus) || 80;
    // Usually takes the best immediate move; sometimes a lesser tactic
    let chosen;
    if (Math.random() * 100 < bonus) {
      chosen = ranked[0];
    } else {
      const poolSize = Math.max(1, Math.round(ranked.length * 0.4));
      const pool = ranked.slice(0, Math.min(poolSize, ranked.length));
      chosen = pool[Math.floor(Math.random() * pool.length)];
    }

    return {
      san: chosen.san,
      metadata: { immediate: true, capture: !!chosen.captured, capturedPiece: chosen.captured || null, engineScore: chosen.engineScore },
    };
  }

  getStats() { return super.getStats(); }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
