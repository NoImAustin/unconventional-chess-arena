import { describe, it, expect } from 'vitest';
import CircularChessEngine from '../engine.js';

describe('Circular Chess variant', () => {
  it('generates legal moves on a toroidal board', () => {
    const e = new CircularChessEngine();
    const moves = e.moves();
    expect(moves.length).toBeGreaterThan(0);
    // Every generated move should resolve to a valid square
    for (const m of moves) {
      expect(/^[a-h][1-8]$/.test(m.to)).toBe(true);
    }
  });

  it('switches turns', () => {
    const e = new CircularChessEngine();
    expect(e.turn()).toBe('w');
    e.move(e.moves()[0].san);
    expect(e.turn()).toBe('b');
  });
});

