import { BotBase } from '../../core/bot-system/bot-base.js';

// Kingless: attacks relentlessly, barely guards its own king — but the
// engine base still keeps it from walking into immediate mate.
export default class Kingless extends BotBase {
  constructor(id, metadata = {}) { super(id, metadata); }

  defaultConfig() { return { ownKingSafetyWeight: 10 }; }

  init({ game, color, config = {} } = {}) { super.init({ game, color, config }); return this; }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
    const ownKingSafety = Number(this._config.ownKingSafetyWeight) || 10;

    const scored = ranked.map((m) => {
      let s = m.score;
      if (m.san.includes('#')) s += 600;
      else if (m.san.includes('+')) s += 140;
      if (m.captured) s += (VALUES[m.captured] || 0) * 0.8;
      // Neglect own king: discouraged from "wasting" moves on king safety
      if (m.piece === 'k' && !m.san.includes('#')) s -= (100 - ownKingSafety);
      // Advancing pieces toward the enemy camp is rewarded
      const rank = parseInt(m.to[1], 10);
      const advancing = this._color === 'w' ? rank >= 5 : rank <= 4;
      if (advancing && m.piece && m.piece !== 'p') s += 25;
      return { ...m, adjusted: s };
    });
    scored.sort((a, b) => b.adjusted - a.adjusted);

    const pool = scored.slice(0, Math.min(4, scored.length));
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    return {
      san: chosen.san,
      metadata: {
        capture: !!chosen.captured,
        capturedPiece: chosen.captured || null,
        check: chosen.san.includes('+') || chosen.san.includes('#'),
        engineScore: chosen.engineScore,
      },
    };
  }

  getStats() { return super.getStats(); }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
