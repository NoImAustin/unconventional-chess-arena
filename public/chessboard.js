// Chessboard — renders an 8x8 board using the cburnett piece set (SVG, /pieces/).
// See public/pieces/CREDITS.txt + LICENSE.txt. Unicode glyphs are the fallback
// if an image fails to load. Empty squares render nothing (no broken icons).

// Piece types that have image files: /pieces/{w|b}{K|Q|R|B|N|P}.svg (cburnett set)
const PIECE_IMG_TYPES = new Set(['k', 'q', 'r', 'b', 'n', 'p']);

// Queens use the FILLED glyph for both colours (coloured by CSS class w/b),
// so they match the filled sprite pieces in size and weight.
const UNICODE = {
  w: { k: '♔', q: '♛', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

class Chessboard {
  constructor(containerId, options = {}) {
    this.container = document.getElementById(containerId);
    this.onSquareClick = options.onSquareClick || (() => {});
    // Drag support (optional): canDrag(squareId)->bool, onDragStart(squareId), onDrop(from,to)
    this._canDrag = options.canDrag || (() => false);
    this._onDragStart = options.onDragStart || (() => {});
    this._onDrop = options.onDrop || (() => {});
    this._onDragCancel = options.onDragCancel || null;
    this._onPremoveCancel = options.onPremoveCancel || null;
    this._drag = null; // {from, startX, startY, dragging, ghost}
    this._privateMarkedSquare = null; // Secret Queen: viewer's own hidden queen (private "sh" badge)
    this._suppressClick = false;
    this.flip = options.orientation === 'black';
    this.selectedSquare = null;
    this.legalTargets = new Set();
    this._premove = null; // {from, to} queued move shown in red
    this.lastMove = null; // {from, to}
    this.board = [];
    this.squares = new Map(); // squareId -> {el, imgEl, charEl}
    this._build();
  }

  _build() {
    if (!this.container) return;
    this.container.innerHTML = '';
    this.container.className = 'chessboard';

    // display order: top-left to bottom-right as seen by the player
    for (let dr = 0; dr < 8; dr++) {
      for (let df = 0; df < 8; df++) {
        const f = this.flip ? 7 - df : df;          // logical file 0-7 (a=0)
        // logical rank index (0 = rank 1). White orientation: rank 8 at top.
        const r = this.flip ? dr : 7 - dr;
        const squareId = String.fromCharCode(97 + f) + (r + 1);
        const isLight = (f + r) % 2 === 1;

        const el = document.createElement('div');
        el.className = 'cb-square ' + (isLight ? 'light' : 'dark');
        el.dataset.square = squareId;
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', 'square ' + squareId);

        // coordinate labels (lichess-style, on edge squares only)
        if (df === 0) {
          const rankLabel = document.createElement('span');
          rankLabel.className = 'cb-coord cb-coord-rank' + (isLight ? ' on-light' : ' on-dark');
          rankLabel.textContent = String(r + 1);
          el.appendChild(rankLabel);
        }
        if (dr === 7) {
          const fileLabel = document.createElement('span');
          fileLabel.className = 'cb-coord cb-coord-file' + (isLight ? ' on-light' : ' on-dark');
          fileLabel.textContent = String.fromCharCode(97 + f);
          el.appendChild(fileLabel);
        }

        const charEl = document.createElement('span');
        charEl.className = 'cb-piece-char';
        el.appendChild(charEl);

        const markerEl = document.createElement('span');
        markerEl.className = 'cb-secret-marker';
        markerEl.textContent = 'sh';
        markerEl.setAttribute('aria-hidden', 'true');
        markerEl.style.display = 'none';
        el.appendChild(markerEl);

        const imgEl = document.createElement('img');
        imgEl.className = 'cb-piece-img';
        imgEl.alt = '';
        imgEl.draggable = false;
        imgEl.style.display = 'none';
        imgEl.addEventListener('error', () => {
          imgEl.style.display = 'none';
          charEl.style.display = 'flex';
        });
        el.appendChild(imgEl);

        el.addEventListener('click', () => {
          if (this._suppressClick) { this._suppressClick = false; return; }
          this.onSquareClick(squareId);
        });
        el.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          if (this._onPremoveCancel) {
            try { this._onPremoveCancel(); } catch {}
          }
        });
        el.addEventListener('pointerdown', (e) => this._onPointerDown(e, squareId));
        this.container.appendChild(el);
        this.squares.set(squareId, { el, imgEl, charEl, markerEl });
      }
    }
  }

  // ---- Drag & drop (pointer events; click-to-move still works below threshold) ----
  _onPointerDown(e, squareId) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    let draggable = false;
    try { draggable = !!this._canDrag(squareId); } catch { draggable = false; }
    if (!draggable) return;
    // Never let a previous ghost survive into a new drag
    this.cancelDrag();
    // Capture the pointer so pointerup is delivered even off-window
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    this._drag = { from: squareId, startX: e.clientX, startY: e.clientY, dragging: false, ghost: null, pointerId: e.pointerId };
    const d = this._drag;
    d._move = (ev) => this._onPointerMove(ev);
    d._up = (ev) => this._onPointerUp(ev);
    d._cancel = () => this.cancelDrag();
    d._key = (ev) => { if (ev.key === 'Escape') this.cancelDrag(); };
    // Right-click while holding a piece: put it back down (cancel the drag).
    // With no active drag in progress, right-click cancels a queued premove.
    d._ctx = (ev) => {
      ev.preventDefault();
      this._suppressClick = true;
      setTimeout(() => { this._suppressClick = false; }, 350);
      this.cancelDrag();
      if (this._onPremoveCancel) {
        try { this._onPremoveCancel(); } catch {}
      }
    };
    window.addEventListener('pointermove', d._move);
    window.addEventListener('pointerup', d._up);
    window.addEventListener('pointercancel', d._up);
    window.addEventListener('blur', d._cancel);
    window.addEventListener('keydown', d._key);
    window.addEventListener('contextmenu', d._ctx);
  }

  // Remove any drag ghost + listeners. Safe to call anytime (navigation, destroy).
  cancelDrag() {
    const d = this._drag;
    this._drag = null;
    const wasDragging = !!(d && d.dragging);
    if (d) {
      if (d._move) window.removeEventListener('pointermove', d._move);
      if (d._up) { window.removeEventListener('pointerup', d._up); window.removeEventListener('pointercancel', d._up); }
      if (d._cancel) window.removeEventListener('blur', d._cancel);
      if (d._key) window.removeEventListener('keydown', d._key);
      if (d._ctx) window.removeEventListener('contextmenu', d._ctx);
      if (d.rafId) cancelAnimationFrame(d.rafId);
      if (d.ghost) d.ghost.remove();
    }
    // Self-heal: sweep any stray ghost elements left in the DOM
    document.querySelectorAll('.cb-drag-ghost-img, .cb-drag-ghost-char').forEach((el) => el.remove());
    // Let the app clear its selection when an active drag is cancelled
    // (right-click / Esc / blur / navigation) so the piece is simply put back.
    // Suppressed on a successful drop: onDrop owns the state transition.
    if (wasDragging && this._onDragCancel && !this._suppressDragCancel) {
      try { this._onDragCancel(); } catch {}
    }
    this._suppressDragCancel = false;
  }

  _onPointerMove(e) {
    const d = this._drag;
    if (!d) return;
    // Right mouse button held during drag -> put the piece back
    if ((e.buttons & 2) && d.dragging) {
      this._suppressClick = true;
      setTimeout(() => { this._suppressClick = false; }, 350);
      this.cancelDrag();
      return;
    }
    if (!d.dragging) {
      const dx = e.clientX - d.startX, dy = e.clientY - d.startY;
      if (Math.hypot(dx, dy) < 6) return;
      d.dragging = true;
      try { this._onDragStart(d.from); } catch {}
      d.ghost = this._makeGhost(d.from);
      if (d.ghost) document.body.appendChild(d.ghost);
      d.size = d.ghost ? (parseFloat(d.ghost.style.width) || d.ghost.offsetWidth || 64) : 64;
      // Ghost starts at the cursor and then eases after it (trailing, not locked)
      d.tx = e.clientX; d.ty = e.clientY;
      d.cx = e.clientX; d.cy = e.clientY;
      this._startDragAnim();
    }
    d.tx = e.clientX;
    d.ty = e.clientY;
    e.preventDefault();
  }

  // Smooth trailing animation for the drag ghost (lerp toward the pointer)
  _startDragAnim() {
    const step = () => {
      const d = this._drag;
      if (!d || !d.dragging || !d.ghost) return;
      d.cx += (d.tx - d.cx) * 0.5;
      d.cy += (d.ty - d.cy) * 0.5;
      if (Math.abs(d.tx - d.cx) < 0.5) d.cx = d.tx;
      if (Math.abs(d.ty - d.cy) < 0.5) d.cy = d.ty;
      const size = d.size || 64;
      d.ghost.style.left = `${d.cx - size / 2}px`;
      d.ghost.style.top = `${d.cy - size / 2}px`;
      d.rafId = requestAnimationFrame(step);
    };
    this._drag.rafId = requestAnimationFrame(step);
  }

  _onPointerUp(e) {
    const d = this._drag;
    if (!d) return;
    const from = d.from;
    const wasDragging = d.dragging;
    if (!wasDragging) { this.cancelDrag(); return; } // plain click: click handler will run
    // Compute the drop target BEFORE cleaning up: cancelDrag() fires the
    // app's onDragCancel, which clears selection/premove plotting state
    // that onDrop needs (e.g. premove targets during the opponent's turn).
    const elAt = document.elementFromPoint(e.clientX, e.clientY);
    const targetEl = elAt && elAt.closest ? elAt.closest('.cb-square') : null;
    const to = targetEl ? targetEl.dataset.square : null;
    const suppressDragCancel = !!this._onDrop;
    this._suppressDragCancel = suppressDragCancel;
    this.cancelDrag();
    this._suppressClick = true;
    setTimeout(() => { this._suppressClick = false; }, 350);
    if (to && to !== from) {
      try { this._onDrop(from, to); } catch {}
    } else if (to && to === from && this._onDrop) {
      try { this._onDrop(from, to); } catch {}
    }
  }

  _makeGhost(squareId) {
    const entry = this.squares.get(squareId);
    if (!entry) return null;
    const rect = entry.el.getBoundingClientRect();
    const piece = this._pieceAt(squareId);
    let ghost;
    if (entry.imgEl.style.display !== 'none' && entry.imgEl.getAttribute('src')) {
      ghost = entry.imgEl.cloneNode();
      ghost.className = 'cb-drag-ghost-img';
    } else {
      ghost = entry.charEl.cloneNode();
      ghost.className = 'cb-drag-ghost-char ' + (piece ? piece.color : '');
      ghost.style.fontSize = `${Math.round(rect.width * 0.72)}px`;
      ghost.textContent = entry.charEl.textContent;
    }
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    ghost.style.left = '0px';
    ghost.style.top = '0px';
    return ghost;
  }

  setBoard(board8x8) {
    // board8x8 from chess.js: [rank8 ... rank1][file a...h], cells {type,color,square} | null
    this.board = board8x8 || [];
    this._render();
  }

  setSelection(squareId, targets = []) {
    this.selectedSquare = squareId;
    this.legalTargets = new Set(targets);
    this._render();
  }

  clearSelection() {
    this.selectedSquare = null;
    this.legalTargets = new Set();
    this._render();
  }

  setLastMove(from, to) {
    this.lastMove = from ? { from, to } : null;
    this._render();
  }

  setPremove(from, to) {
    this._premove = from ? { from, to } : null;
    this._premoves = this._premove ? [this._premove] : [];
    this._render();
  }

  setPremoves(premoves) {
    this._premoves = Array.isArray(premoves) ? premoves.filter(Boolean) : [];
    this._premove = this._premoves[this._premoves.length - 1] || null;
    this._render();
  }

  setPrivateMarker(squareId) {
    this._privateMarkedSquare = squareId || null;
    this._render();
  }

  _pieceAt(squareId) {
    const f = squareId.charCodeAt(0) - 97;
    const rank = parseInt(squareId[1], 10); // 1-8
    const r = 8 - rank; // board array row
    const row = this.board[r];
    return row ? row[f] : null;
  }

  _kingSquaresInCheck() {
    // find kings whose side is to move in check is handled by caller via state,
    // but we can detect: a king is "in check" if enemy attacks it. Cheap scan.
    const checked = new Set();
    const findKing = (color) => {
      for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
        const p = this.board[r] && this.board[r][f];
        if (p && p.type === 'k' && p.color === color) return { f, r };
      }
      return null;
    };
    const attacks = (af, ar, p, tf, tr) => {
      const df = Math.abs(tf - af), dr = Math.abs(tr - ar);
      if (p.type === 'p') return df === 1 && tr === ar + (p.color === 'w' ? -1 : 1);
      if (p.type === 'n') return (df === 2 && dr === 1) || (df === 1 && dr === 2);
      if (p.type === 'k') return df <= 1 && dr <= 1 && df + dr > 0;
      if (p.type === 'b') return df === dr && df > 0;
      if (p.type === 'r') return (df === 0 || dr === 0) && df + dr > 0;
      if (p.type === 'q') return ((df === dr && df > 0) || df === 0 || dr === 0);
      return false;
    };
    for (const color of ['w', 'b']) {
      const k = findKing(color);
      if (!k) continue;
      const enemy = color === 'w' ? 'b' : 'w';
      outer: for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
        const p = this.board[r] && this.board[r][f];
        if (p && p.color === enemy && attacks(f, r, p, k.f, k.r)) {
          // sliders need a clear path — approximate by checking blockers for b/r/q
          if (['b', 'r', 'q'].includes(p.type)) {
            const sf = Math.sign(k.f - f), sr = Math.sign(k.r - r);
            let cf = f + sf, cr = r + sr, blocked = false;
            while (cf !== k.f || cr !== k.r) { if (this.board[cr][cf]) { blocked = true; break; } cf += sf; cr += sr; }
            if (blocked) continue;
          }
          checked.add(String.fromCharCode(97 + k.f) + (8 - k.r));
          break outer;
        }
      }
    }
    return checked;
  }

  _render() {
    const inCheck = this._kingSquaresInCheck();
    for (const [squareId, { el, imgEl, charEl, markerEl }] of this.squares) {
      el.classList.toggle('selected', this.selectedSquare === squareId);
      el.classList.toggle('legal', this.legalTargets.has(squareId));
      el.classList.toggle('check', inCheck.has(squareId));
      el.classList.toggle('last-move', !!(this.lastMove && (this.lastMove.from === squareId || this.lastMove.to === squareId)));
      const premoveSquares = new Set((this._premoves || []).flatMap((p) => [p.from, p.to]));
      el.classList.toggle('premove', premoveSquares.has(squareId));

      const piece = this._pieceAt(squareId);
      const isPrivateMarker = this._privateMarkedSquare === squareId;
      if (markerEl) {
        markerEl.style.display = isPrivateMarker && piece && piece.type === 'p' ? '' : 'none';
        if (isPrivateMarker && piece) el.classList.add('secret-own-queen');
        else el.classList.remove('secret-own-queen');
      }
      if (!piece) {
        imgEl.style.display = 'none';
        imgEl.removeAttribute('src');
        imgEl.dataset.piece = '';
        charEl.textContent = '';
        charEl.style.display = 'none';
        continue;
      }

      const key = `${piece.color}${piece.type}`;
      // Unicode glyph underneath (fallback if image fails, and the queen's main render).
      charEl.textContent = (UNICODE[piece.color] && UNICODE[piece.color][piece.type]) || '?';
      charEl.className = 'cb-piece-char ' + piece.color + (piece.type === 'q' ? ' queen' : '');

      if (PIECE_IMG_TYPES.has(piece.type)) {
        if (imgEl.dataset.piece !== key) {
          imgEl.dataset.piece = key;
          imgEl.src = `/pieces/${piece.color}${piece.type.toUpperCase()}.svg?v=1`;
        }
        charEl.style.display = 'none'; // image on top; char shows only on error
        charEl.style.fontSize = '';
        imgEl.style.display = 'block';
      } else {
        // queen: no image in the set — filled glyph sized to match image pieces
        imgEl.style.display = 'none';
        imgEl.removeAttribute('src');
        imgEl.dataset.piece = '';
        charEl.style.display = 'flex';
        const sqSize = el.getBoundingClientRect().width;
        if (sqSize) charEl.style.fontSize = `${Math.round(sqSize * 1.32)}px`;
      }
    }
  }

  destroy() {
    this.cancelDrag();
    if (this.container) this.container.innerHTML = '';
    this.squares.clear();
  }
}

if (typeof window !== 'undefined') {
  window.Chessboard = Chessboard;
}
