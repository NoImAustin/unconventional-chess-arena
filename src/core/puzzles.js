// Daily Puzzle positions (curated, machine-verified legal solutions).
// The solution SAN is never sent to the client before a correct guess;
// /api/daily-puzzle/check compares from/to squares server-side.
export const PUZZLES = [
  {
    id: 'back-rank-rook',
    title: 'Back-rank rook',
    fen: '6k1/5ppp/8/8/8/8/8/R6K w - - 0 1',
    solution: 'Ra8#',
    hint: 'The black king is boxed in by its own pawns. One rook move ends it.',
    goal: 'Mate in 1',
  },
  {
    id: 'scholars-mate',
    title: "Scholar's mate trap",
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1',
    solution: 'Qxf7#',
    hint: 'f7 is defended by the bishop on c4. Strike there.',
    goal: 'Mate in 1',
  },
  {
    id: 'fools-mate',
    title: "Fool's mate, played by Black",
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2',
    solution: 'Qh4#',
    hint: 'White just pushed g4. The h4-e1 diagonal is wide open.',
    goal: 'Mate in 1 (Black to move)',
  },
  {
    id: 'queen-back-rank',
    title: 'Queen on the back rank',
    fen: '6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1',
    solution: 'Qd8#',
    hint: 'Same weak back rank, different piece. Deliver it with the queen.',
    goal: 'Mate in 1',
  },
  {
    id: 'promotion-push',
    title: 'The pawn promotes',
    fen: '8/P7/8/8/8/8/k6K/8 w - - 0 1',
    solution: 'a8=Q+',
    hint: 'One step from the last rank. Promote to the strongest piece.',
    goal: 'Promote and win',
  },
  {
    id: 'black-back-rank',
    title: 'Back rank, Black to move',
    fen: 'r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1',
    solution: 'Ra1#',
    hint: 'White\u2019s king is trapped behind its own pawns on the first rank.',
    goal: 'Mate in 1 (Black to move)',
  },
];

export function puzzleForDate(date = new Date()) {
  const start = new Date(Date.UTC(date.getUTCFullYear(), 0, 0));
  const dayOfYear = Math.floor((date - start) / 86400000);
  const index = ((dayOfYear % PUZZLES.length) + PUZZLES.length) % PUZZLES.length;
  return { ...PUZZLES[index], index, dateKey: puzzleDateKey(date) };
}

export function puzzleDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function getPuzzleByDateKey(dateKey) {
  const d = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  return puzzleForDate(d);
}
