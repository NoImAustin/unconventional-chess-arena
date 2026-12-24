// 
// Reverse Chess engine.
// 
// Objective: get your OWN king captured. Kings are capturable like any other
// piece. When a king is captured, the player whose king was taken WINS.
// Checkmate does not end the game.
// 
// This is a "reverse chess lite": standard geometry, kings capturable,
// king-capture moves added, checkmate disabled as a terminal condition.
// 

import ChessGame from '../../core/chess-engine/game.js';

const KING = 'k';

// Piece geometry offsets
const OFFSETS = {
  n: [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]],
  b: [[-1,-1],[-1,1],[1,-1],[1,1]],
  r: [[-1,0],[1,0],[0,-1],[0,1]],
  q: [[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]],
};

function dirSign(color) { return color === 'w' ? -1 : 1; }

function pawnMoves(from, color, board) {
  const { file, rank } = ChessGame.squareToCoord(from);
  const s = dirSign(color);
  const out = [];
  const one = ChessGame.coordToSquare(file, rank + s);
  if (one && !board[rank + s][file]) out.push(one);
  const start = (color === 'w' && rank === 1) || (color === 'b' && rank === 6);
  if (start && !board[rank + s][file] && !board[rank + 2 * s][file]) {
    const two = ChessGame.coordToSquare(file, rank + 2 * s);
    if (two) out.push(two);
  }
  // captures
  for (const df of [-1, 1]) {
    const sq = ChessGame.coordToSquare(file + df, rank + s);
    if (sq && board[rank + s][file + df] && board[rank + s][file + df].color !== color) out.push(sq);
  }
  return out;
}

function slidingMoves(from, color, board, dirs) {
  const { file, rank } = ChessGame.squareToCoord(from);
  const out = [];
  for (const [df, dr] of dirs) {
    for (let d = 1; d <= 7; d++) {
      const f = file + df * d, r = rank + dr * d;
      const sq = ChessGame.coordToSquare(f, r);
      if (!sq) break;
      const target = board[r][f];
      if (!target) { out.push(sq); continue; }
      if (target.color !== color) out.push(sq);
      break;
    }
  }
  return out;
}

export default class ReverseChessEngine {
  constructor(fen) {
    this._game = new ChessGame(fen);
    this._kingCaptured = null; // color whose king was captured
  }

  game() { return this._game; }
  fen() { return this._game.fen(); }
  pgn() { return this._game.pgn(); }
  turn() { return this._game.turn(); }
  inCheck() { return this._game.inCheck(); }
  board() { return this._game.board(); }
  history(options) { return this._game.history(options); }
  uciToSan(uci) { return this._game.uciToSan(uci); }
  moveCount() { return this._game.moveCount(); }

  isGameOver() {
    if (this._kingCaptured) return true;
    return this._game.isGameOver();
  }

  gameOverReason() {
    if (this._kingCaptured) return 'reverse-king-captured';
    return this._game.gameOverReason();
  }

  winner() {
    // In reverse chess, the player whose king was captured wins.
    return this._kingCaptured;
  }

  isCheckmate() { return false; } // disabled
  isStalemate() { return this._game.isStalemate(); }
  getPiece(square) { return this._game.getPiece(square); }

  _kingSquare(color) {
    const board = this._game.board();
    for (let r = 0; r < 8; r++)
      for (let f = 0; f < 8; f++) {
        const sq = board[r][f];
        if (sq && sq.color === color && sq.type === KING) return ChessGame.coordToSquare(f, r);
      }
    return null;
  }

  // 
// All legal moves: chess.js moves + king captures. Check-legality is
// relaxed so players can pursue getting their king captured.
// 
  moves() {
    const color = this._game.turn();
    const base = this._game.moves({ verbose: true }) || [];
    const enemyKing = this._kingSquare(color === 'w' ? 'b' : 'w');
    const kingCaptures = [];

    if (enemyKing) {
      const board = this._game.board();
      const ek = ChessGame.squareToCoord(enemyKing);
      // For each of my pieces, check if it can move to enemyKing square
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const sq = board[r][f];
          if (!sq || sq.color !== color) continue;
          const from = ChessGame.coordToSquare(f, r);
          const canReach = this._canReach(from, enemyKing, color, board);
          if (canReach) {
            const uci = from + enemyKing;
            kingCaptures.push({
              san: this._game.uciToSan(uci) || uci,
              uci, from, to: enemyKing, captured: 'k',
              kingCapture: true,
            });
          }
        }
      }
    }

    return [...base, ...kingCaptures].map((m) => ({ ...m, kingCapture: !!m.kingCapture }));
  }

  _canReach(from, to, color, board) {
    const p = board[ChessGame.squareToCoord(from).rank][ChessGame.squareToCoord(from).file];
    if (!p || p.color !== color) return false;
    const f0 = ChessGame.squareToCoord(from).file;
    const r0 = ChessGame.squareToCoord(from).rank;
    const f1 = ChessGame.squareToCoord(to).file;
    const r1 = ChessGame.squareToCoord(to).rank;
    const df = Math.abs(f1 - f0);
    const dr = Math.abs(r1 - r0);
    const target = board[r1][f1];
    if (target && target.color === color) return false;

    const type = p.type;
    if (type === 'p') {
      const s = dirSign(color);
      return (df === 1 && dr === 1 && target && target.color !== color) ||
             (df === 0 && dr === 1 && !target) ||
             (df === 0 && dr === 2 && !target && !board[r0 + s][f0] && ((color === 'w' && r0 === 1) || (color === 'b' && r0 === 6)));
    }
    if (type === 'n') return df === 2 && dr === 1 || df === 1 && dr === 2;
    if (type === 'k') return df <= 1 && dr <= 1;
    if (type === 'b') return df === dr && df > 0 && this._pathClear(from, to, board);
    if (type === 'r') return (df === 0 || dr === 0) && (df + dr > 0) && this._pathClear(from, to, board);
    if (type === 'q') return ((df === dr && df > 0) || (df === 0 || dr === 0)) && this._pathClear(from, to, board);
    return false;
  }

  // Path-blocking check for sliders
  _pathClear(from, to, board) {
    const f0 = ChessGame.squareToCoord(from).file;
    const r0 = ChessGame.squareToCoord(from).rank;
    const f1 = ChessGame.squareToCoord(to).file;
    const r1 = ChessGame.squareToCoord(to).rank;
    const df = Math.sign(f1 - f0);
    const dr = Math.sign(r1 - r0);
    let f = f0 + df, r = r0 + dr;
    while (f !== f1 || r !== r1) {
      if (board[r][f]) return false;
      f += df; r += dr;
    }
    return true;
  }

  move(san) {
    const normal = this._game.moves();
    if (normal.includes(san)) {
      const result = this._game.move(san);
      if (result && result.captured === 'k') {
        this._kingCaptured = result.color === 'w' ? 'b' : 'w';
        result.gameOver = true;
        result.winner = this._kingCaptured;
      }
      return result;
    }

    // King capture: directly remove the enemy king from the board
    const candidates = this.moves();
    const found = candidates.find((m) => m.san === san && m.kingCapture);
    if (found) {
      const board = this._game.board();
      const to = ChessGame.squareToCoord(found.to);
      board[to.rank][to.file] = null; // remove captured king
      this._kingCaptured = this._game.turn(); // side to move loses their king
      // Switch turn manually
      const chess = this._game._chess;
      chess._turn = chess._turn === 'w' ? 'b' : 'w';
      return { san, kingCapture: true, captured: 'k', gameOver: true, winner: this._kingCaptured, from: found.from, to: found.to };
    }
    return null;
  }

  undo() {
    const m = this._game.undo();
    if (m) this._kingCaptured = null;
    return m;
  }

  serialize() {
    return { fen: this._game.fen(), kingCaptured: this._kingCaptured };
  }

  restore(state) {
    if (!state) return false;
    if (state.fen) this._game.load(state.fen);
    this._kingCaptured = state.kingCaptured ?? null;
    return true;
  }

  reset() {
    this._game.reset();
    this._kingCaptured = null;
  }

  load(fen) {
    const ok = this._game.load(fen);
    if (ok) this._kingCaptured = null;
    return ok;
  }

  isKingCaptured() { return !!this._kingCaptured; }
  legalTargetSquares(square) {
    const piece = this._game.getPiece(square);
    if (!piece || piece.color !== this._game.turn()) return [];
    return this.moves().filter((m) => m.from === square).map((m) => m.to);
  }

  variantState() {
    return { variant: 'reverse-chess', kingCaptured: this._kingCaptured, winner: this._kingCaptured };
  }
}

