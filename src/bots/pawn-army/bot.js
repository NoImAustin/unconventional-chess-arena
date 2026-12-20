import { BotBase } from '../../core/bot-system/bot-base.js';

// Pawn Army: only pawns move (including promotion). Engine-best pawn move;
// if no pawn can move, it reluctantly moves another piece (flagged).
export default class PawnArmy extends BotBase {
  constructor(id, metadata = {}) { super(id, metadata); }
  defaultConfig() { return {}; }
  init({ game, color, config = {} } = {}) { super.init({ game, color, config }); return this; }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;
    const pawnMoves = ranked.filter((m) => {
      const fp = game.getPiece(m.from);
      return fp && fp.type === 'p';
    });
    if (!pawnMoves.length) {
      const fb = ranked[0];
      return { san: fb.san, metadata: { pawnOnly: false, noPawnMovesAvailable: true, capture: !!fb.captured } };
    }
    const pool = pawnMoves.slice(0, Math.min(2, pawnMoves.length));
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    return {
      san: chosen.san,
      metadata: { pawnOnly: true, promotion: !!chosen.promotion, capture: !!chosen.captured, engineScore: chosen.engineScore },
    };
  }

  getStats() { return super.getStats(); }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
