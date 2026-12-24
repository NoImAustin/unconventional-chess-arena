// Bot System — standardized interface for all unconventional bots.
// Every bot must:
//   1. Live in src/bots/<bot-id>/
//   2. Expose metadata.json, config.json, bot.js
//   3. Implement the BotInterface (see BotBase below)
// The registry auto-discovers bots by scanning src/bots/*/metadata.json.
// Deleting a bot folder removes it from discovery automatically — no manual registration anywhere.

import { rankMoves, hangingAfter } from './engine.js';

export class BotError extends Error {
  constructor(message, code = 'BOT_ERROR') {
    super(message);
    this.name = 'BotError';
    this.code = code;
  }
}

export class BotBase {
  constructor(id, metadata = {}) {
    this.id = id;
    this._metadata = metadata;
    this._config = {};
    this._game = null;
    this._color = null;
    this._stats = {
      gamesPlayed: 0,
      gamesWon: 0,
      gamesLost: 0,
      gamesDrawn: 0,
      movesMade: 0,
      illegalMovesAttempted: 0,
    };
    this._initialized = false;
  }

  init({ game, color, config = {} } = {}) {
    this._game = game;
    this._color = color;
    this._config = { ...this.defaultConfig(), ...config };
    this._stats = {
      gamesPlayed: 0,
      gamesWon: 0,
      gamesLost: 0,
      gamesDrawn: 0,
      movesMade: 0,
      illegalMovesAttempted: 0,
    };
    this._initialized = true;
    return this;
  }

  defaultConfig() { return {}; }
  selectMove(game) {
    throw new BotError(`${this.id}: selectMove() not implemented`);
  }
  configure(update) {
    this._config = { ...this._config, ...update };
    return this._config;
  }
  getConfig() { return { ...this._config }; }
  getMetadata() { return { ...this._metadata }; }
  getStats() { return { ...this._stats }; }
  onGameEnd({ result, reason } = {}) {
    this._stats.gamesPlayed++;
    if (result === 'win') this._stats.gamesWon++;
    else if (result === 'loss') this._stats.gamesLost++;
    else if (result === 'draw') this._stats.gamesDrawn++;
  }
  getUIInfo() {
    const m = this.getMetadata();
    return {
      id: this.id,
      name: m.name || this.id,
      description: m.description || '',
      difficulty: m.difficulty || 'unknown',
      category: m.category || 'standard',
      icon: m.icon || 'bot',
      specialAbilities: m.specialAbilities || [],
      tags: m.tags || [],
    };
  }
  dispose() {
    this._game = null;
    this._initialized = false;
  }

  isInitialized() { return this._initialized; }

  pickRandom(game) {
    const moves = game.moves();
    if (!moves.length) return null;
    return moves[Math.floor(Math.random() * moves.length)];
  }

  static evaluate(game) {
    const pieceValues = { p: 10, n: 30, b: 30, r: 50, q: 90, k: 900 };
    const board = game.board();
    let score = 0;
    for (const row of board) {
      for (const sq of row) {
        if (!sq) continue;
        const value = pieceValues[sq.type] || 0;
        score += sq.color === 'w' ? value : -value;
      }
    }
    return game.turn() === 'w' ? score : -score;
  }

  // Human-engine move ranking for this game (merged with the engine's legal
  // moves, so it works in variants too). Returns verbose moves sorted
  // best-first with .score/.engineScore in centipawns (positive = good for mover).
  static engineRank(game, { depth = 2 } = {}) {
    let legal = [];
    try { legal = game.moves({ verbose: true }) || []; } catch { legal = []; }
    legal = legal.filter((m) => m && m.san && !m.pass);
    const legalBySan = new Map(legal.map((m) => [m.uci || m.san, m]));
    for (const m of legal) if (!legalBySan.has(m.san)) legalBySan.set(m.san, m);
    let ranked = [];
    try { ranked = rankMoves(game.fen(), { depth }); } catch { ranked = []; }
    const out = [];
    for (const r of ranked) {
      const l = legalBySan.get(r.san);
      if (l) out.push({ ...l, score: r.score, engineScore: r.score });
    }
    if (!out.length) return legal.map((m) => ({ ...m, score: 0, engineScore: 0 }));
    return out;
  }

  // Material (cp) hanging after playing san in this position.
  static hangingAfter(game, san) {
    try { return hangingAfter(game.fen(), san); } catch { return { hangs: false, value: 0 }; }
  }

  // Pick from the near-best moves (within withinCp of the top score),
  // weighted toward the top — variety without playing nonsense moves.
  static pickTop(ranked, { withinCp = 60 } = {}) {
    if (!ranked || !ranked.length) return null;
    const best = ranked[0].score ?? 0;
    const pool = ranked.filter((m) => best - (m.score ?? 0) <= withinCp);
    const idx = Math.min(pool.length - 1, Math.floor(Math.pow(Math.random(), 2) * pool.length));
    return pool[idx];
  }

  static scoreMoves(game) {    const moves = game.moves({ verbose: true });
    const scored = [];
    for (const m of moves) {
      let score = 0;
      if (m.captured) {
        const values = { p: 10, n: 30, b: 30, r: 50, q: 90, k: 900 };
        score += values[m.captured] || 0;
      }
      if (m.san.includes('+')) score += 15;
      if (m.san.includes('#')) score += 100;
      scored.push({ san: m.san, score, ...m });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored;
  }
}

export default BotBase;
