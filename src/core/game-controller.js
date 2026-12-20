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

const SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour

export class GameController {
  constructor({ botLoader, variantLoader } = {}) {
    this._sessions = new Map();
    this._botLoader = botLoader; // async (id) => BotClass
    this._variantLoader = variantLoader; // async (id) => EngineClass
    this._cleanupTimer = setInterval(() => this._gc(), 10 * 60 * 1000);
  }

  // ---- Session lifecycle ----

  async createSession({ variantId = 'standard', botId, playerColor = 'w', botConfig = {}, userId = null } = {}) {
    const id = uuidv4();

    // Build engine
    let engine;
    if (variantId === 'standard') {
      engine = new ChessGame();
    } else {
      const EngineClass = await this._variantLoader(variantId);
      engine = new EngineClass();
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
    };

    this._sessions.set(id, session);
    return this._publicState(session);
  }

  getSession(id) { return this._sessions.get(id); }

  // ---- Move handling ----

  async playerMove(sessionId, san) {
    const session = this._sessions.get(sessionId);
    if (!session) throw new Error('Session not found');
    if (session.status !== 'active') throw new Error('Game not active');

    const engine = session.engine;
    const color = session.playerColor;
    if (engine.turn() !== color) throw new Error('Not your turn');

    const result = engine.move(san);
    if (!result) throw new Error('Illegal move');

    return this._applyMove(session, { san, player: color, ...result });
  }

  // 
// Ask the bot to move. Returns the public state after the bot's move.
// Handles async bots (Stockfish) and special actions (pass, undo).
// 
  async botMove(sessionId) {
    const session = this._sessions.get(sessionId);
    if (!session) throw new Error('Session not found');
    if (session.status !== 'active') throw new Error('Game not active');
    if (!session.bot) throw new Error('No bot in this game');

    const engine = session.engine;
    const botColor = session.botColor;
    if (engine.turn() !== botColor) throw new Error('Not bot turn');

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
      return this._applyMove(session, { san: fb0.san, player: botColor, forced: true, ...applied0 });
    }

    // Verify legality against verbose moves (objects with .san)
    let legalVerbose = this._verboseMoves(engine);
    if (!legalVerbose.some((m) => m.san === san)) {
      // Bot tried illegal move — force a legal one
      const fallback = legalVerbose.find((m) => !m.pass) || legalVerbose[0];
      if (!fallback) return this._endGame(session, 'draw', 'no-legal-moves');
      san = fallback.san;
      const applied = engine.move(san);
      if (!applied) return this._endGame(session, 'draw', 'no-legal-moves');
      return this._applyMove(session, { san, player: botColor, forced: true, ...applied });
    }

    // Actually apply the bot's move to the engine (was missing — bot never moved)
    const applied = engine.move(san);
    if (!applied) throw new Error('Bot move failed to apply: ' + san);
    return this._applyMove(session, { san, player: botColor, ...applied, ...(moveResult.metadata ? { metadata: moveResult.metadata } : {}) });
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

  _applyMove(session, moveEntry) {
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
      variantState: engine.variantState ? engine.variantState() : null,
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

    return this._publicState(session, { lastMove: moveEntry });
  }

  async resign(sessionId) {
    const session = this._sessions.get(sessionId);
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

    return this._publicState(session, { gameOver: true, result, reason });
  }

  // ---- Public state (what the frontend sees) ----

  _publicState(session, extra = {}) {
    const engine = session.engine;
    const moves = this._verboseMoves(engine);
    const legalTargetSquares = (sq) => engine.legalTargetSquares ? engine.legalTargetSquares(sq) : [];

    return {
      id: session.id,
      variantId: session.variantId,
      botId: session.botId,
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
      board: engine.board(),
      variantState: engine.variantState ? engine.variantState() : null,
      botUI: session.bot ? session.bot.getUIInfo() : null,
      botStats: session.bot ? session.bot.getStats() : null,
      lastBotMoveSan: session.lastBotMoveSan || null,
      ...extra,
    };
  }

  // ---- Bot configuration ----

  async configureBot(sessionId, config) {
    const session = this._sessions.get(sessionId);
    if (!session || !session.bot) throw new Error('No bot');
    session.bot.configure(config);
    return { ok: true, config: session.bot.getConfig() };
  }

  disposeSession(sessionId) {
    const session = this._sessions.get(sessionId);
    if (session) {
      if (session.bot && session.bot.dispose) session.bot.dispose();
      this._sessions.delete(sessionId);
    }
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
