import { BotBase } from '../../core/bot-system/bot-base.js';

// The Bully: engine base with a heavy premium on checks and forcing moves —
// it gives check whenever the engine says that's anywhere near playable.
export default class TheBully extends BotBase {
  constructor(id, metadata = {}) { super(id, metadata); }

  defaultConfig() { return { checkPriority: 75 }; }

  init({ game, color, config = {} } = {}) { super.init({ game, color, config }); return this; }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
    const checkP = Number(this._config.checkPriority) || 75;

    const scored = ranked.map((m) => {
      let s = m.score;
      if (m.san.includes('#')) s += 600;
      else if (m.san.includes('+')) s += checkP * 2;
      if (m.captured) s += (VALUES[m.captured] || 0) * 0.4;
      return { ...m, adjusted: s };
    });
    scored.sort((a, b) => b.adjusted - a.adjusted);

    const pool = scored.slice(0, Math.min(3, scored.length));
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    return {
      san: chosen.san,
      metadata: { check: chosen.san.includes('+') || chosen.san.includes('#'), capture: !!chosen.captured, engineScore: chosen.engineScore },
    };
  }

  getStats() { return super.getStats(); }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
