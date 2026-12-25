// 
// Game Controller — manages chess game sessions.
// 
// Supports standard chess and all registered variants. Coordinates human
// moves, bot moves, and variant-specific rules (passes, undo, double moves).
// 
// A session:
// { id, variantId, botId, playerColor, engine, bot, history, status, result, ... }
// 

import { v4 as uuidv4 } from 'uuid';
import { promises as fs } from 'fs';
import path from 'path';
import ChessGame from './chess-engine/game.js';
import { saveSessionSnapshot, loadSessionSnapshot, removeSessionSnapshot } from './game-sessions/store.js';
import { rankMoves } from './bot-system/engine.js';

const SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour

function safeFen(engine) {
  try { return engine.fen(); } catch { return null; }
}

export class GameController {
  constructor({ botLoader, variantLoader } = {}) {
    this._sessions = new Map();
    this._botLoader = botLoader; // async (id) => BotClass
    this._variantLoader = variantLoader; // async (id) => EngineClass
    this._cleanupTimer = setInterval(() => this._gc(), 10 * 60 * 1000);
  }

  // ---- Session lifecycle ----

  async createSession({ variantId = 'standard', botId, playerColor = 'w', botConfig = {}, userId = null, mystery = false } = {}) {
    const id = uuidv4();

    // Build engine
    let engine;
    if (variantId === 'standard') {
      engine = new ChessGame();
    } else {
      const EngineClass = await this._variantLoader(variantId);
      engine = new EngineClass();
    }

    // Secret Queen (Endgame.ai rules): bot secretly picks one pawn before play.
    if (variantId === 'secret-queen' && engine.chooseSecret) {
      const botColor = playerColor === 'w' ? 'b' : 'w';
      const botPawns = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((f) => `${f}${botColor === 'w' ? 2 : 7}`);
      const pick = botPawns[Math.floor(Math.random() * botPawns.length)];
      engine.chooseSecret(botColor, pick);
    }

    // Build bot (pass the bot's real metadata.json so UI info is complete)
    let bot = null;
    if (botId) {
      const BotClass = await this._botLoader(botId);
      let metadata = { id: botId };
      try {
        const metaPath = path.join(process.cwd(), 'src', 'bots', botId, 'metadata.json');
        metadata = JSON.parse(await fs.readFile(metaPath, 'utf8'));
      } catch { /* fall back to id-only metadata */ }
      bot = new BotClass(botId, metadata);
      await bot.init({
        game: engine,
        color: playerColor === 'w' ? 'b' : 'w', // bot plays opposite the player
        config: botConfig,
      });
    }

    const session = {
      id,
      userId: userId || null,
      variantId,
      botId,
      playerColor,
      botColor: playerColor === 'w' ? 'b' : 'w',
      engine,
      bot,

      history: [], // { san, player, timestamp, pass, undo, variantState }
      status: 'active', // active | over | resigned
      result: null, // 'win' | 'loss' | 'draw' | null (from player perspective)
      reason: null,
      createdAt: Date.now(),
      moveCount: 0,
      lastBotMoveSan: null,
      captures: { w: [], b: [] },
      mystery: !!mystery, // Mystery Opponent: real botId stays server-side until game over
    };

    this._sessions.set(id, session);
    await this._persist(session);
    return this._publicState(session);
  }

  async getSession(id) {
    const existing = this._sessions.get(id);
    if (existing) return existing;
    const snapshot = await loadSessionSnapshot(id);
    if (!snapshot) return null;
    try {
      const session = await this._restoreSession(snapshot);
      this._sessions.set(session.id, session);
      return session;
    } catch {
      return null;
    }
  }

  getSessionSync(id) { return this._sessions.get(id) || null; }

  async _persist(session) {
    await saveSessionSnapshot(session.id, this._snapshot(session));
  }

  _snapshot(session) {
    const engine = session.engine;
    let engineState = null;
    try { engineState = engine.serialize ? engine.serialize() : null; } catch { engineState = null; }
    return {
      id: session.id,
      userId: session.userId || null,
      variantId: session.variantId,
      botId: session.botId || null,
      playerColor: session.playerColor,
      botColor: session.botColor,
      botConfig: session.bot && session.bot.getConfig ? session.bot.getConfig() : {},
      history: session.history || [],
      status: session.status,
      result: session.result,
      reason: session.reason,
      createdAt: session.createdAt,
      moveCount: session.moveCount || 0,
      lastBotMoveSan: session.lastBotMoveSan || null,
      captures: session.captures || { w: [], b: [] },
      mystery: !!session.mystery,
      engineState,
      fen: safeFen(engine),
    };
  }

  async _restoreSession(snap) {
    let engine;
    if (snap.variantId === 'standard') {
      engine = snap.engineState && snap.engineState.fen ? new ChessGame(snap.engineState.fen) : new ChessGame();
    } else {
      const EngineClass = await this._variantLoader(snap.variantId);
      engine = snap.engineState && snap.engineState.fen ? new EngineClass(snap.engineState.fen) : new EngineClass();
      if (engine.restore && snap.engineState) engine.restore(snap.engineState);
      else if (engine.load && snap.fen) engine.load(snap.fen);
    }
    let bot = null;
    if (snap.botId) {
      const BotClass = await this._botLoader(snap.botId);
      let metadata = { id: snap.botId };
      try {
        const metaPath = path.join(process.cwd(), 'src', 'bots', snap.botId, 'metadata.json');
        metadata = JSON.parse(await fs.readFile(metaPath, 'utf8'));
      } catch {}
      bot = new BotClass(snap.botId, metadata);
      await bot.init({ game: engine, color: snap.botColor, config: snap.botConfig || {} });
      if (bot.restoreState && snap.botState) { try { bot.restoreState(snap.botState); } catch {} }
    }
    const session = {
      id: snap.id,
      userId: snap.userId || null,
      variantId: snap.variantId,
      botId: snap.botId || null,
      playerColor: snap.playerColor,
      botColor: snap.botColor,
      engine,
      bot,
      history: snap.history || [],
      status: snap.status || 'active',
      result: snap.result ?? null,
      reason: snap.reason ?? null,
      createdAt: snap.createdAt || Date.now(),
      moveCount: snap.moveCount || 0,
      lastBotMoveSan: snap.lastBotMoveSan || null,
      captures: snap.captures || { w: [], b: [] },
      mystery: !!snap.mystery,
    };
    return session;
  }

  // Secret Queen: choose the player's hidden pawn. Bot selection is internal
  // and happens on the engine, never through public state.
  async chooseSecret(sessionId, color, square) {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');
    if (session.status !== 'active') throw new Error('Game not active');
    const engine = session.engine;
    if (!engine.chooseSecret) throw new Error('This variant has no secret selection');
    if (color !== session.playerColor) throw new Error('You can only choose your own pawn');
    if (!engine.chooseSecret(color, square)) throw new Error('Choose one of your pawns');
    await this._persist(session);
    return this._publicState(session);
  }

  // ---- Move handling ----

  async playerMove(sessionId, san) {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');
    if (session.status !== 'active') throw new Error('Game not active');

    const engine = session.engine;
    const color = session.playerColor;
    if (engine.turn() !== color) throw new Error('Not your turn');
    if (engine.pendingChoiceFor && engine.pendingChoiceFor(color)) throw new Error('Choose your secret pawn first');

    // Secret Queen: a move that would walk into the hidden queen is rejected
    // by the engine and reveals the queen instead of being played.
    if (typeof engine.attemptMove === 'function' && session.variantId === 'secret-queen') {
      const attempted = engine.attemptMove(san);
      if (!attempted) throw new Error('Illegal move');
      if (attempted.rejected) {
        await this._persist(session);
        return this._publicState(session, {
          secretReveal: attempted.revealedNow,
          rejectedMove: attempted.move,
          lastMove: null,
        });
      }
      return this._applyMove(session, { san: attempted.san, player: color, ...attempted });
    }

    const result = engine.move(san);
    if (!result) throw new Error('Illegal move');

    return this._applyMove(session, { san, player: color, ...result });
  }

  // 
// Ask the bot to move. Returns the public state after the bot's move.
// Handles async bots (Stockfish) and special actions (pass, undo).
// 
  async botMove(sessionId) {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');
    if (session.status !== 'active') throw new Error('Game not active');
    if (!session.bot) throw new Error('No bot in this game');

    const engine = session.engine;
    const botColor = session.botColor;
    if (engine.turn() !== botColor) throw new Error('Not bot turn');
    if (engine._pendingChoiceColor && engine._pendingChoiceColor()) throw new Error('Secret selection pending');

    // Human-like thinking time: pause before the bot's move lands so it
    // never feels instantaneous. Delay scales with position complexity
    // (legal-move count, captures/checks available) with a floor, and
    // the *remaining* time is awaited after selection so fast searches
    // still feel deliberate while slow searches (Luke/Stockfish) don't
    // get double-delayed.
    const thinkStartedAt = Date.now();
    const thinkDelayMs = this._botThinkDelay(session, engine);

    // Some variants require a specific piece type (pawn alternator pass, etc.)
    let moveResult;
    const select = session.bot.selectMove(engine);
    if (select && typeof select.then === 'function') {
      moveResult = await select;
    } else {
      moveResult = select;
    }

    // Special: pass (pawn alternator when no pawn move available)
    if (moveResult && moveResult.pass) {
      const applied = engine.move(null);
      await this._waitForThinkTime(thinkStartedAt, thinkDelayMs);
      return this._applyMove(session, { san: null, player: botColor, pass: true, ...(applied || {}), ...moveResult });
    }

    // Special: undo (time traveler)
    if (moveResult && moveResult.undo) {
      return this._handleBotUndo(session);
    }

    let san = moveResult && moveResult.san;
    if (!san) {
      // Bot returned nothing usable — force a legal move instead of stalling.
      const legal0 = this._verboseMoves(engine);
      const fb0 = legal0.find((m) => !m.pass) || legal0[0];
      if (!fb0) return this._endGame(session, 'draw', 'no-legal-moves');
      const applied0 = engine.move(fb0.san);
      if (!applied0) return this._endGame(session, 'draw', 'no-legal-moves');
      await this._waitForThinkTime(thinkStartedAt, thinkDelayMs);
      return this._applyMove(session, { san: fb0.san, player: botColor, forced: true, ...applied0 });
    }

    // Secret Queen: route the bot through attemptMove so walking into the
    // player's hidden queen correctly rejects (and reveals) instead of
    // an illegal-move fallback. Retry once with a normal legal move.
    if (session.variantId === 'secret-queen' && typeof engine.attemptMove === 'function') {
      const attempted = engine.attemptMove(san);
      if (attempted && attempted.rejected) {
        await this._persist(session);
        const legalAfterReveal = this._verboseMoves(engine);
        const fb = legalAfterReveal.find((m) => !m.pass) || legalAfterReveal[0];
        if (!fb) return this._endGame(session, 'draw', 'no-legal-moves');
        const appliedFb = engine.move(fb.san);
        if (!appliedFb) return this._endGame(session, 'draw', 'no-legal-moves');
        await this._waitForThinkTime(thinkStartedAt, thinkDelayMs);
        const st = await this._applyMove(session, { san: fb.san, player: botColor, forced: true, ...appliedFb });
        return { ...st, secretReveal: attempted.revealedNow, rejectedMove: attempted.move };
      }
      if (attempted) {
        await this._waitForThinkTime(thinkStartedAt, thinkDelayMs);
        return this._applyMove(session, { san: attempted.san, player: botColor, ...attempted, ...(moveResult.metadata ? { metadata: moveResult.metadata } : {}) });
      }
      // attemptMove returned null (illegal) — fall through to fallback below.
    }

    // Verify legality against verbose moves (objects with .san)
    let legalVerbose = this._verboseMoves(engine);
    if (!legalVerbose.some((m) => m.san === san) && !legalVerbose.some((m) => m.uci === san)) {
      // Bot tried illegal move — force a legal one
      const fallback = legalVerbose.find((m) => !m.pass) || legalVerbose[0];
      if (!fallback) return this._endGame(session, 'draw', 'no-legal-moves');
      san = fallback.san;
      const applied = engine.move(san);
      if (!applied) return this._endGame(session, 'draw', 'no-legal-moves');
      await this._waitForThinkTime(thinkStartedAt, thinkDelayMs);
      return this._applyMove(session, { san, player: botColor, forced: true, ...applied });
    }

    // Actually apply the bot's move to the engine (was missing — bot never moved)
    const applied = engine.move(san);
    if (!applied) throw new Error('Bot move failed to apply: ' + san);
    await this._waitForThinkTime(thinkStartedAt, thinkDelayMs);
    return this._applyMove(session, { san, player: botColor, ...applied, ...(moveResult.metadata ? { metadata: moveResult.metadata } : {}) });
  }

  _botThinkDelay(session, engine) {
    // Base temperament by bot id: blitz-y bots reply quicker, deliberative
    // bots take longer. Unknown bots get the default.
    const TEMPERAMENT = {
      pip: 250, milo: 320, nova: 400, blunderfish: 500, 'chaos-engine': 350,
      luke: 900, rex: 760, antoine: 700, justice: 800, austin: 650, vera: 620,
    };
    let base = TEMPERAMENT[session.botId] ?? 550;
    try {
      const cfg = session.bot && session.bot.getConfig ? session.bot.getConfig() : {};
      if (Number.isFinite(Number(cfg.thinkDelayMs))) base = Number(cfg.thinkDelayMs);
    } catch {}
    let complexity = 0;
    try {
      const legal = this._verboseMoves(engine).filter((m) => !m.pass);
      complexity += Math.min(legal.length, 40) * 8; // ~0-320ms for branching factor
      if (legal.some((m) => m.captured)) complexity += 180;
      if (legal.some((m) => m.san && (m.san.includes('+') || m.san.includes('#')))) complexity += 220;
      if (engine.inCheck && engine.inCheck()) complexity += 350;
    } catch {}
    // Random jitter so consecutive replies don't feel metronomic.
    const jitter = Math.round((Math.random() - 0.3) * 300);
    return Math.max(350, Math.min(2500, base + complexity + jitter));
  }

  async _waitForThinkTime(startedAt, targetMs) {
    const remaining = targetMs - (Date.now() - startedAt);
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
  }

  // Verbose move objects ({san, from, to, captured, ...}) for any engine.
  _verboseMoves(engine) {
    let moves;
    try { moves = engine.moves({ verbose: true }); } catch { moves = engine.moves(); }
    if (!Array.isArray(moves)) return [];
    // Standard ChessGame.moves() without verbose returns SAN strings; normalise.
    const first = moves[0];
    if (moves.length && typeof first === 'string') {
      // Ask again with verbose (ChessGame supports it); variants ignore the arg.
      try {
        const v = engine.moves({ verbose: true });
        if (Array.isArray(v) && v[0] && typeof v[0] === 'object') return v;
      } catch {}
    }
    return moves.filter((m) => m && typeof m === 'object');
  }

  async _handleBotUndo(session) {
    const engine = session.engine;
    // Undo the bot's previous move AND the opponent's preceding move
    // (restore position before the bot's last decision), then let bot re-decide.
    let undone = 0;
    while (undone < 2) {
      const m = engine.undo();
      if (!m) break;
      undone++;
      // Remove from history the corresponding entries
      const last = session.history.pop();
      if (!last) break;
    }
    session.lastBotMoveSan = null;
    if (session.bot.consumeUndo) session.bot.consumeUndo();
    // Re-invoke bot to pick a new move from the restored position
    return this.botMove(session.id);
  }

  async _applyMove(session, moveEntry) {
    const engine = session.engine;
    const san = moveEntry.san;
    const color = moveEntry.player;

    // Record captured piece for UI
    if (moveEntry.captured && moveEntry.captured !== 'k') {
      const owner = color === 'w' ? 'b' : 'w'; // who lost the piece
      session.captures[owner].push(moveEntry.captured);
    }

    session.history.push({
      san: san || '(pass)',
      player: color,
      from: moveEntry.from || null,
      to: moveEntry.to || null,
      piece: moveEntry.piece || null,
      timestamp: Date.now(),
      pass: !!moveEntry.pass,
      undo: !!moveEntry.undo,
      forced: !!moveEntry.forced,
      capture: !!moveEntry.captured,
      capturedPiece: moveEntry.captured || null,
      secretQueenMove: !!moveEntry.secretQueenMove,
      secretRevealed: !!moveEntry.secretRevealed,
      revealedNow: moveEntry.revealedNow || [],
      capturedSecret: !!moveEntry.capturedSecret,
      variantState: engine.variantState ? engine.variantState(session.playerColor) : null,
    });
    session.moveCount++;
    session.lastBotMoveSan = color === session.botColor ? san : null;

    // Let pattern-based bots (Copycat, Doppelganger, Amnesiac...) observe
    // the player's move, including the type of piece that moved.
    if (session.bot && color === session.playerColor && typeof session.bot.recordOpponentMove === 'function') {
      try { session.bot.recordOpponentMove(san, moveEntry.from || null, moveEntry.to || null, moveEntry.piece || null); } catch {}
    }

    // Check game over
    if (engine.isGameOver()) {
      return this._endGame(session);
    }

    // Variant-specific: double trouble — if same side moves again, no turn switch
    // handled inside engine. For pawn alternator pass, engine already switched turn.

    await this._persist(session);
    return this._publicState(session, { lastMove: moveEntry });
  }

  async resign(sessionId) {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');
    return this._endGame(session, 'loss', 'resign');
  }

  async _endGame(session, forcedResult, forcedReason) {
    session.status = 'over';
    const engine = session.engine;
    const reason = forcedReason || engine.gameOverReason() || 'unknown';

    // Determine result from player's perspective
    let result;
    if (forcedResult) {
      result = forcedResult;
    } else if (reason === 'stalemate' || reason === 'insufficient-material' || reason === 'threefold-repetition' || reason === 'no-legal-moves') {
      result = 'draw';
    } else if (reason === 'reverse-king-captured') {
      // Reverse chess: the player whose king was captured WINS
      const loserColor = engine.winner(); // color whose king was captured -> that player wins
      result = loserColor === session.playerColor ? 'win' : 'loss';
    } else {
      // checkmate: side to move is mated
      const matedColor = engine.turn();
      result = matedColor === session.playerColor ? 'loss' : 'win';
    }

    session.result = result;
    session.reason = reason;

    // Bot stats
    if (session.bot) {
      session.bot.onGameEnd({ result: result === 'win' ? 'win' : result === 'loss' ? 'loss' : 'draw', reason });
    }

    await this._persist(session);
    return this._publicState(session, { gameOver: true, result, reason });
  }

  // ---- Game Review Coach (standard chess replay analysis) ----
  async reviewSession(sessionId) {
    const session = await this.getSession(sessionId);
    if (!session) throw new Error('Session not found');
    if (session.variantId !== 'standard') {
      return { supported: false, note: 'The Coach currently reviews standard chess games only.', turningPoints: [], accuracy: null };
    }
    const game = new ChessGame();
    const turningPoints = [];
    let playerMoves = 0;
    let goodMoves = 0;
    const hist = session.history || [];
    for (let i = 0; i < hist.length; i++) {
      const entry = hist[i];
      if (!entry || entry.pass || !entry.san) continue;
      const mover = entry.player || game.turn();
      const fenBefore = game.fen();
      const clean = String(entry.san).replace(/[+#]$/, '');
      if (mover === session.playerColor) {
        playerMoves++;
        try {
          const ranked = rankMoves(fenBefore, { depth: 2 });
          const found = ranked.find((m) => String(m.san).replace(/[+#]$/, '') === clean);
          if (ranked.length && found) {
            const lossCp = Math.max(0, Math.round(ranked[0].score - found.score));
            if (lossCp < 50) goodMoves++;
            if (lossCp >= 80) {
              turningPoints.push({
                moveNumber: Math.floor(i / 2) + 1,
                san: entry.san,
                bestSan: ranked[0].san,
                lossCp,
                label: lossCp >= 300 ? 'Blunder' : lossCp >= 150 ? 'Mistake' : 'Inaccuracy',
              });
            }
          }
        } catch { /* coach is best-effort */ }
      }
      if (!game.move(entry.san)) break;
    }
    turningPoints.sort((a, b) => b.lossCp - a.lossCp);
    return {
      supported: true,
      accuracy: playerMoves ? Math.round((goodMoves / playerMoves) * 100) : null,
      playerMoves,
      goodMoves,
      turningPoints: turningPoints.slice(0, 4),
    };
  }

  // ---- Public state (what the frontend sees) ----

  _publicState(session, extra = {}) {
    const engine = session.engine;
    const moves = this._verboseMoves(engine);
    const legalTargetSquares = (sq) => engine.legalTargetSquares ? engine.legalTargetSquares(sq) : [];

    const hideBot = session.mystery && session.status !== 'over';
    return {
      id: session.id,
      variantId: session.variantId,
      botId: hideBot ? null : session.botId,
      mystery: !!session.mystery,
      revealedBotId: session.mystery && session.status === 'over' ? session.botId : null,
      playerColor: session.playerColor,
      botColor: session.botColor,
      turn: engine.turn(),
      fen: engine.fen(),
      pgn: engine.pgn(),
      status: session.status,
      result: session.result,
      reason: session.reason,
      moveCount: session.moveCount,
      inCheck: engine.inCheck(),
      isGameOver: engine.isGameOver(),
      history: session.history,
      captures: session.captures,
      legalMoves: moves.map((m) => m.san).filter(Boolean),
      verboseMoves: moves,
      board: (session.variantId === 'secret-queen' && engine.publicBoard) ? engine.publicBoard(session.playerColor) : engine.board(),
      variantState: engine.variantState ? engine.variantState(session.playerColor) : null,
      secretQueenReplay: (session.variantId === 'secret-queen' && session.status === 'over' && engine.replayData)
        ? engine.replayData()
        : null,
      botUI: hideBot
        ? { id: 'mystery', name: 'Mystery Opponent', description: 'Identity hidden until the game ends. Read the moves, not the nameplate.', difficulty: 'unknown', category: 'mystery', icon: 'mind', specialAbilities: [], tags: ['mystery'] }
        : (session.bot ? session.bot.getUIInfo() : null),
      botStats: hideBot ? null : (session.bot ? session.bot.getStats() : null),
      lastBotMoveSan: session.lastBotMoveSan || null,
      ...extra,
    };
  }

  // ---- Bot configuration ----

  async configureBot(sessionId, config) {
    const session = await this.getSession(sessionId);
    if (!session || !session.bot) throw new Error('No bot');
    session.bot.configure(config);
    await this._persist(session);
    return { ok: true, config: session.bot.getConfig() };
  }

  async disposeSession(sessionId) {
    const session = this._sessions.get(sessionId);
    if (session) {
      if (session.bot && session.bot.dispose) session.bot.dispose();
      this._sessions.delete(sessionId);
    }
    await removeSessionSnapshot(sessionId);
  }

  _gc() {
    const now = Date.now();
    for (const [id, s] of this._sessions.entries()) {
      if (now - s.createdAt > SESSION_TTL_MS) this.disposeSession(id);
    }
  }

  destroy() {
    clearInterval(this._cleanupTimer);
    this._sessions.clear();
  }
}

export default GameController;
