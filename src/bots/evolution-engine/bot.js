import { BotBase } from '../../core/bot-system/bot-base.js';
import { promises as fs } from 'fs';
import path from 'path';

const STATE_FILE = path.join(process.cwd(), 'src', 'bots', 'evolution-engine', 'state.json');

// Evolution Engine: learns which moves led to wins from its own table of
// past positions, blended with the human engine's ranking so unexplored
// positions still get sane moves.
export default class EvolutionEngine extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._table = {};
    this._games = [];
  }

  defaultConfig() { return { learningRate: 30, exploration: 20 }; }

  async init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    await this._loadState();
    this._games = [];
    return this;
  }

  async _loadState() {
    try {
      const raw = await fs.readFile(STATE_FILE, 'utf8');
      this._table = JSON.parse(raw);
    } catch { this._table = {}; }
  }

  async _saveState() {
    try { await fs.writeFile(STATE_FILE, JSON.stringify(this._table, null, 2), 'utf8'); } catch {}
  }

  selectMove(game) {
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const exploration = Number(this._config.exploration) || 20;
    const key = game.fen();
    const entry = this._table[key] || {};

    const scored = ranked.map((m) => {
      const past = entry[m.san] || 0;
      // Learned bonus dominates when known; engine score breaks new ground
      return { ...m, adjusted: past * 10 + m.engineScore / 20 + Math.random() * exploration };
    });
    scored.sort((a, b) => b.adjusted - a.adjusted);

    const chosen = scored[0];
    this._games.push({ key, san: chosen.san, color: this._color });
    return {
      san: chosen.san,
      metadata: { learned: !!entry[chosen.san], exploration, engineScore: chosen.engineScore },
    };
  }

  async onGameEnd({ result } = {}) {
    super.onGameEnd({ result });
    const outcome = result === 'win' ? 1 : result === 'loss' ? -1 : 0;
    const lr = Number(this._config.learningRate) || 30;
    for (const g of this._games) {
      if (!this._table[g.key]) this._table[g.key] = {};
      this._table[g.key][g.san] = (this._table[g.key][g.san] || 0) + outcome * lr;
    }
    await this._saveState();
    this._games = [];
  }

  getStats() { return { ...super.getStats(), learnedPositions: Object.keys(this._table).length }; }
  dispose() { super.dispose(); }
}
