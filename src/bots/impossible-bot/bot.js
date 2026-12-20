import { BotBase } from '../../core/bot-system/bot-base.js';

const HIDDEN_RULES = [
  { id: 'knights-only', label: 'knights only' },
  { id: 'must-capture', label: 'must capture when possible' },
  { id: 'no-queen', label: 'never move the queen' },
  { id: 'no-castle', label: 'never castle' },
  { id: 'pawns-only', label: 'pawns only' },
  { id: 'always-check', label: 'must check when possible' },
];

// Impossible Bot: a randomly selected hidden rule governs its play each
// game. Within the rule, it picks the engine's best move.
export default class ImpossibleBot extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._hiddenRule = null;
    this._ruleRevealed = false;
  }

  defaultConfig() { return {}; }

  init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._hiddenRule = HIDDEN_RULES[Math.floor(Math.random() * HIDDEN_RULES.length)].id;
    this._ruleRevealed = false;
    return this;
  }

  _filterByRule(game, ranked) {
    const rule = this._hiddenRule;
    const pieceOf = (m) => { const fp = game.getPiece(m.from); return fp ? fp.type : null; };
    let filtered = ranked;
    if (rule === 'knights-only') filtered = ranked.filter((m) => pieceOf(m) === 'n');
    else if (rule === 'pawns-only') filtered = ranked.filter((m) => pieceOf(m) === 'p');
    else if (rule === 'no-queen') filtered = ranked.filter((m) => pieceOf(m) !== 'q');
    else if (rule === 'must-capture') filtered = ranked.filter((m) => m.captured);
    else if (rule === 'always-check') filtered = ranked.filter((m) => m.san.includes('+') || m.san.includes('#'));
    else if (rule === 'no-castle') filtered = ranked.filter((m) => !m.san.includes('O-O'));
    return filtered.length ? filtered : ranked;
  }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const pool = this._filterByRule(game, ranked);
    const chosen = BotBase.pickTop(pool, { withinCp: 60 }) || pool[0];

    return {
      san: chosen.san,
      metadata: { hiddenRule: this._hiddenRule, ruleRevealed: this._ruleRevealed, poolSize: pool.length, engineScore: chosen.engineScore },
    };
  }

  revealRule() { this._ruleRevealed = true; }

  getStats() { return { ...super.getStats(), hiddenRule: this._hiddenRule, ruleRevealed: this._ruleRevealed }; }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
