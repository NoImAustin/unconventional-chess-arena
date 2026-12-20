import { describe, it, expect } from 'vitest';
import DoubleTroubleEngine from '../engine.js';

describe('Double Trouble variant', () => {
  it('gives two moves per turn', () => {
    const e = new DoubleTroubleEngine();
    expect(e.variantState().movesLeft).toBe(2);
    const m1 = e.moves()[0].san;
    const r1 = e.move(m1);
    // Same side moves again (movesLeft > 0)
    expect(e.variantState().movesLeft).toBe(1);
    expect(e.turn()).toBe('w');
  });

  it('passes turn after two moves', () => {
    const e = new DoubleTroubleEngine();
    e.move(e.moves()[0].san);
    e.move(e.moves()[0].san);
    expect(e.variantState().movesLeft).toBe(2);
    expect(e.turn()).toBe('b');
  });
});

