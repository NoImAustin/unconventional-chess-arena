import { BotBase } from '../../core/bot-system/bot-base.js';

const MODES = ['aggressive', 'defensive', 'tactical', 'reckless'];
const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

// The Psychopath: engine play whose priorities lurch between modes every
// few moves — aggressive, defensive, tactical, reckless.
export default class Psychopath extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._mode = 'aggressive';
    this._movesInMode = 0;
  }

  defaultConfig() { return { shiftFrequency: 6 }; }

  init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._mode = MODES[Math.floor(Math.random() * MODES.length)];
    this._movesInMode = 0;
    return this;
  }

  _maybeShift() {
    const freq = Number(this._config.shiftFrequency) || 6;
    this._movesInMode++;
    if (this._movesInMode >= freq) {
      this._mode = MODES[Math.floor(Math.random() * MODES.length)];
      this._movesInMode = 0;
    }
  }

  selectMove(game) {
    this._maybeShift();
    const ranked = BotBase.engineRank(game, { depth: 2 });
    if (!ranked.length) return null;

    const scored = ranked.map((m) => {
      let s = m.score;
      const mode = this._mode;
      if (mode === 'aggressive') {
        if (m.san.includes('+') || m.san.includes('#')) s += 120;
        if (m.captured === 'q') s += 300;
      } else if (mode === 'defensive') {
        const hang = BotBase.hangingAfter(game, m.san);
        if (hang.hangs) s -= hang.value;
        if (m.san.includes('O-O')) s += 40;
      } else if (mode === 'tactical') {
        if (m.captured) s += (VALUES[m.captured] || 0);
      } else if (mode === 'reckless') {
        s += Math.random() * 160;
        if (m.piece === 'q') s += 60;
      }
      return { ...m, adjusted: s };
    });
    scored.sort((a, b) => b.adjusted - a.adjusted);

    const pool = scored.slice(0, Math.min(3, scored.length));
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    return { san: chosen.san, metadata: { mode: this._mode, movesInMode: this._movesInMode, capture: !!chosen.captured, engineScore: chosen.engineScore } };
  }

  getStats() { return { ...super.getStats(), mode: this._mode }; }
  onGameEnd() { super.onGameEnd(...arguments); }
  dispose() { super.dispose(); }
}
