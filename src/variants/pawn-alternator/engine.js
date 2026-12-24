// 
// Pawn Alternator engine.
// 
// Wraps standard chess and adds the alternation rule:
// - Each player must move a pawn every other turn.
// - On off-turns, any legal piece may move.
// - If a pawn move is required but none exist, the player passes (wastes turn).
// - Tracked separately for both players; applies to AI too.
// 
// Turn is tracked independently so a "pass" can flip the turn without a board move.
// 

import ChessGame from '../../core/chess-engine/game.js';

const PAWN = 'p';

export default class PawnAlternatorEngine {
  constructor(fen) {
    this._game = new ChessGame(fen);
    this._sideToMove = this._game.turn(); // 'w' | 'b'
    // true = next move for this color MUST be a pawn
    // Both players start requiring a pawn
    this._pawnRequired = { w: true, b: true };
    this._passes = { w: 0, b: 0 };
    this._lastMoveWasPass = false;
  }

  game() { return this._game; }

  fen() { return this._game.fen(); }
  pgn() { return this._game.pgn(); }
  turn() { return this._sideToMove; }
  inCheck() { return this._game.inCheck(); }
  isGameOver() { return this._game.isGameOver(); }
  isCheckmate() { return this._game.isCheckmate(); }
  isStalemate() { return this._game.isStalemate(); }
  isThreefoldRepetition() { return this._game.isThreefoldRepetition(); }
  isInsufficientMaterial() { return this._game.isInsufficientMaterial(); }
  gameOverReason() { return this._game.gameOverReason(); }
  getPiece(square) { return this._game.getPiece(square); }
  board() { return this._game.board(); }
  history(options) { return this._game.history(options); }
  uciToSan(uci) { return this._game.uciToSan(uci); }
  moveCount() { return this._game.moveCount(); }

  // 
// Legal moves for the side to move, honoring the pawn-alternation rule.
// Returns array of { san, uci, from, to, forcedPawn, pass, captured, promotion }.
// If a pawn is required but none available, returns a single pass entry.
// 
  moves() {
    const color = this._sideToMove;
    const mustPawn = this._pawnRequired[color];

    // Generate moves as if it's `color`'s turn. chess.js generates for its
    // internal turn, so sync the internal turn first.
    this._syncInternalTurn(color);

    const all = this._game.moves({ verbose: true });
    const pawnMoves = all.filter((m) => {
      const p = this._game.getPiece(m.from);
      return p && p.type === PAWN;
    });

    if (mustPawn) {
      if (pawnMoves.length) {
        return pawnMoves.map((m) => ({ ...m, forcedPawn: true, pass: false }));
      }
      // No pawn move available -> must waste the turn
      this._lastMoveWasPass = true;
      return [{ san: null, uci: null, from: null, to: null, forcedPawn: true, pass: true }];
    }

    this._lastMoveWasPass = false;
    return all.map((m) => ({ ...m, forcedPawn: false, pass: false }));
  }

  legalTargetSquares(square) {
    const piece = this._game.getPiece(square);
    if (!piece || piece.color !== this._sideToMove) return [];
    const mustPawn = this._pawnRequired[this._sideToMove];
    const all = this.moves().filter((m) => m.from === square && !m.pass);
    return all.map((m) => m.to);
  }

  // 
// Apply a move (SAN string), or null to pass.
// Returns the move result or { pass: true }.
// 
  move(san) {
    const color = this._sideToMove;
    const mustPawn = this._pawnRequired[color];

    if (san === null) {
      // Pass: waste the turn, no board change
      this._passes[color]++;
      this._lastMoveWasPass = true;
      this._pawnRequired[color] = false; // after passing, next time is free
      this._switchTurn();
      return { san: null, pass: true, color };
    }

    this._syncInternalTurn(color);
    const legal = this.moves();
    const allowed = legal.find((m) => !m.pass && m.san === san);
    if (!allowed) return null;

    const moveResult = this._game.move(san);
    if (!moveResult) return null;

    // Toggle this color's requirement for next time
    this._pawnRequired[color] = !this._pawnRequired[color];
    this._lastMoveWasPass = false;
    this._switchTurn();
    return moveResult;
  }

  undo() {
    const m = this._game.undo();
    if (!m) return null;
    this._switchTurn();
    this._pawnRequired[m.color] = !this._pawnRequired[m.color];
    return m;
  }

  serialize() {
    return {
      fen: this._game.fen(),
      sideToMove: this._sideToMove,
      pawnRequired: { ...this._pawnRequired },
      passes: { ...this._passes },
      lastMoveWasPass: this._lastMoveWasPass,
    };
  }

  restore(state) {
    if (!state) return false;
    if (state.fen) this._game.load(state.fen);
    this._sideToMove = state.sideToMove || this._game.turn() || 'w';
    if (state.pawnRequired) this._pawnRequired = { ...state.pawnRequired };
    if (state.passes) this._passes = { ...state.passes };
    this._lastMoveWasPass = !!state.lastMoveWasPass;
    return true;
  }

  reset() {
    this._game.reset();
    this._sideToMove = 'w';
    this._pawnRequired = { w: true, b: false };
    this._passes = { w: 0, b: 0 };
    this._lastMoveWasPass = false;
  }

  load(fen) {
    const ok = this._game.load(fen);
    if (ok) {
      this._sideToMove = 'w';
      this._pawnRequired = { w: true, b: false };
      this._passes = { w: 0, b: 0 };
      this._lastMoveWasPass = false;
    }
    return ok;
  }

  variantState() {
    const color = this._sideToMove;
    return {
      variant: 'pawn-alternator',
      pawnRequired: this._pawnRequired[color],
      color,
      passes: this._passes,
      lastMoveWasPass: this._lastMoveWasPass,
      message: this._pawnRequired[color]
        ? `${color === 'w' ? 'White' : 'Black'} must move a pawn`
        : `${color === 'w' ? 'White' : 'Black'} may move any piece`,
    };
  }

  // ---- internals ----
  _switchTurn() {
    this._sideToMove = this._sideToMove === 'w' ? 'b' : 'w';
    this._syncInternalTurn(this._sideToMove);
  }

  // 
// Make chess.js's internal turn match `color` so move generation is correct.
// After a real move chess.js already flipped correctly; after a pass we set it directly.
// 
  _syncInternalTurn(color) {
    const chess = this._game._chess;
    if (chess.turn() !== color) {
      chess._turn = color;
    }
  }
}

