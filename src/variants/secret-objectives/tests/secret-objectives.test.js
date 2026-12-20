import { describe, it, expect } from 'vitest';
import SecretObjectivesEngine from '../engine.js';

describe('Secret Objectives variant', () => {
  it('assigns different objectives to each side and hides Black\'s', () => {
    const e = new SecretObjectivesEngine();
    expect(e._objectives.w.id).not.toBe(e._objectives.b.id);
    const vs = e.variantState();
    expect(vs.playerObjective.id).toBe(e._objectives.w.id);
    expect(vs.opponentObjectiveHidden).toBe(true);
    expect(vs.message).toContain('Your objective');
  });

  it('has a secret queen pawn with queen moves', () => {
    const e = new SecretObjectivesEngine();
    const sq = e.variantState().secretQueen;
    expect(sq).toBeTruthy();
    const fromSq = e.moves().filter((m) => m.from === sq);
    // A pawn on its start square is within queen-slide geometry: the secret
    // pawn should have >4 moves available (queen slides + pawn moves)
    expect(fromSq.length).toBeGreaterThan(4);
    expect(fromSq.some((m) => m.secretQueenMove)).toBe(true);
  });

  it('secret queen can move like a queen (multi-square slide)', () => {
    const e = new SecretObjectivesEngine();
    const sq = e.variantState().secretQueen;
    const slides = e.moves().filter((m) => m.from === sq && Math.abs(m.to.charCodeAt(0) - sq.charCodeAt(0)) > 1);
    expect(slides.length).toBeGreaterThan(0);
    const mv = slides[0];
    const res = e.move(mv.san);
    expect(res).not.toBeNull();
    expect(e.turn()).toBe('b');
  });

  it('wins when the promote objective is completed', () => {
    const e = new SecretObjectivesEngine('8/P7/8/8/8/8/k6K/8 w - - 0 1');
    e._objectives.w = { id: 'promote-pawn', label: 'Promote a pawn' };
    e._objectives.b = { id: 'capture-queen', label: 'Capture the enemy queen' };
    const promo = e.moves().find((m) => m.promotion);
    expect(promo).toBeTruthy();
    e.move(promo.san);
    expect(e.isGameOver()).toBe(true);
    expect(e.winner()).toBe('w');
  });

  it('wins when capture-all-pawns objective is completed', () => {
    const e = new SecretObjectivesEngine('4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1');
    e._objectives.w = { id: 'capture-all-pawns', label: 'Capture every enemy pawn' };
    e._objectives.b = { id: 'three-checks', label: 'Give check 3 times' };
    const cap = e.moves().find((m) => m.san === 'Qxd5' || (m.captured === 'p' && m.piece === 'q'));
    expect(cap).toBeTruthy();
    e.move(cap.san);
    expect(e.winner()).toBe('w');
  });

  it('generates legal moves and switches turns', () => {
    const e = new SecretObjectivesEngine();
    expect(e.turn()).toBe('w');
    const moves = e.moves();
    expect(moves.length).toBeGreaterThan(10);
    e.move(moves[0].san);
    expect(e.turn()).toBe('b');
  });

  it('never allows capturing your own pieces', () => {
    // White rook a1 blocked by own pawn a2: rook may not capture a2 or go beyond
    const e = new SecretObjectivesEngine('4k3/8/8/8/8/8/P7/R3K3 w - - 0 1');
    const rookMoves = e.moves().filter((m) => m.from === 'a1');
    expect(rookMoves.some((m) => m.to === 'a2')).toBe(false);
    expect(rookMoves.some((m) => parseInt(m.to[1], 10) > 2)).toBe(false);
    // No legal move anywhere captures an own piece
    const ownCaptures = e.moves().filter((m) => {
      const victim = e.getPiece(m.to);
      return victim && victim.color === 'w';
    });
    expect(ownCaptures.length).toBe(0);
  });

  it('never allows capturing the enemy king', () => {
    // White queen d1 can reach d5 (black queen) but the black king e8 is never a capture target
    const e = new SecretObjectivesEngine('4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1');
    const kingCaptures = e.moves().filter((m) => m.captured === 'k');
    expect(kingCaptures.length).toBe(0);
    expect(e.legalTargetSquares('d1')).not.toContain('e8');
  });
});
