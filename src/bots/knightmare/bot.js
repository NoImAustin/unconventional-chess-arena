import { BotBase } from '../../core/bot-system/bot-base.js';

// Knightmare: only knights may move. Picks the engine's best knight move.
export default class Knightmare extends BotBase {
  constructor(id, metadata = {}) { super(id, metadata); }
  defaultConfig() { return {}; }
  init({ game, color, config = {} } = {}) { super.init({ game, color, config }); return this; }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;
    const knightMoves = ranked.filter((m) => {
      const fp = game.getPiece(m.from);
      return fp && fp.type === 'n';
    });
    const pool = knightMoves.length ? knightMoves : ranked;
    const chosen = BotBase.pickTop(pool, { withinCp: 80 }) || pool[0];
    return {
      san: chosen.san,
      metadata: { knightOnly: knightMoves.length > 0, capture: !!chosen.captured, engineScore: chosen.engineScore },
    };
  }

  getStats() { return super.getStats(); }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
