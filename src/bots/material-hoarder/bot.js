import { BotBase } from '../../core/bot-system/bot-base.js';

// Material Hoarder: engine play, but captures get a huge bonus on top of the
// engine score — it will take the free piece even when the engine says the
// position worsens, and occasionally walks into traps for a capture.
export default class MaterialHoarder extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._capturesThisGame = 0;
  }

  defaultConfig() { return { captureWeight: 85 }; }

  init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._capturesThisGame = 0;
    return this;
  }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
    const captureWeight = Number(this._config.captureWeight) || 85;

    const scored = ranked.map((m) => {
      let s = m.score;
      if (m.captured) s += (VALUES[m.captured] || 0) * (captureWeight / 50);
      if (m.san.includes('#')) s += 500;
      return { ...m, adjusted: s };
    });
    scored.sort((a, b) => b.adjusted - a.adjusted);

    const pool = scored.slice(0, Math.min(3, scored.length));
    const chosen = pool[0].captured || pool.length === 1 ? pool[0] : pool[Math.floor(Math.random() * pool.length)];
    // Prefer the top capture when the top move is one
    const pick = chosen.captured ? chosen : (scored.find((m) => m.captured) && Math.random() * 100 < captureWeight ? scored.find((m) => m.captured) : chosen);

    if (pick.captured) this._capturesThisGame++;
    return {
      san: pick.san,
      metadata: {
        capture: !!pick.captured,
        capturedPiece: pick.captured || null,
        engineScore: pick.engineScore,
        adjustedScore: Math.round(pick.adjusted),
      },
    };
  }

  getStats() { return { ...super.getStats(), capturesThisGame: this._capturesThisGame }; }
  onGameEnd() { super.onGameEnd(...arguments); this._capturesThisGame = 0; }
  dispose() { super.dispose(); }
}
