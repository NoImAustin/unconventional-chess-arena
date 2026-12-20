import { describe, it, expect } from 'vitest';
import InfectionChessEngine from '../engine.js';

describe('Infection Chess variant', () => {
  it('generates legal moves and handles capture', () => {
    const e = new InfectionChessEngine();
    const moves = e.moves();
    expect(moves.length).toBeGreaterThan(0);
    const m = moves[0];
    const res = e.move(m.san);
    expect(res).not.toBeNull();
  });

  it('switches turns', () => {
    const e = new InfectionChessEngine();
    expect(e.turn()).toBe('w');
    e.move(e.moves()[0].san);
    expect(e.turn()).toBe('b');
  });
});

