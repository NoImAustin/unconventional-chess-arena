/**
 * Secret Queen engine.
 *
 * Normal chess position and rules. Before moving, each side secretly selects
 * one pawn: that pawn can move and capture as a queen, but initially looks and
 * acts like a normal pawn to the opponent. A queen-only move, giving check, or
 * reaching the last rank reveals the queen. A move by the opponent that would
 * leave their own king in check from the hidden queen is rejected and reveals
 * the queen at its current square. If the hidden queen is captured while still
 * concealed, it is removed as a pawn. At game end, both secret identities are
 * revealed in the returned replay metadata and move previews.
 *
 * Castling, en passant, pawn double moves, check/checkmate, stalemate,
 * repetition, and insufficient material follow ordinary chess.
 */

import { Chess } from 'chess.js';

const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const QUEEN_DIRS = [...DIAG, ...ORTH];
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

function squareName(file, rank) {
  return String.fromCharCode(97 + file) + (rank + 1);
}

function parseSquare(square) {
  if (!/^[a-h][1-8]$/.test(square || '')) return null;
  return { file: square.charCodeAt(0) - 97, rank: square.charCodeAt(1) - 49 };
}

function cloneBoard(board) {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

export function parseFenBoard(fen) {
  const chess = new Chess(fen || START_FEN);
  return cloneBoard(chess.board());
}

export default class SecretQueenEngine {
  constructor(fen, options = {}) {
    this._chess = new Chess(fen || START_FEN);
    this._board = cloneBoard(this._chess.board());
    this._sideToMove = this._chess.turn();
    this._castling = this._parseCastling(this._chess.fen());
    this._enPassant = this._parseEnPassant(this._chess.fen());
    this._halfmove = this._parseNumber(this._chess.fen(), 4, 0);
    this._fullmove = this._parseNumber(this._chess.fen(), 5, 1);
    this._secret = {
      w: options.secretWhite || null,
      b: options.secretBlack || null,
    };
    this._revealed = {
      w: this._secret.w ? this._isRevealedSquare(this._secret.w) : false,
      b: this._secret.b ? this._isRevealedSquare(this._secret.b) : false,
    };
    this._chosen = { w: Boolean(this._secret.w), b: Boolean(this._secret.b) };
    this._revealedHistory = { w: [], b: [] };
    this._originalSecret = { w: this._secret.w, b: this._secret.b };
    this._capturedSecretSquares = { w: null, b: null };
    this._history = [];
    this._positionCounts = new Map();
    this._recordPosition();
  }

  _parseNumber(fen, index, fallback) {
    const value = Number(String(fen).split(' ')[index]);
    return Number.isFinite(value) ? value : fallback;
  }

  _parseCastling(fen) {
    const value = String(fen).split(' ')[2] || '-';
    return {
      w: { k: value.includes('K'), q: value.includes('Q') },
      b: { k: value.includes('k'), q: value.includes('q') },
    };
  }

  _parseEnPassant(fen) {
    const value = String(fen).split(' ')[3] || '-';
    return value === '-' ? null : value;
  }

  _isRevealedSquare(square) {
    const piece = this._pieceAt(square);
    return Boolean(piece && piece.type === 'q');
  }

  _pieceAt(square) {
    const coord = parseSquare(square);
    if (!coord) return null;
    const row = this._board[7 - coord.rank];
    return row ? row[coord.file] : null;
  }

  getPiece(square) {
    const piece = this._pieceAt(square);
    return piece ? { ...piece } : null;
  }

  _at(file, rank) {
    if (file < 0 || file > 7 || rank < 0 || rank > 7) return undefined;
    return this._board[7 - rank][file] || null;
  }

  _secretAt(color, square) {
    return this._secret[color] === square;
  }

  _isQueenLike(color, square) {
    const piece = this._pieceAt(square);
    if (!piece || piece.color !== color) return false;
    if (piece.type === 'q') return true;
    return piece.type === 'p' && this._secretAt(color, square);
  }

  _pawnTargets(file, rank, piece) {
    const out = [];
    const color = piece.color;
    const enemy = color === 'w' ? 'b' : 'w';
    const dir = color === 'w' ? 1 : -1;
    const startRank = color === 'w' ? 1 : 6;
    const oneRank = rank + dir;
    if (this._at(file, oneRank) === null) {
      out.push({ file, rank: oneRank, kind: 'pawn' });
      const twoRank = rank + 2 * dir;
      if (rank === startRank && this._at(file, twoRank) === null) {
        out.push({ file, rank: twoRank, kind: 'pawn' });
      }
    }
    for (const df of [-1, 1]) {
      const target = this._at(file + df, oneRank);
      if (target && target.color === enemy) {
        out.push({ file: file + df, rank: oneRank, kind: 'pawn' });
      }
    }
    // En passant is a genuine pawn capture, so it does not reveal the queen.
    if (this._enPassant) {
      const ep = parseSquare(this._enPassant);
      const capturedRank = color === 'w' ? 4 : 3;
      if (ep && ep.rank === oneRank && Math.abs(ep.file - file) === 1 && rank === capturedRank + (color === 'w' ? 0 : 0)) {
        const captured = this._at(ep.file, capturedRank);
        if (captured && captured.type === 'p' && captured.color === enemy) {
          out.push({ file: ep.file, rank: ep.rank, kind: 'en-passant' });
        }
      }
    }
    return out;
  }

  _pieceTargets(file, rank, piece) {
    const color = piece.color;
    const enemy = color === 'w' ? 'b' : 'w';
    const out = [];
    const addStep = (tf, tr) => {
      const target = this._at(tf, tr);
      if (target !== undefined && (!target || target.color === enemy)) {
        out.push({ file: tf, rank: tr, kind: 'piece' });
      }
    };
    if (piece.type === 'n') {
      for (const [df, dr] of KNIGHT) addStep(file + df, rank + dr);
    } else if (piece.type === 'k') {
      for (let df = -1; df <= 1; df++) {
        for (let dr = -1; dr <= 1; dr++) {
          if (df || dr) addStep(file + df, rank + dr);
        }
      }
    } else if (piece.type === 'b' || piece.type === 'r' || piece.type === 'q') {
      const dirs = piece.type === 'b' ? DIAG : piece.type === 'r' ? ORTH : QUEEN_DIRS;
      for (const [df, dr] of dirs) {
        for (let d = 1; d <= 7; d++) {
          const tf = file + df * d;
          const tr = rank + dr * d;
          const target = this._at(tf, tr);
          if (target === undefined) break;
          if (!target || target.color === enemy) out.push({ file: tf, rank: tr, kind: 'piece' });
          if (target) break;
        }
      }
    }
    return out;
  }

  _queenTargets(file, rank, color) {
    const enemy = color === 'w' ? 'b' : 'w';
    const out = [];
    for (const [df, dr] of QUEEN_DIRS) {
      for (let d = 1; d <= 7; d++) {
        const tf = file + df * d;
        const tr = rank + dr * d;
        const target = this._at(tf, tr);
        if (target === undefined) break;
        if (!target || target.color === enemy) out.push({ file: tf, rank: tr, kind: 'queen' });
        if (target) break;
      }
    }
    return out;
  }

  _rawTargets(file, rank, piece) {
    if (piece.type === 'p') {
      let targets = this._pawnTargets(file, rank, piece);
      if (this._secretAt(piece.color, squareName(file, rank))) {
        const seen = new Set(targets.map((t) => `${t.file},${t.rank}`));
        for (const target of this._queenTargets(file, rank, piece.color)) {
          const key = `${target.file},${target.rank}`;
          if (!seen.has(key)) {
            targets.push(target);
            seen.add(key);
          }
        }
      }
      return targets;
    }
    return this._pieceTargets(file, rank, piece);
  }

  _kingPos(color, board = this._board) {
    for (let row = 0; row < 8; row++) {
      for (let file = 0; file < 8; file++) {
        const piece = board[row][file];
        if (piece && piece.type === 'k' && piece.color === color) {
          return { file, rank: 7 - row };
        }
      }
    }
    return null;
  }

  _isAttacked(file, rank, byColor, board = this._board, secret = this._secret) {
    const savedBoard = this._board;
    const savedSecret = this._secret;
    this._board = board;
    this._secret = secret;
    try {
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const piece = this._at(f, r);
          if (!piece || piece.color !== byColor) continue;
          if (piece.type === 'p' && !this._secretAt(byColor, squareName(f, r))) {
            const dir = byColor === 'w' ? 1 : -1;
            if (Math.abs(file - f) === 1 && rank === r + dir) return true;
            continue;
          }
          const targets = piece.type === 'p'
            ? this._queenTargets(f, r, byColor)
            : this._pieceTargets(f, r, piece);
          if (targets.some((t) => t.file === file && t.rank === rank)) return true;
          // A hidden queen's ordinary pawn-capture squares are already in the
          // queen slide set, so no separate pawn attack pass is needed.
        }
      }
      return false;
    } finally {
      this._board = savedBoard;
      this._secret = savedSecret;
    }
  }

  _inCheck(color, board = this._board, secret = this._secret) {
    const king = this._kingPos(color, board);
    if (!king) return false;
    return this._isAttacked(king.file, king.rank, color === 'w' ? 'b' : 'w', board, secret);
  }

  inCheck() {
    return this._inCheck(this._sideToMove);
  }

  _wouldLeaveKingInCheck(board, secret, color) {
    return this._inCheck(color, board, secret);
  }

  _cloneState() {
    return {
      board: cloneBoard(this._board),
      sideToMove: this._sideToMove,
      castling: JSON.parse(JSON.stringify(this._castling)),
      enPassant: this._enPassant,
      halfmove: this._halfmove,
      fullmove: this._fullmove,
      secret: { ...this._secret },
      revealed: { ...this._revealed },
      chosen: { ...this._chosen },
      originalSecret: { ...this._originalSecret },
      capturedSecretSquares: { ...this._capturedSecretSquares },
      revealedHistory: JSON.parse(JSON.stringify(this._revealedHistory)),
    };
  }

  _restoreState(state) {
    this._board = cloneBoard(state.board);
    this._sideToMove = state.sideToMove;
    this._castling = JSON.parse(JSON.stringify(state.castling));
    this._enPassant = state.enPassant;
    this._halfmove = state.halfmove;
    this._fullmove = state.fullmove;
    this._secret = { ...state.secret };
    this._revealed = { ...state.revealed };
    this._chosen = { ...state.chosen };
    this._originalSecret = { ...state.originalSecret };
    this._capturedSecretSquares = { ...state.capturedSecretSquares };
    this._revealedHistory = JSON.parse(JSON.stringify(state.revealedHistory));
  }

  _applyToState(state, move) {
    const from = parseSquare(move.from);
    const to = parseSquare(move.to);
    const piece = state.board[7 - from.rank][from.file];
    const captured = move.enPassant
      ? state.board[7 - from.rank][to.file]
      : state.board[7 - to.rank][to.file];
    const placedType = move.promotion || piece.type;
    if (move.enPassant) state.board[7 - from.rank][to.file] = null;
    state.board[7 - from.rank][from.file] = null;
    state.board[7 - to.rank][to.file] = { type: placedType, color: piece.color, square: move.to };
    if (piece.type === 'k' && Math.abs(to.file - from.file) === 2) {
      const rankRow = 7 - from.rank;
      const rookFrom = to.file === 6 ? 7 : 0;
      const rookTo = to.file === 6 ? 5 : 3;
      state.board[rankRow][rookTo] = state.board[rankRow][rookFrom];
      if (state.board[rankRow][rookTo]) state.board[rankRow][rookTo].square = squareName(rookTo, from.rank);
      state.board[rankRow][rookFrom] = null;
    }
    const enemy = piece.color === 'w' ? 'b' : 'w';
    if (captured && captured.type === 'p' && state.secret[enemy] === (move.enPassant ? squareName(to.file, from.rank) : move.to)) {
      state.secret[enemy] = null;
      state.capturedSecretSquares[enemy] = move.enPassant ? squareName(to.file, from.rank) : move.to;
    }
    if (state.secret[piece.color] === move.from) {
      state.secret[piece.color] = move.promotion ? null : move.to;
    }
    state.sideToMove = piece.color === 'w' ? 'b' : 'w';
    return captured;
  }

  _simulate(move) {
    const state = this._cloneState();
    this._applyToState(state, move);
    return state;
  }

  _castlingMoves(color) {
    const rank = color === 'w' ? 0 : 7;
    const enemy = color === 'w' ? 'b' : 'w';
    const roi = this._at(4, rank);
    if (!roi || roi.type !== 'k' || roi.color !== color) return [];
    if (this._inCheck(color)) return [];
    const out = [];
    const rights = this._castling[color];
    const trySide = (side, rookFile, emptyFiles, passFiles, targetFile) => {
      if (!rights[side]) return;
      const rook = this._at(rookFile, rank);
      if (!rook || rook.type !== 'r' || rook.color !== color) return;
      if (!emptyFiles.every((f) => this._at(f, rank) === null)) return;
      if (passFiles.some((f) => this._isAttacked(f, rank, enemy))) return;
      out.push({
        from: squareName(4, rank),
        to: squareName(targetFile, rank),
        piece: 'k',
        captured: null,
        promotion: null,
        secretQueenMove: false,
        castling: side === 'k' ? 'kingside' : 'queenside',
        kind: 'castling',
      });
    };
    trySide('k', 7, [5, 6], [5, 6], 6);
    trySide('q', 0, [1, 2, 3], [3, 2], 2);
    return out;
  }

  _moveObject(from, toCoord, piece, targetKind, mobility = null) {
    const to = squareName(toCoord.file, toCoord.rank);
    const fromCoord = parseSquare(from);
    const victim = targetKind === 'en-passant'
      ? this._at(toCoord.file, fromCoord.rank)
      : this._at(toCoord.file, toCoord.rank);
    const isSecret = piece.type === 'p' && this._secretAt(piece.color, from);
    const isPromotionRank = piece.type === 'p' && toCoord.rank === (piece.color === 'w' ? 7 : 0);
    const promotion = isPromotionRank ? 'q' : null;
    const move = {
      from,
      to,
      piece: piece.type,
      captured: victim ? victim.type : null,
      capturedSecret: Boolean(victim && victim.type === 'p' && this._secretAt(victim.color, victim.square)),
      promotion,
      secretQueenMove: Boolean(isSecret && targetKind === 'queen'),
      secretQueenPiece: isSecret,
      enPassant: targetKind === 'en-passant',
      kind: targetKind,
    };
    move.uci = move.from + move.to + (promotion ? 'q' : '');
    move.san = mobility ? this._sanForMove(move, mobility) : '';
    return move;
  }

  _sanForMove(move, mobility = null) {
    if (move.castling === 'kingside') return 'O-O';
    if (move.castling === 'queenside') return 'O-O-O';
    const pieceChar = move.piece === 'p' ? '' : move.piece.toUpperCase();
    const capture = move.captured ? 'x' : '';
    const promo = move.promotion ? `=${move.promotion.toUpperCase()}` : '';
    let base = '';
    if (move.piece === 'p') {
      base = (move.captured ? move.from[0] + 'x' + move.to : move.to) + promo;
    } else {
      // Disambiguation is computed from mobility computed without SANs.
      const rivals = (mobility || []).filter((m) => m.piece === move.piece && m.to === move.to && m.from !== move.from);
      let dis = '';
      if (rivals.length) {
        const sameFile = rivals.some((m) => m.from[0] === move.from[0]);
        const sameRank = rivals.some((m) => m.from[1] === move.from[1]);
        if (!sameFile) dis = move.from[0];
        else if (!sameRank) dis = move.from[1];
        else dis = move.from;
      }
      base = pieceChar + dis + capture + move.to;
    }
    // SAN collision guard: if a secret-queen move would produce the same
    // SAN as a different move (e.g. pawn "e4" vs secret queen "e4"), the
    // secret-queen move is written in UCI so the public move list stays
    // unambiguous and playable.
    if (move.secretQueenPiece && mobility) {
      const collisions = mobility.filter((m) => m !== move && m.san === base);
      if (collisions.length) return move.uci;
    }
    // Check/checkmate suffix is added when the move is committed/exposed.
    return base;
  }

  _pseudoMoves(color) {
    const raw = [];
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const piece = this._at(f, r);
        if (!piece || piece.color !== color) continue;
        const from = squareName(f, r);
        for (const target of this._rawTargets(f, r, piece)) {
          const victim = target.kind === 'en-passant' ? this._at(target.file, r) : this._at(target.file, target.rank);
          if (victim && victim.type === 'k') continue;
          const move = this._moveObject(from, target, piece, target.kind, null);
          raw.push(move);
        }
        if (piece.type === 'k') raw.push(...this._castlingMoves(color));
      }
    }
    for (const move of raw) move.san = this._sanForMove(move, raw);
    return raw;
  }

  _legalMoves() {
    const pseudo = this._pseudoMoves(this._sideToMove);
    const legal = [];
    for (const move of pseudo) {
      const state = this._simulate(move);
      if (!this._isHiddenTrapState(state, this._sideToMove)) legal.push(move);
    }
    return legal;
  }

  // True when `state` (after `mover` played) leaves mover's king in check
  // specifically from the enemy's still-hidden secret queen along a line.
  _isHiddenTrapState(state, mover) {
    const enemy = mover === 'w' ? 'b' : 'w';
    const enemySecretSquare = state.secret[enemy];
    if (!enemySecretSquare || this._revealed[enemy]) return false;
    if (!this._wouldLeaveKingInCheck(state.board, state.secret, mover)) return false;
    const ep = parseSquare(enemySecretSquare);
    const piece = state.board[7 - ep.rank][ep.file];
    if (!piece || piece.type !== 'p' || piece.color !== enemy) return false;
    const withoutSecret = { ...state.secret, [enemy]: null };
    return !this._inCheck(mover, state.board, withoutSecret);
  }

  moves(options = {}) {
    if (this._pendingChoiceColor()) return options && options.verbose ? [] : [];
    if (this._gameOverByRules()) return options && options.verbose ? [] : [];
    const legal = this._legalMoves();
    if (options && options.verbose) return legal;
    return legal.map((m) => m.san);
  }

  _gameOverByRules() {
    if (this._pendingChoiceColor()) return false;
    if (this._positionCounts.get(this._positionKey()) >= 3) return true;
    if (this._halfmove >= 100) return true;
    if (this._isInsufficientMaterial()) return true;
    return false;
  }

  legalTargetSquares(square) {
    if (this._pendingChoiceColor() || this.isGameOver()) return [];
    return this.moves({ verbose: true }).filter((m) => m.from === square).map((m) => m.to);
  }

  _pendingChoiceColor() {
    if (!this._chosen.w) return 'w';
    if (!this._chosen.b) return 'b';
    return null;
  }

  pendingChoiceFor(viewerColor) {
    const pending = this._pendingChoiceColor();
    return pending === viewerColor ? pending : null;
  }

  chooseSecret(color, square) {
    if (this._chosen[color]) return false;
    const coord = parseSquare(square);
    if (!coord) return false;
    const piece = this._at(coord.file, coord.rank);
    if (!piece || piece.type !== 'p' || piece.color !== color) return false;
    this._secret[color] = square;
    this._originalSecret[color] = square;
    this._chosen[color] = true;
    this._revealed[color] = false;
    return true;
  }

  _fenForBoard(board, sideToMove, castling, enPassant, halfmove, fullmove) {
    const rows = [];
    const boardRows = board || this._board;
    // this._board is already rank8-first, matching FEN.
    for (let r = 0; r < 8; r++) {
      let row = '';
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const piece = boardRows[r][f];
        if (!piece) { empty++; continue; }
        if (empty) { row += String(empty); empty = 0; }
        row += piece.color === 'w' ? piece.type.toUpperCase() : piece.type;
      }
      if (empty) row += String(empty);
      rows.push(row);
    }
    let cast = '';
    const c = castling || this._castling;
    if (c.w.k) cast += 'K';
    if (c.w.q) cast += 'Q';
    if (c.b.k) cast += 'k';
    if (c.b.q) cast += 'q';
    return `${rows.join('/')} ${sideToMove || this._sideToMove} ${cast || '-'} ${enPassant || '-'} ${halfmove ?? this._halfmove} ${fullmove ?? this._fullmove}`;
  }

  fen() {
    return this._fenForBoard(this._board, this._sideToMove, this._castling, this._enPassant, this._halfmove, this._fullmove);
  }

  board() {
    return cloneBoard(this._board);
  }

  // Board as the player should see it. Crucially, the viewer's OWN hidden
  // queen stays a pawn on the public board (the UI adds a private "sh"
  // badge from variantState). A queen glyph appears only after that side's
  // queen has been revealed, or for the opponent once revealed/at game end.
  publicBoard(viewerColor) {
    const over = this.isGameOver();
    return this._board.map((row) => row.map((cell) => {
      if (!cell) return null;
      const copy = { ...cell };
      if (copy.type === 'p' && this._secretAt(copy.color, copy.square)) {
        const revealedToViewer = this._revealed[copy.color] || over;
        if (revealedToViewer) copy.type = 'q';
      }
      return copy;
    }));
  }

  turn() {
    return this._sideToMove;
  }

  _positionKey() {
    return this.fen().split(' ').slice(0, 4).join(' ');
  }

  _recordPosition() {
    const key = this._positionKey();
    this._positionCounts.set(key, (this._positionCounts.get(key) || 0) + 1);
  }

  _isInsufficientMaterial() {
    const pieces = [];
    for (const row of this._board) {
      for (const piece of row) {
        if (piece && piece.type !== 'k') pieces.push(piece);
      }
    }
    if (!pieces.length) return true;
    if (pieces.length === 1) return ['b', 'n'].includes(pieces[0].type);
    if (pieces.length === 2 && pieces.every((p) => p.type === 'b')) {
      const squareColor = (p) => {
        const c = parseSquare(p.square);
        return (c.file + c.rank) % 2;
      };
      return squareColor(pieces[0]) === squareColor(pieces[1]);
    }
    return false;
  }

  isGameOver() {
    if (this._pendingChoiceColor()) return false;
    if (this._gameOverByRules()) return true;
    return this._legalMoves().length === 0;
  }

  gameOverReason() {
    if (!this.isGameOver()) return null;
    const legal = this._legalMoves();
    if (legal.length === 0) return this._inCheck(this._sideToMove) ? 'checkmate' : 'stalemate';
    if (this._positionCounts.get(this._positionKey()) >= 3) return 'threefold-repetition';
    if (this._halfmove >= 100) return 'fifty-move';
    if (this._isInsufficientMaterial()) return 'insufficient-material';
    return 'game-over';
  }

  isCheckmate() { return this.gameOverReason() === 'checkmate'; }
  isStalemate() { return this.gameOverReason() === 'stalemate'; }
  isThreefoldRepetition() { return this._positionCounts.get(this._positionKey()) >= 3; }
  isInsufficientMaterial() { return this._isInsufficientMaterial(); }
  winner() {
    const reason = this.gameOverReason();
    if (reason === 'checkmate') return this._sideToMove === 'w' ? 'b' : 'w';
    return null;
  }

  _updateCastling(move, piece, captured) {
    const rights = this._castling;
    if (piece.type === 'k') {
      rights[piece.color].k = false;
      rights[piece.color].q = false;
    }
    if (piece.type === 'r') {
      if (move.from === 'h1') rights.w.k = false;
      if (move.from === 'a1') rights.w.q = false;
      if (move.from === 'h8') rights.b.k = false;
      if (move.from === 'a8') rights.b.q = false;
    }
    if (captured && captured.type === 'r') {
      if (move.to === 'h1') rights.w.k = false;
      if (move.to === 'a1') rights.w.q = false;
      if (move.to === 'h8') rights.b.k = false;
      if (move.to === 'a8') rights.b.q = false;
    }
  }

  _reveal(color, square, reason, atPly) {
    if (!square || this._revealed[color]) return;
    this._revealed[color] = true;
    this._revealedHistory[color].push({ square, reason, ply: atPly ?? this._history.length });
  }

  move(san) {
    if (this._pendingChoiceColor() || this.isGameOver()) return null;
    if (san === null) return null;
    const legal = this.moves({ verbose: true });
    let candidate = legal.find((m) => m.san === san)
      || legal.find((m) => m.uci === san)
      || legal.find((m) => (m.san + (m.san.endsWith('+') || m.san.endsWith('#') ? '' : '+')) === san)
      || legal.find((m) => m.san.replace(/[+#]$/, '') === String(san).replace(/[+#]$/, ''));
    if (!candidate) return null;

    const mover = this._sideToMove;
    const enemy = mover === 'w' ? 'b' : 'w';
    const fromCoord = parseSquare(candidate.from);
    const toCoord = parseSquare(candidate.to);
    const piece = this._at(fromCoord.file, fromCoord.rank);
    const capturedPiece = candidate.enPassant ? this._at(toCoord.file, fromCoord.rank) : this._at(toCoord.file, toCoord.rank);
    const wasSecretMover = piece.type === 'p' && this._secretAt(mover, candidate.from);
    const capturedWasSecret = Boolean(capturedPiece && capturedPiece.type === 'p' && this._secretAt(enemy, capturedPiece.square));
    const captureSquare = candidate.enPassant ? squareName(toCoord.file, fromCoord.rank) : candidate.to;

    this._updateCastling(candidate, piece, capturedPiece);
    // Captured secret belongs to enemy: remove identity before applying our secret move.
    if (capturedWasSecret) {
      this._secret[enemy] = null;
      this._capturedSecretSquares[enemy] = captureSquare;
    }
    if (candidate.enPassant && capturedPiece) {
      this._board[7 - fromCoord.rank][toCoord.file] = null;
    }
    this._board[7 - fromCoord.rank][fromCoord.file] = null;
    const placedType = candidate.promotion ? 'q' : piece.type;
    this._board[7 - toCoord.rank][toCoord.file] = { type: placedType, color: mover, square: candidate.to };
    if (wasSecretMover) this._secret[mover] = candidate.promotion ? null : candidate.to;

    if (candidate.castling) {
      const rankRow = 7 - fromCoord.rank;
      const rookFrom = candidate.castling === 'kingside' ? 7 : 0;
      const rookTo = candidate.castling === 'kingside' ? 5 : 3;
      const rook = this._board[rankRow][rookFrom];
      this._board[rankRow][rookTo] = rook ? { ...rook, square: squareName(rookTo, fromCoord.rank) } : null;
      this._board[rankRow][rookFrom] = null;
    }

    const isDoublePush = piece.type === 'p' && Math.abs(toCoord.rank - fromCoord.rank) === 2;
    this._enPassant = isDoublePush ? squareName(fromCoord.file, (fromCoord.rank + toCoord.rank) / 2) : null;
    this._halfmove = piece.type === 'p' || capturedPiece ? 0 : this._halfmove + 1;
    if (mover === 'b') this._fullmove++;
    this._sideToMove = enemy;

    const givesCheck = this._inCheck(enemy);
    const replyMoves = this.moves({ verbose: true });
    const isMate = givesCheck && replyMoves.length === 0;
    let finalSan = candidate.san;
    if (!/[+#]$/.test(finalSan)) finalSan += isMate ? '#' : givesCheck ? '+' : '';

    const revealedNow = [];
    if (wasSecretMover && candidate.secretQueenMove) {
      this._reveal(mover, candidate.to, 'queen-move', this._history.length);
      revealedNow.push({ color: mover, square: candidate.to, reason: 'queen-move' });
    }
    if (wasSecretMover && givesCheck && !this._revealed[mover]) {
      this._reveal(mover, candidate.to, 'check', this._history.length);
      revealedNow.push({ color: mover, square: candidate.to, reason: 'check' });
    }
    if (candidate.promotion && wasSecretMover && !this._revealed[mover]) {
      this._reveal(mover, candidate.to, 'promotion-rank', this._history.length);
      revealedNow.push({ color: mover, square: candidate.to, reason: 'promotion-rank' });
    }

    const result = {
      ...candidate,
      san: finalSan,
      captured: capturedPiece ? capturedPiece.type : null,
      capturedSquare: capturedPiece ? captureSquare : null,
      capturedSecret: capturedWasSecret,
      secretRevealed: revealedNow.length > 0,
      revealedNow,
      givesCheck,
    };
    this._history.push(result);
    this._recordPosition();
    return result;
  }

  /**
   * Attempt a non-secret move. If the resulting position would leave the
   * mover's king in check from the enemy's hidden queen, the move is rejected
   * and that queen is revealed (Endgame.ai rule 3). Returns a result object
   * describing the rejection/reveal, or null if the move was otherwise legal
   * and has been applied.
   */
  attemptMove(san) {
    if (this._pendingChoiceColor() || this.isGameOver()) return null;
    const mover = this._sideToMove;
    const enemy = mover === 'w' ? 'b' : 'w';
    // Search pseudo-legal moves too: a trap move is illegal only because of
    // the hidden queen, so it won't appear in _legalMoves().
    const pseudo = this._pseudoMoves(mover);
    const candidate = pseudo.find((m) => m.san === san) || pseudo.find((m) => m.uci === san)
      || pseudo.find((m) => m.san.replace(/[+#]$/, '') === String(san).replace(/[+#]$/, ''));
    if (!candidate) return null;
    const state = this._simulate(candidate);
    if (this._isHiddenTrapState(state, mover)) {
      const enemySecretSquare = state.secret[enemy] || this._secret[enemy];
      this._reveal(enemy, enemySecretSquare, 'king-walked-into-check', this._history.length);
      return {
        rejected: true,
        reason: 'move-would-leave-king-in-check-from-hidden-queen',
        revealedNow: [{ color: enemy, square: enemySecretSquare, reason: 'king-walked-into-check' }],
        move: candidate,
      };
    }
    // Genuinely legal (verified against king safety by the simulation above
    // minus the hidden-queen trap): apply through the normal path.
    return this.move(candidate.san);
  }

  undo() {
    const last = this._history.pop();
    if (!last) return null;
    // Rebuild from scratch by replaying history (small games; correctness over speed).
    const savedSecret = { ...this._secret };
    const savedChosen = { ...this._chosen };
    const replay = new SecretQueenEngine(undefined, {
      secretWhite: savedSecret.w,
      secretBlack: savedSecret.b,
    });
    replay._chosen = { ...savedChosen };
    for (const entry of this._history) {
      const applied = replay.move(entry.san);
      if (!applied) break;
    }
    this._board = replay._board;
    this._sideToMove = replay._sideToMove;
    this._castling = replay._castling;
    this._enPassant = replay._enPassant;
    this._halfmove = replay._halfmove;
    this._fullmove = replay._fullmove;
    this._secret = replay._secret;
    this._revealed = replay._revealed;
    this._revealedHistory = replay._revealedHistory;
    this._originalSecret = replay._originalSecret;
    this._capturedSecretSquares = replay._capturedSecretSquares;
    this._history = replay._history;
    this._positionCounts = replay._positionCounts;
    return last;
  }

  history(options = {}) {
    if (options && options.verbose) {
      return this._history.map((m) => ({ ...m }));
    }
    return this._history.map((m) => m.san);
  }

  pgn() {
    const parts = [];
    for (let i = 0; i < this._history.length; i += 2) {
      const num = i / 2 + 1;
      const w = this._history[i] ? this._history[i].san : '';
      const b = this._history[i + 1] ? this._history[i + 1].san : '';
      parts.push(`${num}. ${w}${b ? ' ' + b : ''}`);
    }
    if (this.isGameOver()) {
      const reason = this.gameOverReason();
      if (reason === 'checkmate') parts.push(this._sideToMove === 'w' ? '0-1' : '1-0');
      else parts.push('1/2-1/2');
    }
    return parts.join(' ');
  }

  moveCount() {
    return this._history.length;
  }

  serialize() {
    return {
      fen: this.fen(),
      secret: { ...this._secret },
      originalSecret: { ...this._originalSecret },
      capturedSecretSquares: { ...this._capturedSecretSquares },
      revealed: { ...this._revealed },
      chosen: { ...this._chosen },
      revealedHistory: JSON.parse(JSON.stringify(this._revealedHistory)),
      history: this.history({ verbose: true }),
    };
  }

  restore(state) {
    if (!state || !state.fen) return false;
    const fresh = new SecretQueenEngine(state.fen, {
      secretWhite: state.secret?.w || null,
      secretBlack: state.secret?.b || null,
    });
    this._chess = fresh._chess;
    this._board = fresh._board;
    this._sideToMove = fresh._sideToMove;
    this._castling = fresh._castling;
    this._enPassant = fresh._enPassant;
    this._halfmove = fresh._halfmove;
    this._fullmove = fresh._fullmove;
    this._secret = { ...(state.secret || fresh._secret) };
    this._originalSecret = { ...(state.originalSecret || fresh._originalSecret) };
    this._capturedSecretSquares = { ...(state.capturedSecretSquares || { w: null, b: null }) };
    this._revealed = { ...(state.revealed || fresh._revealed) };
    this._chosen = { ...(state.chosen || fresh._chosen) };
    this._revealedHistory = state.revealedHistory ? JSON.parse(JSON.stringify(state.revealedHistory)) : fresh._revealedHistory;
    this._history = Array.isArray(state.history) ? state.history.map((m) => ({ ...m })) : [];
    this._positionCounts = fresh._positionCounts;
    return true;
  }

  reset() {
    const fresh = new SecretQueenEngine();
    this._chess = fresh._chess;
    this._board = fresh._board;
    this._sideToMove = fresh._sideToMove;
    this._castling = fresh._castling;
    this._enPassant = fresh._enPassant;
    this._halfmove = fresh._halfmove;
    this._fullmove = fresh._fullmove;
    this._secret = fresh._secret;
    this._revealed = fresh._revealed;
    this._chosen = fresh._chosen;
    this._revealedHistory = fresh._revealedHistory;
    this._originalSecret = fresh._originalSecret;
    this._capturedSecretSquares = fresh._capturedSecretSquares;
    this._history = [];
    this._positionCounts = fresh._positionCounts;
  }

  load(fen) {
    try {
      const fresh = new SecretQueenEngine(fen);
      this._chess = fresh._chess;
      this._board = fresh._board;
      this._sideToMove = fresh._sideToMove;
      this._castling = fresh._castling;
      this._enPassant = fresh._enPassant;
      this._halfmove = fresh._halfmove;
      this._fullmove = fresh._fullmove;
      this._secret = fresh._secret;
      this._revealed = fresh._revealed;
      this._chosen = fresh._chosen;
      this._revealedHistory = fresh._revealedHistory;
      this._originalSecret = fresh._originalSecret;
      this._capturedSecretSquares = fresh._capturedSecretSquares;
      this._history = [];
      this._positionCounts = fresh._positionCounts;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Public variant state. Secrets are only exposed for the player's own side
   * through `mySecretSquare`; the opponent's pending/hidden identity is never
   * included while the game is live. At game end both identities are exposed
   * for the replay, as Endgame.ai does.
   */
  variantState(viewerColor = null) {
    const over = this.isGameOver();
    const viewerForPending = viewerColor || this._sideToMove;
    const pending = this.pendingChoiceFor(viewerForPending);
    const viewer = viewerColor || this._sideToMove;
    const mySecret = this._secret[viewer] || null;
    const opponent = viewer === 'w' ? 'b' : 'w';
    const base = {
      variant: 'secret-queen',
      phase: pending ? 'choose-secret' : over ? 'finished' : 'playing',
      pendingChoiceColor: pending,
      color: this._sideToMove,
      viewerColor: viewer,
      message: '',
      mySecretSquare: pending === viewer ? null : mySecret,
      mySecretRevealed: Boolean(this._revealed[viewer]),
      opponentSecretRevealed: Boolean(this._revealed[opponent]),
      revealedSquares: {
        w: this._revealed.w ? this._secret.w || this._revealedHistory.w[this._revealedHistory.w.length - 1]?.square || null : null,
        b: this._revealed.b ? this._secret.b || this._revealedHistory.b[this._revealedHistory.b.length - 1]?.square || null : null,
      },
      opponentSecretSquare: over ? (this._secret[opponent] || this._capturedSecretSquares[opponent] || this._originalSecret[opponent]) : null,
      winner: this.winner(),
      gameOverReason: this.gameOverReason(),
    };
    if (pending) {
      base.message = pending === viewer
        ? 'Choose one of your pawns secretly. It will move like a queen, but your opponent will not know which one it is.'
        : 'Your opponent is secretly choosing a pawn.';
    } else if (over) {
      base.message = 'Game over. Both secret queens are revealed below and in the replay.';
    } else if (this._sideToMove === viewer) {
      base.message = this._revealed[viewer]
        ? 'Your queen has been revealed. It now plays openly as a queen.'
        : 'Your secret queen is still hidden. Normal pawn moves keep it secret; queen-only moves or check reveal it.';
    } else {
      base.message = 'Your opponent is thinking. One of their pawns may secretly move like a queen.';
    }
    return base;
  }

  /** Full replay data for the game-over screen: original secret squares plus per-move visibility. */
  replayData() {
    return {
      variant: 'secret-queen',
      secretQueenSquares: {
        w: this._secret.w || this._capturedSecretSquares.w || this._originalSecret.w,
        b: this._secret.b || this._capturedSecretSquares.b || this._originalSecret.b,
      },
      revealedHistory: JSON.parse(JSON.stringify(this._revealedHistory)),
      moves: this._history.map((m, index) => ({
        ply: index,
        san: m.san,
        from: m.from,
        to: m.to,
        color: m.color || (index % 2 === 0 ? 'w' : 'b'),
        piece: m.piece,
        captured: m.captured || null,
        capturedSecret: Boolean(m.capturedSecret),
        secretQueenMove: Boolean(m.secretQueenMove),
        secretRevealed: Boolean(m.secretRevealed),
      })),
    };
  }

  uciToSan(uci) {
    if (!uci || uci.length < 4) return null;
    const move = this.moves({ verbose: true }).find((m) => m.uci === uci);
    return move ? move.san : null;
  }
}
