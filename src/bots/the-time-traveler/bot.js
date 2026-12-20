import { BotBase } from '../../core/bot-system/bot-base.js';

// The Time Traveler: engine play, with a limited ability to undo its
// previous move (handled by the game controller).
export default class TheTimeTraveler extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._undoRemaining = 1;
    this._myMoves = [];
  }

  defaultConfig() { return { undoLimit: 1 }; }

  init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._undoRemaining = Number(this._config.undoLimit) || 1;
    this._myMoves = [];
    return this;
  }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const canUndo = this._undoRemaining > 0 && this._myMoves.length > 0;
    if (canUndo && Math.random() < 0.12) {
      return { san: null, undo: true, metadata: { timeTravel: true, undoRemaining: this._undoRemaining - 1 } };
    }

    const pool = ranked.slice(0, Math.min(3, ranked.length));
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    this._myMoves.push(chosen.san);

    return {
      san: chosen.san,
      metadata: { timeTravel: false, undoRemaining: this._undoRemaining, capture: !!chosen.captured, engineScore: chosen.engineScore },
    };
  }

  recordMyMove(san) { if (san) this._myMoves.push(san); }
  consumeUndo() { if (this._undoRemaining > 0) this._undoRemaining--; }

  getStats() { return { ...super.getStats(), undoRemaining: this._undoRemaining, myMoves: this._myMoves.length }; }

  onGameEnd() {
    super.onGameEnd(...arguments);
    this._undoRemaining = Number(this._config.undoLimit) || 1;
    this._myMoves = [];
  }

  dispose() { super.dispose(); }
}
