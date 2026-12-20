// Human-like core engine for all bots.
// Depth-limited negamax with alpha-beta pruning, material + piece-square
// evaluation. Depth 1 = impulsive, depth 2 = sees one reply (won't hang
// pieces), depth 3 = solid club-level tactics. Bots layer their quirks
// (greed, pacifism, chaos...) on top of these ranked moves.

import { Chess } from 'chess.js';

const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
const MATE = 100000;

// Piece-square tables from White's perspective, rows rank8 -> rank1.
const PST = {
  p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,-10,-10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  k: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20],
};

function evaluate(chess) {
  let s = 0;
  const board = chess.board(); // [rank8..rank1][a..h]
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = board[r][f];
      if (!sq) continue;
      const v = VALUES[sq.type] || 0;
      if (sq.color === 'w') s += v + PST[sq.type][r * 8 + f];
      else s -= v + PST[sq.type][(7 - r) * 8 + f];
    }
  }
  return s;
}

function captureOrder(moves) {
  const score = (m) => (m.captured ? (VALUES[m.captured] || 0) * 10 - (VALUES[m.piece] || 0) : 0) + (m.promotion ? 900 : 0);
  return moves.sort((a, b) => score(b) - score(a));
}

// White-perspective minimax value of the position.
function search(chess, depth, alpha, beta, ply) {
  if (chess.isCheckmate()) return chess.turn() === 'w' ? -MATE + ply : MATE - ply;
  if (chess.isGameOver()) return 0;
  if (depth === 0) return evaluate(chess);
  const maximizing = chess.turn() === 'w';
  const moves = captureOrder(chess.moves({ verbose: true }));
  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      chess.move(m.san);
      best = Math.max(best, search(chess, depth - 1, alpha, beta, ply + 1));
      chess.undo();
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const m of moves) {
    chess.move(m.san);
    best = Math.min(best, search(chess, depth - 1, alpha, beta, ply + 1));
    chess.undo();
    beta = Math.min(beta, best);
    if (beta <= alpha) break;
  }
  return best;
}

// Rank all legal moves in a FEN by engine score (centipawns, positive = good
// for the side to move). Returns verbose move objects augmented with .score,
// sorted best-first.
export function rankMoves(fen, { depth = 2 } = {}) {
  const chess = new Chess(fen);
  const mover = chess.turn();
  const rootMoves = chess.moves({ verbose: true });
  const results = [];
  for (const m of rootMoves) {
    chess.move(m.san);
    let whiteValue;
    if (chess.isCheckmate()) whiteValue = mover === 'w' ? MATE : -MATE;
    else if (chess.isGameOver()) whiteValue = 0;
    else if (depth <= 1) whiteValue = evaluate(chess);
    else whiteValue = search(chess, depth - 1, -Infinity, Infinity, 1);
    chess.undo();
    results.push({ ...m, score: mover === 'w' ? whiteValue : -whiteValue });
  }
  results.sort((a, b) => b.score - a.score);
  return results;
}

// After playing `san` in `fen`, what material (cp) is hanging to a free
// opponent capture on the destination square? Returns {hangs, value}.
export function hangingAfter(fen, san) {
  const chess = new Chess(fen);
  const before = chess.moves({ verbose: true }).find((m) => m.san === san);
  if (!before) return { hangs: false, value: 0, piece: null, to: null };
  const movedPiece = before.piece;
  const dest = before.to;
  chess.move(san);
  let value = 0;
  for (const reply of chess.moves({ verbose: true })) {
    if (reply.to === dest && reply.captured === movedPiece) {
      value = Math.max(value, VALUES[movedPiece] || 0);
    }
  }
  return { hangs: value > 0, value, piece: movedPiece, to: dest };
}

export { VALUES as PIECE_VALUES };
export default { rankMoves, hangingAfter, PIECE_VALUES: VALUES };
