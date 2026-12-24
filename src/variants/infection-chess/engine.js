// 
// Infection Chess engine.
// 
// Capturing a piece converts it to the capturing player's side. The converted
// piece appears at the square the capturer moved from (it defects).
// Kings cannot be infected. Standard checkmate rules apply.
// 

import ChessGame from '../../core/chess-engine/game.js';

export default class InfectionChessEngine {
  constructor(fen) {
    this._game = new ChessGame(fen);
  }

  game() { return this._game; }
  fen() { return this._game.fen(); }
  pgn() { return this._game.pgn(); }
  turn() { return this._game.turn(); }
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
    return (this._game.moves({ verbose: true }) || []).map((m) => ({ ...m, infection: true }));
  }

  legalTargetSquares(square) {
    const piece = this._game.getPiece(square);
    if (!piece || piece.color !== this._game.turn()) return [];
    return this.moves().filter((m) => m.from === square).map((m) => m.to);
  }

  move(san) {
    if (!this._game.moves().includes(san)) return null;

    // Determine origin square from SAN: find the piece that can move to produce this san
    const candidates = this._game.moves({ verbose: true }).filter((m) => m.san === san);
    if (!candidates.length) return null;
    const from = candidates[0].from;
    const capturerColor = this._game.turn();
    const capturedType = candidates[0].captured;

    const result = this._game.move(san);
    if (!result) return null;

    // Infection: if a non-king piece was captured, convert it to capturer's side
    // at the origin square (where the capturer came from).
    if (capturedType && capturedType !== 'k') {
      const board = this._game.board();
      const f = ChessGame.squareToCoord(from).file;
      const r = ChessGame.squareToCoord(from).rank;
      if (!board[r][f]) {
        board[r][f] = { type: capturedType, color: capturerColor };
      }
    }

    return { ...result, infection: capturedType ? { capturedType, convertedTo: capturerColor, at: from } : null };
  }

  undo() {
    return this._game.undo();
  }

  serialize() {
    return { fen: this._game.fen() };
  }

  restore(state) {
    if (!state || !state.fen) return false;
    return this._game.load(state.fen);
  }

  reset() { this._game.reset(); }

  load(fen) { return this._game.load(fen); }

  variantState() {
    return { variant: 'infection-chess', turn: this._game.turn() };
  }
}

