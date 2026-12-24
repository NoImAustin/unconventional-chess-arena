/**
 * Secret Objectives engine.
 *
 * Each game deals a random objective to White and a different hidden one to
 * Black. Complete yours first to win (checkmate also wins).
 * Additionally, one pawn per side is secretly a queen: it moves and captures
 * like a queen but is displayed as a pawn.
 *
 * Move generation is custom (standard geometry, no castling/en passant).
 * SANs are standard where possible, UCI strings for secret-queen moves.
 */

import ChessGame from '../../core/chess-engine/game.js';

const KNIGHT = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
const DIAG = [[-1,-1],[-1,1],[1,-1],[1,1]];
const ORTH = [[-1,0],[1,0],[0,-1],[0,1]];
const QUEEN_DIRS = [...DIAG, ...ORTH];

export const OBJECTIVES = [
  { id: 'capture-all-pawns', label: 'Capture every enemy pawn' },
  { id: 'lose-all-pawns', label: 'Lose every pawn (let them all be captured)' },
  { id: 'promote-pawn', label: 'Promote a pawn' },
  { id: 'capture-queen', label: 'Capture the enemy queen' },
  { id: 'three-checks', label: 'Give check 3 times' },
  { id: 'capture-with-knight', label: 'Capture a piece with a knight' },
  { id: 'king-back-rank', label: 'March your king to the far back rank' },
  { id: 'capture-a-rook', label: 'Capture a rook or better' },
];

function sq(f, r) { return String.fromCharCode(97 + f) + (8 - r); } // board coords: r0=rank8

export default class SecretObjectivesEngine {
  constructor(fen) {
    this._game = new ChessGame(fen);
    this._init();
  }

  _init() {
    this._board = this._game.board().map((row) => row.map((c) => (c ? { ...c } : null)));
    this._sideToMove = this._game.turn();
    // Distinct random objectives per side
    const pool = [...OBJECTIVES];
    const pick = () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
    this._objectives = { w: pick(), b: pick() };
    // One secret-queen pawn per side
    this._secrets = { w: new Set(), b: new Set() };
    for (const color of ['w', 'b']) {
      const pawns = [];
      this._board.forEach((row) => row.forEach((c) => { if (c && c.type === 'p' && c.color === color) pawns.push(c.square); }));
      if (pawns.length) this._secrets[color].add(pawns[Math.floor(Math.random() * pawns.length)]);
    }
    this._track = {
      w: { captures: [], checks: 0, promotions: 0, knightCapture: false },
      b: { captures: [], checks: 0, promotions: 0, knightCapture: false },
    };
    this._winner = null; // 'w' | 'b' | 'draw'
    this._winReason = null;
  }

  game() { return this._game; }
  fen() { return this._game.fen(); }
  pgn() { return this._game.pgn(); }
  turn() { return this._sideToMove; }
  board() { return this._board; }
  isGameOver() { return !!this._winner || this._otherHasNoMoves(); }
  gameOverReason() {
    if (this._winner === 'draw') return 'stalemate';
    if (this._winner) return this._winReason === 'checkmate' ? 'checkmate' : 'secret-objective';
    if (this._otherHasNoMoves()) return this._inCheck(this._sideToMove) ? 'checkmate' : 'stalemate';
    return null;
  }
  inCheck() { return this._inCheck(this._sideToMove); }
  isCheckmate() { return this.gameOverReason() === 'checkmate'; }
  isStalemate() { return this.gameOverReason() === 'stalemate'; }
  isThreefoldRepetition() { return this._game.isThreefoldRepetition(); }
  isInsufficientMaterial() { return this._game.isInsufficientMaterial(); }
  getPiece(square) {
    const { file, rank } = ChessGame.squareToCoord(square);
    const r = 7 - rank;
    const row = this._board[r];
    return row ? row[file] : null;
  }
  moveCount() { return this._game.moveCount(); }
  winner() { return this._winner === 'draw' ? null : this._winner; }

  _otherHasNoMoves() {
    if (this._winner) return false;
    return this.moves().length === 0;
  }

  _at(f, r) {
    if (f < 0 || f > 7 || r < 0 || r > 7) return undefined;
    return this._board[r][f] || null;
  }

  _targets(f, r, p) {
    const out = [];
    const color = p.color;
    const enemy = color === 'w' ? 'b' : 'w';
    const add = (tf, tr) => { if (tf >= 0 && tf < 8 && tr >= 0 && tr < 8) out.push({ f: tf, r: tr }); };

    if (p.type === 'p') {
      const dir = color === 'w' ? -1 : 1; // board coords: white moves toward r0
      const startRow = color === 'w' ? 6 : 1;
      if (!this._at(f, r + dir)) {
        add(f, r + dir);
        if (r === startRow && !this._at(f, r + 2 * dir)) add(f, r + 2 * dir);
      }
      for (const df of [-1, 1]) {
        const t = this._at(f + df, r + dir);
        if (t && t.color === enemy) add(f + df, r + dir);
      }
    } else if (p.type === 'n') {
      for (const [df, dr] of KNIGHT) { const t = this._at(f + df, r + dr); if (t !== undefined && (!t || t.color === enemy)) add(f + df, r + dr); }
    } else if (p.type === 'k') {
      for (const df of [-1,0,1]) for (const dr of [-1,0,1]) {
        if (!df && !dr) continue;
        const t = this._at(f + df, r + dr);
        if (t !== undefined && (!t || t.color === enemy)) add(f + df, r + dr);
      }
    } else {
      const dirs = p.type === 'b' ? DIAG : p.type === 'r' ? ORTH : QUEEN_DIRS;
      for (const [df, dr] of dirs) {
        for (let d = 1; d <= 7; d++) {
          const t = this._at(f + df * d, r + dr * d);
          if (t === undefined) break;
          if (!t || t.color === enemy) add(f + df * d, r + dr * d);
          if (t) break;
        }
      }
    }

    // Secret queen: pawn that also slides like a queen
    const here = sq(f, r);
    if (p.type === 'p' && this._secrets[color].has(here)) {
      const have = new Set(out.map((t) => t.f + ',' + t.r));
      for (const [df, dr] of QUEEN_DIRS) {
        for (let d = 1; d <= 7; d++) {
          const tf = f + df * d, tr = r + dr * d;
          const t = this._at(tf, tr);
          if (t === undefined) break;
          if ((!t || t.color === enemy) && !have.has(tf + ',' + tr)) out.push({ f: tf, r: tr });
          if (t) break;
        }
      }
    }
    return out;
  }

  _isSquareAttacked(tf, tr, byColor) {
    // Scan all byColor pieces for an attack on (tf,tr)
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const p = this._board[r][f];
      if (!p || p.color !== byColor) continue;
      if (p.type === 'p') {
        const dir = byColor === 'w' ? -1 : 1;
        if (Math.abs(tf - f) === 1 && tr === r + dir) return true;
        continue;
      }
      if (this._targets(f, r, p).some((t) => t.f === tf && t.r === tr)) return true;
    }
    return false;
  }

  _kingPos(color) {
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const p = this._board[r][f];
      if (p && p.type === 'k' && p.color === color) return { f, r };
    }
    return null;
  }

  _inCheck(color) {
    const k = this._kingPos(color);
    if (!k) return false;
    return this._isSquareAttacked(k.f, k.r, color === 'w' ? 'b' : 'w');
  }

  moves() {
    const color = this._sideToMove;
    const out = [];
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const p = this._board[r][f];
      if (!p || p.color !== color) continue;
      const from = sq(f, r);
      const isSecret = this._secrets[color].has(from);
      for (const t of this._targets(f, r, p)) {
        const victim = this._board[t.r][t.f];
        if (victim && victim.type === 'k') continue; // kings are never capturable — checkmate ends the game
        const to = sq(t.f, t.r);
        const captured = this._board[t.r][t.f];
        const isPromo = p.type === 'p' && (color === 'w' ? t.r === 0 : t.r === 7);
        const uci = from + to + (isPromo ? 'q' : '');
        let san = null;
        try { san = this._game.uciToSan(uci); } catch {}
        out.push({
          san: san || uci,
          uci,
          from, to,
          piece: p.type,
          captured: captured ? captured.type : null,
          promotion: isPromo ? 'q' : null,
          secretQueenMove: isSecret,
        });
      }
    }
    return out;
  }

  legalTargetSquares(square) {
    const { file, rank } = ChessGame.squareToCoord(square);
    const r = 7 - rank;
    const p = this._board[r] && this._board[r][file];
    if (!p || p.color !== this._sideToMove) return [];
    return this._targets(file, r, p)
      .filter((t) => !(this._board[t.r][t.f] && this._board[t.r][t.f].type === 'k'))
      .map((t) => sq(t.f, t.r));
  }

  _pawnCount(color) {
    let n = 0;
    for (const row of this._board) for (const c of row) if (c && c.type === 'p' && c.color === color) n++;
    return n;
  }

  _objectiveDone(color) {
    const obj = this._objectives[color];
    const tr = this._track[color];
    const enemy = color === 'w' ? 'b' : 'w';
    switch (obj.id) {
      case 'capture-all-pawns': return this._pawnCount(enemy) === 0;
      case 'lose-all-pawns': return this._pawnCount(color) === 0;
      case 'promote-pawn': return tr.promotions > 0;
      case 'capture-queen': return tr.captures.includes('q');
      case 'three-checks': return tr.checks >= 3;
      case 'capture-with-knight': return tr.knightCapture;
      case 'king-back-rank': {
        const k = this._kingPos(color);
        return !!k && (color === 'w' ? k.r === 0 : k.r === 7);
      }
      case 'capture-a-rook': return tr.captures.includes('r') || tr.captures.includes('q');
      default: return false;
    }
  }

  move(san) {
    if (this._winner) return null;
    const cand = this.moves().find((m) => m.san === san);
    if (!cand) return null;

    const mover = this._sideToMove;
    const enemy = mover === 'w' ? 'b' : 'w';
    const fo = ChessGame.squareToCoord(cand.from);
    const toCoord = ChessGame.squareToCoord(cand.to);
    const fr = 7 - fo.rank;
    const tr = 7 - toCoord.rank;
    const piece = this._board[fr][fo.file];

    // Secret-queen bookkeeping: captured secret dies; mover's secret follows
    this._secrets[enemy].delete(cand.to);
    const wasSecret = this._secrets[mover].has(cand.from);
    if (wasSecret) {
      this._secrets[mover].delete(cand.from);
      if (!cand.promotion) this._secrets[mover].add(cand.to);
    }

    this._board[fr][fo.file] = null;
    const placed = cand.promotion ? { type: 'q', color: mover, square: cand.to } : { ...piece, square: cand.to };
    this._board[tr][toCoord.file] = placed;

    // Keep the underlying standard game in sync when the move is standard
    try { this._game.move(cand.san); } catch {}

    // Trackers
    const track = this._track[mover];
    if (cand.captured) {
      track.captures.push(cand.captured);
      if (piece.type === 'n') track.knightCapture = true;
    }
    if (cand.promotion) track.promotions++;
    if (this._inCheck(enemy)) track.checks++;

    this._sideToMove = enemy;

    // Win evaluation: mover's objective first, then opponent's (e.g. the
    // opponent loses all pawns *because* the mover captured the last one).
    if (this._objectiveDone(mover)) {
      this._winner = mover; this._winReason = 'objective-complete';
    } else if (this._objectiveDone(enemy)) {
      this._winner = enemy; this._winReason = 'objective-complete';
    } else if (this.moves().length === 0) {
      if (this._inCheck(enemy)) { this._winner = mover; this._winReason = 'checkmate'; }
      else this._winner = 'draw';
    }

    return { ...cand, color: mover };
  }

  undo() {
    const m = this._game.undo();
    this._board = this._game.board().map((row) => row.map((c) => (c ? { ...c } : null)));
    this._sideToMove = this._game.turn();
    this._winner = null;
    this._winReason = null;
    // Recompute trackers from underlying history (best effort after undo)
    this._track = {
      w: { captures: [], checks: 0, promotions: 0, knightCapture: false },
      b: { captures: [], checks: 0, promotions: 0, knightCapture: false },
    };
    try {
      for (const h of this._game.history({ verbose: true })) {
        const t = this._track[h.color];
        if (h.captured) { t.captures.push(h.captured); if (h.piece === 'n') t.knightCapture = true; }
        if (h.promotion) t.promotions++;
        if ((h.san || '').includes('+') || (h.san || '').includes('#')) t.checks++;
      }
    } catch {}
    // Secrets may no longer align after undo — drop stale entries
    for (const color of ['w', 'b']) {
      for (const s of [...this._secrets[color]]) {
        const p = this.getPiece(s);
        if (!p || p.type !== 'p' || p.color !== color) this._secrets[color].delete(s);
      }
    }
    return m;
  }

  serialize() {
    return {
      fen: this._game.fen(),
      board: this._board,
      sideToMove: this._sideToMove,
      objectives: this._objectives,
      secrets: { w: [...this._secrets.w], b: [...this._secrets.b] },
      track: this._track,
      winner: this._winner,
      winReason: this._winReason,
    };
  }

  restore(state) {
    if (!state) return false;
    if (state.fen) this._game.load(state.fen);
    if (state.board) this._board = state.board.map((row) => row.map((c) => (c ? { ...c } : null)));
    this._sideToMove = state.sideToMove || this._sideToMove;
    if (state.objectives) this._objectives = state.objectives;
    if (state.secrets) this._secrets = { w: new Set(state.secrets.w || []), b: new Set(state.secrets.b || []) };
    if (state.track) this._track = state.track;
    this._winner = state.winner ?? null;
    this._winReason = state.winReason ?? null;
    return true;
  }

  reset() { this._game.reset(); this._init(); }

  load(fen) {
    const ok = this._game.load(fen);
    if (ok) this._init();
    return ok;
  }

  variantState() {
    const mine = this._objectives.w;
    const secretSq = [...this._secrets.w][0] || null;
    let message;
    if (this._winner && this._winner !== 'draw') {
      message = this._winner === 'w' ? `Objective complete — you win! (${mine.label})` : 'Opponent completed their secret objective!';
    } else if (this._winner === 'draw') {
      message = 'Draw.';
    } else if (this._sideToMove === 'w') {
      message = `Your objective: ${mine.label}`;
    } else {
      message = 'Opponent is chasing a secret objective…';
    }
    return {
      variant: 'secret-objectives',
      color: this._sideToMove,
      message,
      playerObjective: { id: mine.id, label: mine.label },
      opponentObjectiveHidden: true,
      secretQueen: secretSq,
      secretQueenHint: secretSq ? `One of your pawns is secretly a queen (try ${secretSq} — it can move like a queen).` : null,
      winner: this._winner === 'draw' ? null : this._winner,
    };
  }
}
