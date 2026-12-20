import { BotBase } from '../../core/bot-system/bot-base.js';

function pieceTypeFromSan(san) {
  if (!san) return 'p';
  const first = san[0];
  if ('NBRQK'.includes(first)) return first.toLowerCase();
  return 'p';
}

// Doppelganger: mirrors the player's last move idea — same piece type,
// engine's best move with that piece.
export default class Doppelganger extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._opponentMoves = [];
  }

  defaultConfig() { return { mirrorProbability: 70 }; }

  init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._opponentMoves = [];
    return this;
  }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const mirror = Math.random() * 100 < (this._config.mirrorProbability || 70);
    let chosen = null;

    if (mirror && this._opponentMoves.length) {
      const lastType = this._opponentMoves[this._opponentMoves.length - 1].type || pieceTypeFromSan(this._opponentMoves[this._opponentMoves.length - 1].san);
      const sameType = ranked.filter((m) => {
        const fp = game.getPiece(m.from);
        return fp && fp.type === lastType;
      });
      if (sameType.length) chosen = BotBase.pickTop(sameType, { withinCp: 60 }) || sameType[0];
    }

    if (!chosen) {
      const pool = ranked.slice(0, Math.min(4, ranked.length));
      chosen = pool[Math.floor(Math.random() * pool.length)];
    }

    return { san: chosen.san, metadata: { mirrored: !!mirror, capture: !!chosen.captured, engineScore: chosen.engineScore } };
  }

  recordOpponentMove(san, from, to, pieceType) {
    this._opponentMoves.push({ san, from, to, type: pieceType || pieceTypeFromSan(san) });
    if (this._opponentMoves.length > 8) this._opponentMoves.shift();
  }

  getStats() { return { ...super.getStats(), opponentMovesRemembered: this._opponentMoves.length }; }
  onGameEnd() { super.onGameEnd(...arguments); this._opponentMoves = []; }
  dispose() { super.dispose(); }
}
