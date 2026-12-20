import { BotBase } from '../../core/bot-system/bot-base.js';

// The Gambler: engine base, but risky moves (hanging pieces, early queen
// sorties, checks) get boosted by its risk level.
export default class TheGambler extends BotBase {
  constructor(id, metadata = {}) { super(id, metadata); }

  defaultConfig() { return { riskLevel: 70 }; }

  init({ game, color, config = {} } = {}) { super.init({ game, color, config }); return this; }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
    const risk = Number(this._config.riskLevel) || 70;

    const scored = ranked.map((m) => {
      let s = m.score;
      if (m.san.includes('#')) s += 500;
      else if (m.san.includes('+')) s += 90;
      if (m.captured) s += (VALUES[m.captured] || 0) * 0.6;
      if (m.piece === 'q') s += risk * 0.8;
      const hang = BotBase.hangingAfter(game, m.san);
      if (hang.hangs) s += risk * 0.9;
      return { ...m, adjusted: s };
    });
    scored.sort((a, b) => b.adjusted - a.adjusted);

    const poolSize = Math.max(2, Math.round(scored.length * (risk / 100)));
    const pool = scored.slice(0, Math.min(poolSize, scored.length));
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    return {
      san: chosen.san,
      metadata: { capture: !!chosen.captured, capturedPiece: chosen.captured || null, engineScore: chosen.engineScore, risk },
    };
  }

  getStats() { return super.getStats(); }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
