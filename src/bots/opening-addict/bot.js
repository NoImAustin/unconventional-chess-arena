import { BotBase } from '../../core/bot-system/bot-base.js';

const OPENING_BOOK = {
  '': ['e4', 'd4', 'c4', 'Nf3'],
  'e4': ['e5', 'c5', 'e6', 'c6'],
  'e4 e5': ['Nf3', 'Nc3', 'Bc4', 'd4'],
  'e4 e5 Nf3': ['Nc6', 'd6', 'd5', 'f5'],
  'e4 e5 Nf3 Nc6': ['Bb5', 'Bc4', 'd4', 'Nxe5'],
  'd4': ['d5', 'Nf6', 'd6', 'g6'],
  'd4 d5': ['c4', 'Nf3', 'e3', 'Nc3'],
  'c4': ['e5', 'c5', 'Nf6', 'e6'],
};

// Opening Addict: book moves while in theory, then depth-1 chaos afterwards.
export default class OpeningAddict extends BotBase {
  constructor(id, metadata = {}) {
    super(id, metadata);
    this._inBook = true;
    this._pliesOutOfBook = 0;
  }

  defaultConfig() { return { bookDepth: 8 }; }

  init({ game, color, config = {} } = {}) {
    super.init({ game, color, config });
    this._inBook = true;
    this._pliesOutOfBook = 0;
    return this;
  }

  _bookMove(game) {
    const key = (game.history() || []).join(' ');
    const options = OPENING_BOOK[key];
    if (!options) return null;
    const legal = game.moves();
    const playable = options.filter((san) => legal.includes(san));
    return playable.length ? playable[Math.floor(Math.random() * playable.length)] : null;
  }

  selectMove(game) {
    const bookMove = this._bookMove(game);
    if (bookMove && this._inBook && (game.history() || []).length < (this._config.bookDepth || 8)) {
      return { san: bookMove, metadata: { fromBook: true } };
    }

    this._inBook = false;
    this._pliesOutOfBook++;

    const ranked = BotBase.engineRank(game, { depth: 1 });
    if (!ranked.length) return null;
    // Unpredictable after the book: weighted-random pick over the whole list
    const index = Math.min(ranked.length - 1, Math.floor(Math.pow(Math.random(), 0.5) * ranked.length));
    const chosen = ranked[index];

    return { san: chosen.san, metadata: { fromBook: false, outOfBookPlies: this._pliesOutOfBook, engineScore: chosen.engineScore } };
  }

  getStats() { return { ...super.getStats(), inBook: this._inBook, pliesOutOfBook: this._pliesOutOfBook }; }
  onGameEnd() { super.onGameEnd(...arguments); this._inBook = true; this._pliesOutOfBook = 0; }
  dispose() { super.dispose(); }
}
