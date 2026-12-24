// 
// Circular Chess engine.
// 
// Toroidal board: moving off one edge reappears on the opposite side.
// File and rank arithmetic wraps mod 8. Standard capture/checkmate rules.
// 

import ChessGame from '../../core/chess-engine/game.js';

const W = 8;
const H = 8;

function mod(n, m) { return ((n % m) + m) % m; }
function sq(f, r) { return String.fromCharCode(97 + mod(f, W)) + (mod(r, H) + 1); }

const KNIGHT_OFFSETS = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
const DIAG = [[-1,-1],[-1,1],[1,-1],[1,1]];
const ORTH = [[-1,0],[1,0],[0,-1],[0,1]];
const QUEEN_DIRS = [...DIAG, ...ORTH];

export default class CircularChessEngine {
  constructor(fen) {
    this._game = new ChessGame(fen);
    this._board = this._game.board(); // 8x8, rank-major
    this._sideToMove = this._game.turn(); // 'w' | 'b'
  }

  game() { return this._game; }
  fen() { return this._game.fen(); }
  pgn() { return this._game.pgn(); }
  turn() { return this._sideToMove; }
  inCheck() { return this._game.inCheck(); }
  isGameOver() { return this._game.isGameOver(); }
  isCheckmate() { return this._game.isCheckmate(); }
  isStalemate() { return this._game.isStalemate(); }
  board() { return this._board; }
  history(options) { return this._game.history(options); }
  uciToSan(uci) { return this._game.uciToSan(uci); }
  getPiece(square) { return this._game.getPiece(square); }
  moveCount() { return this._game.moveCount(); }

  // Board accessors with wrapping
  _get(f, r) {
    const rf = mod(f, W), rr = mod(r, H);
    return this._board[rr][rf];
  }
  _set(f, r, piece) {
    const rf = mod(f, W), rr = mod(r, H);
    this._board[rr][rf] = piece;
  }

  moves() {
    const color = this._game.turn();
    const moves = [];
    for (let r = 0; r < H; r++) {
      for (let f = 0; f < W; f++) {
        const p = this._board[r][f];
        if (!p || p.color !== color) continue;
        const from = sq(f, r);
        for (const to of this._targets(f, r, p)) {
          const captured = this._get(to.f, to.r);
          const san = this._game.uciToSan(from + sq(to.f, to.r)) || sq(to.f, to.r);
          moves.push({
            san,
            uci: from + sq(to.f, to.r),
            from, to: sq(to.f, to.r),
            captured: captured ? captured.type : null,
            promotion: null,
            circular: true,
          });
        }
      }
    }
    return moves;
  }

  _targets(f, r, p) {
    const t = [];
    const type = p.type;
    const color = p.color;
    const forward = color === 'w' ? 1 : -1;
    const startRank = color === 'w' ? 1 : 6;

    if (type === 'p') {
      // one step forward (wrap)
      const f1 = sq(f, r + forward);
      if (!this._get(f, r + forward)) t.push({ f, r: r + forward });
      // double step from start
      if (r === startRank && !this._get(f, r + forward) && !this._get(f, r + 2 * forward)) {
        t.push({ f, r: r + 2 * forward });
      }
      // captures diagonally forward (wrap files)
      for (const df of [-1, 1]) {
        const tgt = this._get(f + df, r + forward);
        if (tgt && tgt.color !== color) t.push({ f: f + df, r: r + forward });
      }
    } else if (type === 'n') {
      for (const [df, dr] of KNIGHT_OFFSETS) {
        const tgt = this._get(f + df, r + dr);
        if (!tgt || tgt.color !== color) t.push({ f: f + df, r: r + dr });
      }
    } else if (type === 'k') {
      for (const df of [-1, 0, 1]) for (const dr of [-1, 0, 1]) {
        if (df === 0 && dr === 0) continue;
        const tgt = this._get(f + df, r + dr);
        if (!tgt || tgt.color !== color) t.push({ f: f + df, r: r + dr });
      }
    } else {
      const dirs = type === 'b' ? DIAG : type === 'r' ? ORTH : QUEEN_DIRS;
      for (const [df, dr] of dirs) {
        for (let d = 1; d <= 7; d++) {
          const tgt = this._get(f + df * d, r + dr * d);
          if (!tgt) { t.push({ f: f + df * d, r: r + dr * d }); continue; }
          if (tgt.color !== color) t.push({ f: f + df * d, r: r + dr * d });
          break;
        }
      }
    }
    return t;
  }

  move(san) {
    // Find a generated move matching this SAN
    const candidates = this.moves();
    const found = candidates.find((m) => m.san === san);
    if (!found) return null;

    const { from, to, captured } = found;
    const fo = ChessGame.squareToCoord(from);
    const toCoord = ChessGame.squareToCoord(to);

    // Move the piece on our toroidal board
    const piece = this._get(fo.file, fo.rank);
    this._set(fo.file, fo.rank, null);
    this._set(toCoord.file, toCoord.rank, piece);

    // Handle promotion if pawn reached last rank (wrap-aware last rank)
    // Simplify: if pawn on rank 7 (white) or rank 0 (black), promote to queen
    if (piece && piece.type === 'p') {
      const lastRank = piece.color === 'w' ? 7 : 0;
      if (mod(toCoord.rank, H) === lastRank) piece.type = 'q';
    }

    // Push into chess.js to keep SAN/FEN consistent (best effort)
    try { this._game.move(san); } catch {}

    // Toggle turn
    this._sideToMove = this._sideToMove === 'w' ? 'b' : 'w';
    this._syncInternalTurn();

    return { san, uci: found.uci, from, to, captured, promotion: piece.promotion, circular: true };
  }

  undo() { return this._game.undo(); }

  serialize() {
    return { fen: this._game.fen(), sideToMove: this._sideToMove };
  }

  restore(state) {
    if (!state) return false;
    if (state.fen) this._game.load(state.fen);
    this._board = this._game.board();
    this._sideToMove = state.sideToMove || this._game.turn() || 'w';
    this._syncInternalTurn();
    return true;
  }

  reset() { this._game.reset(); this._board = this._game.board(); }
  load(fen) { const ok = this._game.load(fen); if (ok) this._board = this._game.board(); return ok; }

  legalTargetSquares(square) {
    const piece = this._game.getPiece(square);
    if (!piece || piece.color !== this._sideToMove) return [];
    const fo = ChessGame.squareToCoord(square);
    return this._targets(fo.file, fo.rank, piece).map(({ f, r }) => sq(f, r));
  }

  variantState() { return { variant: 'circular-chess', turn: this._sideToMove }; }

  _syncInternalTurn() {
    const chess = this._game._chess;
    if (chess.turn() !== this._sideToMove) chess._turn = this._sideToMove;
  }
}

