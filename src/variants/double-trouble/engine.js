// 
// Double Trouble engine.
// 
// Each player gets two moves per turn. Turn passes after two moves.
// Wraps standard chess; tracks remaining moves in the current turn.
// 

import ChessGame from '../../core/chess-engine/game.js';

export default class DoubleTroubleEngine {
  constructor(fen) {
    this._game = new ChessGame(fen);
    this._movesLeft = 2;
    this._turn = this._game.turn(); // side whose turn it is (may move 1-2 times)
  }

  game() { return this._game; }
  fen() { return this._game.fen(); }
  pgn() { return this._game.pgn(); }
  turn() { return this._turn; }
  inCheck() { return this._game.inCheck(); }
  isGameOver() { return this._game.isGameOver(); }
  isCheckmate() { return this._game.isCheckmate(); }
  isStalemate() { return this._game.isStalemate(); }
  board() { return this._game.board(); }
  history(options) { return this._game.history(options); }
  uciToSan(uci) { return this._game.uciToSan(uci); }
  getPiece(square) { return this._game.getPiece(square); }
  moveCount() { return this._game.moveCount(); }

  moves() {
    // Legal moves for the side to move (chess.js uses its internal turn;
    // we keep internal turn synced to _turn).
    this._syncInternalTurn();
    return (this._game.moves({ verbose: true }) || []).map((m) => ({ ...m, doubleTrouble: true, movesLeft: this._movesLeft }));
  }

  legalTargetSquares(square) {
    const piece = this._game.getPiece(square);
    if (!piece || piece.color !== this._turn) return [];
    return this.moves().filter((m) => m.from === square).map((m) => m.to);
  }

  move(san) {
    this._syncInternalTurn();
    if (!this._game.moves().includes(san)) return null;

    const result = this._game.move(san);
    if (!result) return null;

    this._movesLeft--;
    if (this._movesLeft > 0 && !this._game.isGameOver()) {
      // Same player moves again: turn stays, internal turn must switch back
      // so they can move again as the same side.
      this._turn = result.color; // same side
      this._syncInternalTurn();
    } else {
      // Turn passes
      this._turn = result.color === 'w' ? 'b' : 'w';
      this._movesLeft = 2;
      this._syncInternalTurn();
    }
    return { ...result, doubleTrouble: true, movesLeft: this._movesLeft, turn: this._turn };
  }

  undo() {
    const m = this._game.undo();
    if (!m) return null;
    // Approximate: restore turn to the mover and one more move left
    this._turn = m.color;
    this._movesLeft = Math.min(2, this._movesLeft + 1);
    this._syncInternalTurn();
    return m;
  }

  serialize() {
    return { fen: this._game.fen(), turn: this._turn, movesLeft: this._movesLeft };
  }

  restore(state) {
    if (!state) return false;
    if (state.fen) this._game.load(state.fen);
    this._turn = state.turn || this._game.turn() || 'w';
    this._movesLeft = state.movesLeft ?? 2;
    this._syncInternalTurn();
    return true;
  }

  reset() {
    this._game.reset();
    this._turn = 'w';
    this._movesLeft = 2;
  }

  load(fen) {
    const ok = this._game.load(fen);
    if (ok) {
      this._turn = 'w';
      this._movesLeft = 2;
    }
    return ok;
  }

  variantState() {
    return {
      variant: 'double-trouble',
      turn: this._turn,
      movesLeft: this._movesLeft,
      message: `${this._turn === 'w' ? 'White' : 'Black'} to move (${this._movesLeft} move${this._movesLeft !== 1 ? 's' : ''} left)`,
    };
  }

  _syncInternalTurn() {
    const chess = this._game._chess;
    if (chess.turn() !== this._turn) chess._turn = this._turn;
  }
}

