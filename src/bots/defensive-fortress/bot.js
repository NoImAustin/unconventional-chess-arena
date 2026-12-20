import { BotBase } from '../../core/bot-system/bot-base.js';

// Defensive Fortress: plays solid, safe chess on top of the depth-3 engine.
// Penalises any move that leaves a piece hanging to a free capture, avoids
// early king walks, and prefers castling/development among near-best moves.
export default class DefensiveFortress extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
  }

  defaultConfig() { return { safetyWeight: 80 }; }

  init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    return this;
  }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 3 });
    if (!ranked.length) return null;

    const safety = Number(this._config.safetyWeight) || 80;
    let histLen = 0;
    try { histLen = (game.history() || []).length; } catch {}

    const scored = ranked.map((m) => {
      let s = m.score;
      // Strong penalty for leaving a piece en prise
      const hang = BotBase.hangingAfter(game, m.san);
      if (hang.hangs) s -= hang.value * (safety / 40);
      // Castling is safety we like
      if (m.san.includes('O-O')) s += 40;
      // Early king moves (that aren't castling) are what gets kings killed
      if (m.piece === 'k' && histLen < 12 && !m.san.includes('O-O')) s -= 25;
      return { ...m, score: s, adjusted: s };
    });
    scored.sort((a, b) => b.adjusted - a.adjusted);

    // Among near-best moves, prefer the safest-looking (already adjusted);
    // small random tie-break for variety.
    const bestAdj = scored[0].adjusted;
    const pool = scored.filter((m) => bestAdj - m.adjusted <= 30);
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    return {
      san: chosen.san,
      metadata: {
        capture: !!chosen.captured,
        capturedPiece: chosen.captured || null,
        engineScore: chosen.engineScore,
        hangsPiece: BotBase.hangingAfter(game, chosen.san).hangs,
        safety,
      },
    };
  }

  getStats() { return super.getStats(); }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
