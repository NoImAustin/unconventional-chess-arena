import { BotBase } from '../../core/bot-system/bot-base.js';

// The Sacrificer: engine play, but moves that hang its own piece for
// attacking chances (checks, opened lines, complications) get a bonus —
// it happily gives material for tactical chaos.
export default class TheSacrificer extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._sacrificesThisGame = 0;
  }

  defaultConfig() { return { sacrificeWillingness: 60 }; }

  init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._sacrificesThisGame = 0;
    return this;
  }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const willingness = Number(this._config.sacrificeWillingness) || 60;
    const scored = ranked.map((m) => {
      let s = m.score;
      if (m.san.includes('#')) s += 500;
      else if (m.san.includes('+')) s += 120;
      const hang = BotBase.hangingAfter(game, m.san);
      const isSacrifice = hang.hangs && !m.captured && hang.value >= 300;
      if (isSacrifice) s += willingness * 3;
      return { ...m, adjusted: s, isSacrifice };
    });
    scored.sort((a, b) => b.adjusted - a.adjusted);

    const poolSize = Math.max(2, Math.floor(scored.length * (willingness / 100)));
    const pool = scored.slice(0, Math.min(poolSize, scored.length));
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    if (chosen.isSacrifice) this._sacrificesThisGame++;
    return {
      san: chosen.san,
      metadata: {
        sacrifice: !!chosen.isSacrifice,
        capture: !!chosen.captured,
        capturedPiece: chosen.captured || null,
        engineScore: chosen.engineScore,
      },
    };
  }

  getStats() { return { ...super.getStats(), sacrificesThisGame: this._sacrificesThisGame }; }
  onGameEnd() { super.onGameEnd(...arguments); this._sacrificesThisGame = 0; }
  dispose() { super.dispose(); }
}
