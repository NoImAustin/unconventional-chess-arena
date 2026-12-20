import { BotBase } from '../../core/bot-system/bot-base.js';

// Endgame Specialist: depth-1-and-sloppy early, depth-3 precision once the
// board thins out (total pieces <= endgameThreshold).
export default class EndgameSpecialist extends BotBase {
  constructor(id, metadata = {}) { super(id, metadata); }

  defaultConfig() { return { endgameThreshold: 6, weaknessFactor: 60 }; }

  init({ game, color, config = {} } = {}) { super.init({ game, color, config }); return this; }

  _pieceCount(game) {
    let n = 0;
    for (const row of game.board()) for (const sq of row) if (sq) n++;
    return n;
  }

  selectMove(game) {
    const pieceCount = this._pieceCount(game);
    const isEndgame = pieceCount <= (this._config.endgameThreshold || 6);

    const ranked = BotBase.engineRank(game, { depth: isEndgame ? 3 : 1 });
    if (!ranked.length) return null;

    let chosen;
    if (isEndgame) {
      const pool = ranked.slice(0, Math.min(2, ranked.length));
      chosen = pool[Math.floor(Math.random() * pool.length)];
    } else {
      // Weak early: pick from the worse half of depth-1 moves
      const start = Math.floor(ranked.length / 2);
      const pool = ranked.slice(start);
      chosen = pool[Math.floor(Math.random() * pool.length)] || ranked[0];
    }

    return {
      san: chosen.san,
      metadata: { endgame: isEndgame, pieceCount, weak: !isEndgame, engineScore: chosen.engineScore, capture: !!chosen.captured },
    };
  }

  getStats() { return super.getStats(); }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
