// Opening repertoires for house bots.
// Each line is a full SAN sequence from move 1 (White, Black, White, ...).
// At each turn the bot filters to lines consistent with the actual game
// history and picks randomly among the distinct next moves (weighted by
// how many lines continue them) — so branches differ game to game, and
// leaving the book (opponent deviation) hands back to the engine.

export const OPENING_REPERTOIRES = {
  austin: {
    white: [
      { name: "Queen's Gambit Declined", moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3', 'O-O', 'Nf3', 'h6'] },
      { name: "Queen's Gambit Accepted", moves: ['d4', 'd5', 'c4', 'dxc4', 'Nf3', 'Nf6', 'e3', 'e6', 'Bxc4', 'c5'] },
      { name: 'Nimzo setup vs Nf6', moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3', 'O-O', 'Bd3', 'd5'] },
      { name: 'vs e6 (French transposition)', moves: ['d4', 'e6', 'c4', 'd5', 'Nc3', 'Nf6', 'Bg5', 'Be7'] },
    ],
    black: [
      { name: 'Caro-Kann Classical', moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5', 'Ng3', 'Bg6', 'h4', 'h6'] },
      { name: 'Caro-Kann Modern', moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5', 'Ng3', 'e6'] },
      { name: 'Caro Advance', moves: ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3', 'e6', 'Be2', 'Nd7', 'O-O', 'Ne7'] },
      { name: 'Nimzo-Indian', moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3', 'O-O', 'Bd3', 'd5'] },
    ],
  },
  luke: {
    white: [
      { name: "Queen's Gambit Declined", moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3', 'O-O', 'Nf3', 'h6', 'Bh4', 'b6'] },
      { name: 'Semi-Slav', moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'e6', 'e3', 'Nbd7'] },
      { name: 'Caro-Kann (as White)', moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5', 'Ng3', 'Bg6'] },
    ],
    black: [
      { name: 'Caro-Kann Classical', moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5', 'Ng3', 'Bg6', 'h4', 'h6'] },
      { name: 'Caro-Kann Modern', moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5', 'Ng3', 'e6'] },
      { name: 'Caro Advance', moves: ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3', 'e6', 'Be2', 'Nd7', 'O-O', 'Ne7'] },
      { name: "Queen's Gambit Declined", moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3', 'O-O', 'Nf3', 'h6'] },
      { name: 'Semi-Slav', moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'e6', 'e3', 'Nbd7'] },
    ],
  },
  antoine: {
    white: [
      { name: 'Italian Giuoco', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4', 'exd4', 'cxd4', 'Bb4+'] },
      { name: 'Italian centre strike', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd4', 'exd4', 'O-O', 'd6'] },
      { name: 'Two Knights branch', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd4', 'exd4', 'e5', 'd5'] },
    ],
    black: [
      { name: 'Sicilian Najdorf', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Bg5', 'e6', 'f4', 'Be7'] },
      { name: 'Sicilian Dragon', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be3', 'Bg7', 'f3', 'O-O'] },
      { name: 'Sicilian Kan', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Bd3', 'e6'] },
    ],
  },
  justice: {
    white: [
      { name: 'Italian Giuoco Pianissimo', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd4', 'exd4', 'cxd4', 'Bb4+'] },
      { name: 'Fried Liver trap line', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'Ng5', 'd5', 'exd5', 'Na5', 'Bb5+', 'c6', 'dxc6', 'bxc6'] },
    ],
    black: [
      { name: "King's Indian Classical", moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2', 'e5'] },
      { name: "King's Indian vs e4 setup", moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Bg5', 'e5'] },
      { name: "Modern/KID vs e4", moves: ['e4', 'g6', 'd4', 'Bg7', 'Nc3', 'd6', 'f4', 'Nf6', 'Nf3', 'O-O'] },
    ],
  },
  vera: {
    white: [
      { name: 'London System', moves: ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'e6', 'Nf3', 'c5', 'c3', 'Nc6', 'Nbd2', 'Bd6'] },
      { name: 'London vs Nf6', moves: ['d4', 'Nf6', 'Bf4', 'd5', 'e3', 'c5', 'c3', 'Nc6', 'Nf3', 'e6'] },
    ],
    black: [
      { name: 'Caro-Kann Classical', moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5', 'Ng3', 'Bg6'] },
      { name: 'Nimzo-Indian setup', moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3', 'O-O', 'Bd3', 'd5'] },
    ],
  },
  rex: {
    white: [
      { name: 'Evans Gambit', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'b4', 'Bxb4', 'c3', 'Ba5', 'd4', 'exd4', 'O-O', 'd6'] },
      { name: 'Italian Giuoco', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3', 'a6', 'O-O', 'Ba7'] },
    ],
    black: [
      { name: 'Sicilian Najdorf', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6', 'Be2', 'e6', 'O-O', 'Be7'] },
      { name: 'Sicilian Dragon', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be3', 'Bg7', 'f3', 'O-O'] },
    ],
  },
};

// Pick a book move for `game` (ChessGame-like: history() + moves()).
// Returns { san, lineName } or null when out of book / no repertoire.
export function bookMove(game, repertoireKey, color) {
  const rep = OPENING_REPERTOIRES[repertoireKey];
  if (!rep) return null;
  const lines = color === 'w' ? rep.white : rep.black;
  if (!lines || !lines.length) return null;

  let hist = [];
  try { hist = game.history() || []; } catch { return null; }
  const legal = new Set(game.moves());

  const consistent = lines.filter((L) => hist.every((san, i) => L.moves[i] === san));
  if (!consistent.length) return null;

  // Distinct next moves with weights = number of lines continuing each
  const weights = new Map();
  const lineBySan = new Map();
  for (const L of consistent) {
    if (L.moves.length <= hist.length) continue;
    const next = L.moves[hist.length];
    if (!legal.has(next)) continue;
    weights.set(next, (weights.get(next) || 0) + 1);
    if (!lineBySan.has(next)) lineBySan.set(next, L.name);
  }
  if (!weights.size) return null;

  const entries = [...weights.entries()];
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let roll = Math.random() * total;
  let pick = entries[0][0];
  for (const [san, w] of entries) {
    roll -= w;
    if (roll <= 0) { pick = san; break; }
  }
  return { san: pick, lineName: lineBySan.get(pick) || null };
}

export default { OPENING_REPERTOIRES, bookMove };
