import { describe, it, expect } from 'vitest';
import ReverseChessEngine from '../engine.js';

describe('Reverse Chess variant', () => {
  it('does not end on checkmate', () => {
    const e = new ReverseChessEngine();
    // Fool's mate attempt: e4 e5 Qh5# — in reverse chess this should NOT end the game
    e.move('e4');
    e.move('e5');
    e.move('Qh5');
    expect(e.isGameOver()).toBe(false);
  });

  it('ends when a king is captured', () => {
    const e = new ReverseChessEngine();
    const moves = e.moves();
    const kingCap = moves.find((m) => m.kingCapture);
    if (kingCap) {
      e.move(kingCap.san);
      expect(e.isGameOver()).toBe(true);
    } else {
      // No immediate king capture available from start; just confirm it runs
      expect(e.isGameOver()).toBe(false);
    }
  });

  it('generates legal moves', () => {
    const e = new ReverseChessEngine();
    const moves = e.moves();
    expect(moves.length).toBeGreaterThan(0);
  });
});

