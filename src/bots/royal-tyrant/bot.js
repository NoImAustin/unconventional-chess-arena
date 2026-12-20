import { BotBase } from '../../core/bot-system/bot-base.js';

// Royal Tyrant: engine base, but taking the enemy queen is worth almost
// anything — it will trade down or walk into trouble to get the queen.
export default class RoyalTyrant extends BotBase {
  constructor(id, metadata = {}) { super(id, metadata); }

  defaultConfig() { return { queenHuntWeight: 90 }; }

  init({ game, color, config = {} } = {}) { super.init({ game, color, config }); return this; }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
    const hunt = Number(this._config.queenHuntWeight) || 90;

    const scored = ranked.map((m) => {
      let s = m.score;
      if (m.captured === 'q') s += 5000 + hunt * 10;
      else if (m.captured) s += (VALUES[m.captured] || 0) * 0.5;
      if (m.san.includes('#')) s += 400;
      else if (m.san.includes('+')) s += 70;
      return { ...m, adjusted: s };
    });
    scored.sort((a, b) => b.adjusted - a.adjusted);

    const pool = scored.slice(0, Math.min(3, scored.length));
    const chosen = pool[0].captured === 'q' ? pool[0] : pool[Math.floor(Math.random() * pool.length)];

    return {
      san: chosen.san,
      metadata: { queenCapture: chosen.captured === 'q', capture: !!chosen.captured, engineScore: chosen.engineScore },
    };
  }

  getStats() { return super.getStats(); }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
