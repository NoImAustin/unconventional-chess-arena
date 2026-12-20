import { Chess } from 'chess.js';

/**
 * Standard chess engine wrapper.
 *
 * Provides a stable, variant-agnostic interface for move generation,
 * validation, and game state. All bots and the game server use this.
 *
 * Interface:
 *   new Game([fen])
 *   game.moves({ verbose })           -> string[] | Move[]
 *   game.move(san)                    -> Move | null
 *   game.moveUci(uci)                 -> Move | null
 *   game.undo()                       -> Move | null
 *   game.fen()                        -> string
 *   game.pgn()                        -> string
 *   game.isGameOver()                 -> boolean
 *   game.isCheckmate()                -> boolean
 *   game.isStalemate()                -> boolean
 *   game.isThreefoldRepetition()      -> boolean
 *   game.isInsufficientMaterial()     -> boolean
 *   game.turn()                       -> 'w' | 'b'
 *   game.inCheck()                    -> boolean
 *   game.gameOverReason()             -> { reason: string } | null
 *   game.getPiece(square)             -> { type, color } | null
 *   game.board()                      -> 2d array
 *   game.reset()
 *   game.load(fen)
 *   game.history({ verbose })         -> Move[]
 */
export class ChessGame {
  constructor(fen) {
    this._chess = new Chess(fen);
    this._moveCount = 0;
    this._capturedByWhite = [];
    this._capturedByBlack = [];
    this._blunderEvents = [];
  }

  // ---- UCI conversion (chess.js v1.x has no uci_to_san) ----
  uciToSan(uci) {
    if (!uci || uci.length < 4) return null;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length === 5 ? uci[4] : null;
    // Try each legal move to find matching UCI
    const legal = this.moves({ verbose: true });
    for (const m of legal) {
      if (m.from === from && m.to === to) {
        if (promotion && m.promotion !== promotion) continue;
        return m.san;
      }
    }
    return null;
  }

  // ---- Move generation / validation ----
  moves(options = {}) {
    return this._chess.moves(options);
  }

  legalMoves() {
    return this._chess.moves({ verbose: true });
  }

  /**
   * Attempt a SAN move. Returns the move object on success, null on illegal.
   * Tracks captured pieces for the UI.
   */
  move(san) {
    const move = this._chess.move(san);
    if (move) {
      this._moveCount++;
      if (move.captured) {
        if (move.color === 'w') this._capturedByBlack.push(move.captured);
        else this._capturedByWhite.push(move.captured);
      }
    }
    return move;
  }

  /**
   * Play a UCI move. Returns the move object (with san) on success, null if illegal.
   */
  moveUci(uci) {
    const san = this.uciToSan(uci);
    if (!san) return null;
    return this.move(san);
  }

  undo() {
    const move = this._chess.undo();
    if (move) {
      this._moveCount = Math.max(0, this._moveCount - 1);
      if (move.captured) {
        if (move.color === 'w') this._capturedByBlack.pop();
        else this._capturedByWhite.pop();
      }
    }
    return move;
  }

  // ---- State ----
  fen() { return this._chess.fen(); }
  pgn() { return this._chess.pgn(); }
  turn() { return this._chess.turn(); } // 'w' | 'b'
  inCheck() { return this._chess.inCheck(); }

  isGameOver() { return this._chess.isGameOver(); }
  isCheckmate() { return this._chess.isCheckmate(); }
  isStalemate() { return this._chess.isStalemate(); }
  isThreefoldRepetition() { return this._chess.isThreefoldRepetition(); }
  isInsufficientMaterial() { return this._chess.isInsufficientMaterial(); }

  gameOverReason() {
    if (this.isCheckmate()) return 'checkmate';
    if (this.isStalemate()) return 'stalemate';
    if (this.isThreefoldRepetition()) return 'threefold-repetition';
    if (this.isInsufficientMaterial()) return 'insufficient-material';
    return null;
  }

  getPiece(square) { return this._chess.get(square); }
  board() { return this._chess.board(); }
  history(options) { return this._chess.history(options); }

  reset() {
    this._chess.reset();
    this._moveCount = 0;
    this._capturedByWhite = [];
    this._capturedByBlack = [];
    this._blunderEvents = [];
  }

  load(fen) {
    const ok = this._chess.load(fen);
    if (ok) {
      this._moveCount = this._chess.history().length;
      this._recomputeCaptured();
    }
    return ok;
  }

  // ---- Counters / stats ----
  moveCount() { return this._moveCount; }
  capturedBy(color) { return color === 'w' ? this._capturedByWhite : this._capturedByBlack; }
  allCaptured() { return [...this._capturedByWhite, ...this._capturedByBlack]; }
  blunderEvents() { return this._blunderEvents; }
  addBlunderEvent(event) { this._blunderEvents.push(event); }

  _recomputeCaptured() {
    this._capturedByWhite = [];
    this._capturedByBlack = [];
    const history = this._chess.history({ verbose: true });
    for (const m of history) {
      if (m.captured) {
        if (m.color === 'w') this._capturedByBlack.push(m.captured);
        else this._capturedByWhite.push(m.captured);
      }
    }
  }

  static squareToCoord(square) {
    const file = square.charCodeAt(0) - 97;
    const rank = parseInt(square[1], 10) - 1;
    return { file, rank };
  }

  static coordToSquare(file, rank) {
    return String.fromCharCode(97 + file) + (rank + 1);
  }

  static isValidSquare(square) {
    return /^[a-h][1-8]$/.test(square);
  }

  clone() {
    const g = new ChessGame(this.fen());
    g._moveCount = this._moveCount;
    g._capturedByWhite = [...this._capturedByWhite];
    g._capturedByBlack = [...this._capturedByBlack];
    g._blunderEvents = [...this._blunderEvents];
    return g;
  }
}

export default ChessGame;
