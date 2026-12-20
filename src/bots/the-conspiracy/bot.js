import { BotBase } from '../../core/bot-system/bot-base.js';

// The Conspiracy: engine play towards a secret secondary objective
// (capture the queen / advance its king / take a material lead).
// Completing it wins the game in addition to normal checkmate.
const OBJECTIVES = ['capture-queen', 'king-advance', 'material-lead'];

export default class TheConspiracy extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._objective = null;
    this._objectiveRevealed = false;
  }

  defaultConfig() { return {}; }

  init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._objective = OBJECTIVES[Math.floor(Math.random() * OBJECTIVES.length)];
    this._objectiveRevealed = false;
    return this;
  }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const scored = ranked.map((m) => {
      let s = m.score;
      if (m.san.includes('#')) s += 600;
      else if (m.san.includes('+')) s += 40;
      if (this._objective === 'capture-queen' && m.captured === 'q') s += 5000;
      if (this._objective === 'king-advance' && m.piece === 'k') s += 70;
      if (this._objective === 'material-lead' && m.captured) s += 120;
      return { ...m, adjusted: s };
    });
    scored.sort((a, b) => b.adjusted - a.adjusted);

    const pool = scored.slice(0, Math.min(3, scored.length));
    const chosen = pool[0].captured === 'q' ? pool[0] : pool[Math.floor(Math.random() * pool.length)];

    return {
      san: chosen.san,
      metadata: {
        objective: this._objective,
        objectiveRevealed: this._objectiveRevealed,
        capture: !!chosen.captured,
        capturedPiece: chosen.captured || null,
        queenCapture: chosen.captured === 'q',
        engineScore: chosen.engineScore,
      },
    };
  }

  revealObjective() { this._objectiveRevealed = true; }

  getStats() { return { ...super.getStats(), objective: this._objective, objectiveRevealed: this._objectiveRevealed }; }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
