import { BotBase } from '../../core/bot-system/bot-base.js';
import { stockfishBestMove } from '../../core/bot-system/stockfish-client.js';

// Blunderfish: every move, independently rolls blunderProbability%.
// On a blunder it plays a legal move that is measurably worse than the
// engine's best (severity varies). Otherwise it plays the engine's best move.
export default class Blunderfish extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._blundersThisGame = 0;
    this._totalMoves = 0;
    this._blunderEvents = [];
    this._engineFailures = 0;
  }

  defaultConfig() {
    return { blunderProbability: 5, stockfishDepth: 10, engineEnabled: true };
  }

  async init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._blundersThisGame = 0;
    this._totalMoves = 0;
    this._blunderEvents = [];
    return this;
  }

  async selectMove(game) {
    this._totalMoves++;
    const ranked = BotBase.engineRank(game, { depth: 3 });
    if (!ranked.length) return null;
    const best = ranked[0];

    // Reference move: Stockfish when available, else the search engine's best.
    let refMove = best;
    let source = 'search';
    if (this._config.engineEnabled) {
      try {
        const uci = await stockfishBestMove(game.fen(), { depth: this._config.stockfishDepth || 10, timeoutMs: 5000 });
        if (uci) {
          const san = game.uciToSan ? game.uciToSan(uci) : null;
          const found = san ? ranked.find((m) => m.san === san) : null;
          if (found) { refMove = found; source = 'stockfish'; }
        }
      } catch { this._engineFailures++; }
    }

    const p = Number(this._config.blunderProbability) || 0;
    let chosen = refMove;
    let blundered = false;

    if (Math.random() * 100 < p && ranked.length > 1) {
      const refScore = best.score;
      const lossOf = (m) => refScore - m.score;
      const worse = ranked.filter((m) => m !== refMove && lossOf(m) >= 80);
      const pool = worse.length ? worse : ranked.filter((m) => m !== refMove);
      const roll = Math.random();
      let tier;
      if (roll < 0.6) tier = pool.filter((m) => lossOf(m) < 300);        // minor inaccuracy
      else if (roll < 0.9) tier = pool.filter((m) => lossOf(m) >= 300 && lossOf(m) < 800); // serious blunder
      else tier = pool.filter((m) => lossOf(m) >= 800);                    // catastrophe
      if (!tier.length) tier = pool;
      const pick = tier[Math.floor(Math.random() * tier.length)];
      if (pick) {
        chosen = pick;
        blundered = true;
        this._blundersThisGame++;
        const loss = lossOf(pick);
        this._blunderEvents.push({
          moveNumber: this._totalMoves,
          san: pick.san,
          insteadOf: refMove.san,
          evalLossCp: Math.round(loss),
          severity: loss >= 800 ? 'catastrophe' : loss >= 300 ? 'serious' : 'minor',
        });
        if (game.addBlunderEvent) {
          game.addBlunderEvent({ san: pick.san, moveNumber: this._totalMoves, color: this._color, evalLossCp: Math.round(loss) });
        }
      }
    }

    // Non-blunder search moves vary among near-best choices (no fixed lines)
    if (!blundered && source === 'search') {
      chosen = BotBase.pickTop(ranked, { withinCp: 30 }) || chosen;
    }

    return {
      san: chosen.san,
      metadata: {
        blundered,
        source,
        chosenScore: chosen.score,
        bestScore: best.score,
        evalLossCp: Math.round(best.score - chosen.score),
        totalMoves: this._totalMoves,
        blundersThisGame: this._blundersThisGame,
        blunderProbability: p,
      },
    };
  }

  getStats() {
    return {
      ...super.getStats(),
      blundersThisGame: this._blundersThisGame,
      totalMoves: this._totalMoves,
      blunderRate: this._totalMoves ? ((this._blundersThisGame / this._totalMoves) * 100).toFixed(1) + '%' : '0%',
      blunderEvents: this._blunderEvents,
      engineFailures: this._engineFailures,
    };
  }

  onGameEnd({ result, reason } = {}) {
    super.onGameEnd({ result, reason });
    this._blundersThisGame = 0;
    this._totalMoves = 0;
    this._blunderEvents = [];
  }

  getUIInfo() {
    const info = super.getUIInfo();
    info.configurable = ['blunderProbability', 'stockfishDepth'];
    return info;
  }

  dispose() { super.dispose(); }
}
