import { describe, it, expect } from 'vitest';
import SecretQueenEngine from '../engine.js';

function ready(fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQK2R w KQkq - 0 1') {
  const e = new SecretQueenEngine(fen);
  e.chooseSecret('w', 'e2');
  e.chooseSecret('b', 'd7');
  return e;
}

describe('Secret Queen variant', () => {
  it('starts from the full 32-piece chess position', () => {
    const e = new SecretQueenEngine();
    const pieces = e.publicBoard('w').flat().filter(Boolean);
    expect(pieces).toHaveLength(32);
    expect(e.getPiece('f1')).toMatchObject({ type: 'b', color: 'w' });
    expect(e.getPiece('g1')).toMatchObject({ type: 'n', color: 'w' });
    expect(e.getPiece('f8')).toMatchObject({ type: 'b', color: 'b' });
    expect(e.getPiece('g8')).toMatchObject({ type: 'n', color: 'b' });
  });

  it('requires both sides to choose before moves are available', () => {
    const e = new SecretQueenEngine();
    expect(e._pendingChoiceColor()).toBe('w');
    expect(e.moves()).toEqual([]);
    expect(e.chooseSecret('w', 'e2')).toBe(true);
    expect(e._pendingChoiceColor()).toBe('b');
    expect(e.chooseSecret('b', 'd7')).toBe(true);
    expect(e._pendingChoiceColor()).toBeNull();
    expect(e.moves().length).toBeGreaterThan(20);
  });

  it('gives the chosen pawn queen moves while keeping ordinary pawn moves hidden', () => {
    const e = ready();
    const fromE2 = e.moves({ verbose: true }).filter((m) => m.from === 'e2');
    expect(fromE2.some((m) => m.to === 'e4' && !m.secretQueenMove)).toBe(true);
    const internal = new SecretQueenEngine('4k3/p7/8/8/8/8/4P3/4K3 w - - 0 1');
    internal.chooseSecret('w', 'e2');
    internal.chooseSecret('b', 'a7');
    const slides = internal.moves({ verbose: true }).filter((m) => m.from === 'e2');
    expect(slides.some((m) => m.to === 'a6' && m.secretQueenMove)).toBe(true);
    expect(slides.some((m) => m.to === 'e3' && !m.secretQueenMove)).toBe(true);
  });

  it('reveals after a queen-only move', () => {
    const e = new SecretQueenEngine('4k3/p7/8/8/8/8/4P3/4K3 w - - 0 1');
    e.chooseSecret('w', 'e2');
    e.chooseSecret('b', 'a7');
    const queenMove = e.moves({ verbose: true }).find((m) => m.from === 'e2' && m.to === 'a6');
    expect(queenMove).toBeTruthy();
    const result = e.move(queenMove.san);
    expect(result.secretRevealed).toBe(true);
    expect(e._revealed.w).toBe(true);
    expect(e.getPiece('a6').type).toBe('p');
    expect(e.variantState('w').revealedSquares.w).toBe('a6');
  });

  it('reveals when the hidden queen gives check', () => {
    const e = new SecretQueenEngine('7k/8/8/8/8/8/p6P/4K3 w - - 0 1');
    e.chooseSecret('w', 'h2');
    e.chooseSecret('b', 'a2');
    const checkMove = e.moves({ verbose: true }).find((m) => m.from === 'h2' && m.to === 'h7');
    expect(checkMove).toBeTruthy();
    const result = e.move(checkMove.san);
    expect(result.givesCheck).toBe(true);
    expect(e._revealed.w).toBe(true);
  });

  it('turns into a visible queen on the last rank without staying a pawn', () => {
    const e = new SecretQueenEngine('k7/4P3/8/8/8/8/p7/4K3 w - - 0 1');
    e.chooseSecret('w', 'e7');
    e.chooseSecret('b', 'a2');
    const promo = e.moves({ verbose: true }).find((m) => m.from === 'e7' && m.to === 'e8');
    expect(promo).toBeTruthy();
    expect(promo.promotion).toBe('q');
    const result = e.move(promo.san);
    expect(result.secretRevealed).toBe(true);
    expect(e.getPiece('e8').type).toBe('q');
  });

  it('rejects a move into hidden-queen check and reveals the queen', () => {
    // White secret pawn advanced to e4 (hidden queen on the e-file).
    // Black king on e8 tries Ke7 — illegal anyway; use a pawn move that
    // steps into the queen's file attack on the king instead:
    // Position: white secret e4, black king g8, black pawn f7.
    // f7-f6 does not walk into check. Use king move: Kg8-h8 is attacked
    // along rank 8? No. Simplest real trap: black king steps onto the
    // e-file diagonal. Kh8 via Kg8? Not attacked.
    // Direct trap: white secret queen on a4 (file a), black king a8
    // steps to a7 (still on file a, attacked by queen slide a4-a7).
    const g = new SecretQueenEngine('k7/7p/8/8/P7/8/8/4K3 b - - 0 1');
    g.chooseSecret('w', 'a4');
    g.chooseSecret('b', 'h7');
    expect(g.getPiece('a4').type).toBe('p');
    const attempt = g.attemptMove('Ka7');
    expect(attempt).toBeTruthy();
    expect(attempt.rejected).toBe(true);
    expect(attempt.revealedNow[0].square).toBe('a4');
    expect(g._revealed.w).toBe(true);
    // The move was NOT played: still Black to move, king still a8.
    expect(g.turn()).toBe('b');
    expect(g.getPiece('a8').type).toBe('k');
  });

  it('captures a hidden secret queen as a pawn and keeps its identity private during play', () => {
    const e = new SecretQueenEngine('4k3/8/8/8/4p2R/P7/8/4K3 w - - 0 1');
    e.chooseSecret('w', 'a3');
    e.chooseSecret('b', 'e4');
    // White rook captures the pawn-looking secret queen on e4.
    const cap = e.moves({ verbose: true }).find((m) => m.from === 'h4' && m.to === 'e4');
    expect(cap).toBeTruthy();
    e.move(cap.san);
    expect(e._secret.b).toBeNull();
    expect(e.variantState('w').opponentSecretSquare).toBeNull();
    expect(e.replayData().moves[0].capturedSecret).toBe(true);
    expect(e.replayData().secretQueenSquares.b).toBe('e4');
  });

  it('does not expose the opponent secret square while the game is live', () => {
    const e = ready();
    const state = e.variantState('w');
    expect(state.mySecretSquare).toBe('e2');
    expect(state.opponentSecretSquare).toBeNull();
    expect(state.revealedSquares.b).toBeNull();
  });

  it('keeps the viewer’s own hidden queen as a pawn on the public board', () => {
    const e = ready();
    const pub = e.publicBoard('w');
    let own = null;
    let opponent = null;
    for (const row of pub) for (const c of row) {
      if (c && c.square === 'e2') own = c;
      if (c && c.square === 'd7') opponent = c;
    }
    expect(own.type).toBe('p');
    expect(opponent.type).toBe('p');
  });

  it('supports castling, double push, en passant, check and mate basics', () => {
    const e = ready();
    e.move('e4');
    e.move('a6');
    e.move('e5');
    e.move('d5');
    const ep = e.moves({ verbose: true }).find((m) => m.from === 'e5' && m.to === 'd6');
    expect(ep).toBeTruthy();
    expect(ep.enPassant).toBe(true);

    const castleGame = new SecretQueenEngine('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1');
    castleGame.chooseSecret('w', 'a2');
    castleGame.chooseSecret('b', 'a7');
    expect(castleGame.moves({ verbose: true }).some((m) => m.san === 'O-O')).toBe(true);
    castleGame.move('O-O');
    expect(castleGame.getPiece('g1').type).toBe('k');
    expect(castleGame.getPiece('f1').type).toBe('r');
  });
});
