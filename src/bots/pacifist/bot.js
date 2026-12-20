import { BotBase } from '../../core/bot-system/bot-base.js';

// Pacifist: engine play with two quirks — it will not deliver checkmate
// while any enemy non-king piece remains, and captures get a bonus.
export default class Pacifist extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._capturesThisGame = 0;
    this._piecesCapturedList = [];
  }

  defaultConfig() { return { captureAggression: 70, allowCheckmateOnlyAfterClearBoard: true }; }

  init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._capturesThisGame = 0;
    this._piecesCapturedList = [];
    return this;
  }

  _enemyNonKingPieces(game) {
    const board = game.board();
    const enemyColor = this._color === 'w' ? 'b' : 'w';
    let count = 0;
    for (const row of board) for (const sq of row) {
      if (sq && sq.color === enemyColor && sq.type !== 'k') count++;
    }
    return count;
  }

  selectMove(game) {
    let ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const enemyRemaining = this._enemyNonKingPieces(game);
    if (enemyRemaining > 0 && this._config.allowCheckmateOnlyAfterClearBoard) {
      const nonMating = ranked.filter((m) => !m.san.includes('#'));
      if (nonMating.length) ranked = nonMating;
    }

    const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
    const aggression = Number(this._config.captureAggression) || 70;
    const scored = ranked.map((m) => ({
      ...m,
      adjusted: m.score + (m.captured ? (VALUES[m.captured] || 0) * (aggression / 100) : 0),
    }));
    scored.sort((a, b) => b.adjusted - a.adjusted);

    const pool = scored.slice(0, Math.min(3, scored.length));
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    if (chosen.captured) {
      this._capturesThisGame++;
      this._piecesCapturedList.push({ san: chosen.san, captured: chosen.captured });
    }

    return {
      san: chosen.san,
      metadata: {
        capture: !!chosen.captured,
        capturedPiece: chosen.captured || null,
        pacifistRule: enemyRemaining > 0,
        enemyNonKingRemaining: enemyRemaining,
        engineScore: chosen.engineScore,
      },
    };
  }

  getStats() {
    return { ...super.getStats(), capturesThisGame: this._capturesThisGame, piecesCaptured: this._piecesCapturedList };
  }

  onGameEnd({ result, reason } = {}) {
    super.onGameEnd({ result, reason });
    this._capturesThisGame = 0;
    this._piecesCapturedList = [];
  }

  dispose() { super.dispose(); }
}
