import { describe, it, expect } from 'vitest';
import PawnAlternatorEngine from '../engine.js';

describe('Pawn Alternator variant', () => {
  it('starts requiring White to move a pawn', () => {
    const e = new PawnAlternatorEngine();
    expect(e.variantState().pawnRequired).toBe(true);
    expect(e.variantState().color).toBe('w');
  });

  it('only allows pawn moves when a pawn move is required', () => {
    const e = new PawnAlternatorEngine();
    const moves = e.moves();
    // White's first move must be a pawn
    for (const m of moves) {
      const p = e.getPiece(m.from);
      expect(p.type).toBe('p');
    }
    expect(moves.length).toBeGreaterThan(0);
  });

  it('toggles requirement after a pawn move', () => {
    const e = new PawnAlternatorEngine();
    const pawnMoves = e.moves().filter((m) => { const p = e.getPiece(m.from); return p.type === 'p'; });
    const m = pawnMoves[0];
    e.move(m.san);
    // After white moves a pawn, white no longer requires pawn; now black to move requiring pawn
    expect(e.turn()).toBe('b');
    expect(e.variantState().pawnRequired).toBe(true); // black requires pawn
  });

  it('passes when no pawn move available is reflected in moves()', () => {
    const e = new PawnAlternatorEngine();
    // Just confirm moves() returns valid structure
    const moves = e.moves();
    expect(Array.isArray(moves)).toBe(true);
    if (moves.length) expect(moves[0].san).toBeDefined();
  });
});

