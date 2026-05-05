// board.js — Board rendering, drag-and-drop, piece interaction
window.ChessBoard = (function () {

  const PIECE_GLYPHS = {
    wK:'♔', wQ:'♕', wR:'♖', wB:'♗', wN:'♘', wP:'♙',
    bK:'♚', bQ:'♛', bR:'♜', bB:'♝', bN:'♞', bP:'♟'
  };

  const CAPTURED_ORDER = ['Q','R','B','N','P'];

  class Board {
    constructor(containerId, options = {}) {
      this.container = document.getElementById(containerId);
      this.engine = new ChessEngine();
      this.flipped = options.flipped || false;
      this.onMove = options.onMove || null;
      this.onPromotion = options.onPromotion || null;
      this.interactive = options.interactive !== false;
      this.playerColor = options.playerColor || null; // null = both sides

      this.selected = null;
      this.legalMoves = [];
      this.lastMove = null;
      this.dragPiece = null;
      this.dragGhost = null;
      this.squares = []; // [rank][file] -> DOM element

      this._build();
    }

    _build() {
      this.container.innerHTML = '';
      this.squares = Array.from({length:8}, () => Array(8).fill(null));
      for (let r = 7; r >= 0; r--) {
        for (let f = 0; f < 8; f++) {
          const sq = document.createElement('div');
          sq.className = 'chess-square ' + ((r + f) % 2 === 0 ? 'dark' : 'light');
          sq.dataset.rank = r;
          sq.dataset.file = f;
          this.squares[r][f] = sq;
          if (this.interactive) {
            sq.addEventListener('click', (e) => this._onClick(r, f, e));
            sq.addEventListener('dragover', (e) => { e.preventDefault(); sq.classList.add('dragging-over'); });
            sq.addEventListener('dragleave', () => sq.classList.remove('dragging-over'));
            sq.addEventListener('drop', (e) => { e.preventDefault(); sq.classList.remove('dragging-over'); this._onDrop(r, f); });
          }
          this.container.appendChild(sq);
        }
      }
      this.render();
      this._buildCoords();
    }

    _buildCoords() {
      const files = 'abcdefgh';
      const topEl = document.getElementById('files-top');
      const botEl = document.getElementById('files-bottom');
      const leftEl = document.getElementById('ranks-left');
      const rightEl = document.getElementById('ranks-right');
      if (!topEl) return;
      [topEl, botEl].forEach(el => {
        el.innerHTML = '';
        for (let f = 0; f < 8; f++) {
          const span = document.createElement('span');
          span.textContent = this.flipped ? files[7-f] : files[f];
          el.appendChild(span);
        }
      });
      [leftEl, rightEl].forEach(el => {
        el.innerHTML = '';
        for (let r = 7; r >= 0; r--) {
          const span = document.createElement('span');
          span.textContent = this.flipped ? (8-r) : (r+1);
          el.appendChild(span);
        }
      });
    }

    render() {
      const board = this.engine.getBoard();
      // Reorder squares in DOM if flipped
      const order = [];
      if (!this.flipped) {
        for (let r = 7; r >= 0; r--)
          for (let f = 0; f < 8; f++) order.push([r,f]);
      } else {
        for (let r = 0; r <= 7; r++)
          for (let f = 7; f >= 0; f--) order.push([r,f]);
      }
      const children = [...this.container.children];
      order.forEach(([r,f], i) => {
        const sq = this.squares[r][f];
        if (children[i] !== sq) this.container.insertBefore(sq, children[i] || null);
      });

      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
          const sq = this.squares[r][f];
          const piece = board[r][f];
          // Clear piece
          const existing = sq.querySelector('.chess-piece');
          if (existing) existing.remove();
          if (piece) {
            const el = document.createElement('div');
            el.className = 'chess-piece';
            el.textContent = PIECE_GLYPHS[piece.color + piece.type];
            el.dataset.color = piece.color;
            if (this.interactive && (this.playerColor === null || this.playerColor === piece.color)) {
              el.draggable = true;
              el.addEventListener('dragstart', (e) => this._onDragStart(r, f, el, e));
              el.addEventListener('dragend', () => this._onDragEnd(el));
              el.addEventListener('touchstart', (e) => this._onTouchStart(r, f, el, e), { passive: false });
            }
            sq.appendChild(el);
          }
          // Clear highlight classes
          sq.classList.remove('highlighted','last-move','in-check','legal-move','legal-capture');
        }
      }
      this._applyHighlights();
    }

    _applyHighlights() {
      // Last move
      if (this.lastMove) {
        this.squares[this.lastMove.from.rank][this.lastMove.from.file]?.classList.add('last-move');
        this.squares[this.lastMove.to.rank][this.lastMove.to.file]?.classList.add('last-move');
      }
      // Check
      if (this.engine.isCheck()) {
        const kp = this.engine.getKingPos(this.engine.turn);
        this.squares[kp.rank][kp.file]?.classList.add('in-check');
      }
      // Selected
      if (this.selected) {
        this.squares[this.selected.rank][this.selected.file]?.classList.add('highlighted');
        this.legalMoves.forEach(m => {
          const sq = this.squares[m.rank][m.file];
          if (sq) {
            const hasPiece = !!this.engine.getBoard()[m.rank][m.file] || (m.flags && m.flags.enPassant);
            sq.classList.add(hasPiece ? 'legal-capture' : 'legal-move');
          }
        });
      }
    }

    _canInteract(rank, file) {
      if (!this.interactive) return false;
      const piece = this.engine.getBoard()[rank][file];
      if (!piece) return false;
      if (piece.color !== this.engine.turn) return false;
      if (this.playerColor && piece.color !== this.playerColor) return false;
      return true;
    }

    _onClick(rank, file, e) {
      const piece = this.engine.getBoard()[rank][file];
      if (this.selected) {
        // Try to move
        const isLegal = this.legalMoves.some(m => m.rank === rank && m.file === file);
        if (isLegal) {
          this._doMove(this.selected, {rank, file});
          return;
        }
        // Reselect
        this.selected = null;
        this.legalMoves = [];
        this.render();
        if (this._canInteract(rank, file)) {
          this.selected = {rank, file};
          this.legalMoves = this.engine.getLegalMoves({rank, file});
          this._applyHighlights();
        }
      } else {
        if (this._canInteract(rank, file)) {
          this.selected = {rank, file};
          this.legalMoves = this.engine.getLegalMoves({rank, file});
          this._applyHighlights();
        }
      }
    }

    _onDragStart(rank, file, el, e) {
      if (!this._canInteract(rank, file)) { e.preventDefault(); return; }
      this.dragPiece = {rank, file};
      this.selected = {rank, file};
      this.legalMoves = this.engine.getLegalMoves({rank, file});
      el.classList.add('dragging');

      // Custom ghost
      this.dragGhost = document.createElement('div');
      this.dragGhost.className = 'drag-ghost';
      this.dragGhost.textContent = el.textContent;
      document.body.appendChild(this.dragGhost);
      e.dataTransfer.setDragImage(new Image(), 0, 0);
      document.addEventListener('dragover', this._trackDrag = (ev) => {
        if (this.dragGhost) {
          this.dragGhost.style.left = ev.clientX + 'px';
          this.dragGhost.style.top = ev.clientY + 'px';
        }
      });
      this._applyHighlights();
    }

    _onDragEnd(el) {
      el.classList.remove('dragging');
      if (this.dragGhost) { this.dragGhost.remove(); this.dragGhost = null; }
      if (this._trackDrag) { document.removeEventListener('dragover', this._trackDrag); this._trackDrag = null; }
      this.dragPiece = null;
    }

    _onDrop(rank, file) {
      if (!this.dragPiece) return;
      const isLegal = this.legalMoves.some(m => m.rank === rank && m.file === file);
      if (isLegal) {
        this._doMove(this.dragPiece, {rank, file});
      }
      this.dragPiece = null;
      this.selected = null;
      this.legalMoves = [];
      this.render();
    }

    // Touch support
    _onTouchStart(rank, file, el, e) {
      if (!this._canInteract(rank, file)) return;
      e.preventDefault();
      this.selected = {rank, file};
      this.legalMoves = this.engine.getLegalMoves({rank, file});
      const ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.textContent = el.textContent;
      document.body.appendChild(ghost);
      this._applyHighlights();

      const move = (ev) => {
        const t = ev.touches[0];
        ghost.style.left = t.clientX + 'px';
        ghost.style.top = t.clientY + 'px';
        const el2 = document.elementFromPoint(t.clientX, t.clientY);
        document.querySelectorAll('.dragging-over').forEach(s => s.classList.remove('dragging-over'));
        if (el2) { const sq = el2.closest('.chess-square'); if (sq) sq.classList.add('dragging-over'); }
      };
      const end = (ev) => {
        ghost.remove();
        document.removeEventListener('touchmove', move);
        document.removeEventListener('touchend', end);
        document.querySelectorAll('.dragging-over').forEach(s => s.classList.remove('dragging-over'));
        const t = ev.changedTouches[0];
        const el3 = document.elementFromPoint(t.clientX, t.clientY);
        if (el3) {
          const sq = el3.closest('.chess-square');
          if (sq) {
            const r = parseInt(sq.dataset.rank), f = parseInt(sq.dataset.file);
            const isLegal = this.legalMoves.some(m => m.rank === r && m.file === f);
            if (isLegal) { this._doMove({rank, file}, {rank:r, file:f}); return; }
          }
        }
        this.selected = null; this.legalMoves = [];
        this.render();
      };
      document.addEventListener('touchmove', move, { passive: false });
      document.addEventListener('touchend', end);
    }

    _doMove(from, to) {
      const piece = this.engine.getBoard()[from.rank][from.file];
      const needsPromo = piece && piece.type === 'P' && (to.rank === 7 || to.rank === 0);
      if (needsPromo) {
        this._showPromoModal(piece.color, (promo) => {
          this._applyMove(from, to, promo);
        });
      } else {
        this._applyMove(from, to, null);
      }
    }

    _applyMove(from, to, promo) {
      const moveRecord = this.engine.move(from, to, promo);
      if (!moveRecord) return;
      this.lastMove = moveRecord;
      this.selected = null;
      this.legalMoves = [];
      this.render();
      this._playMoveSound(moveRecord);
      if (this.onMove) this.onMove(moveRecord);
    }

    _playMoveSound(moveRecord) {
      if (moveRecord.flags && moveRecord.flags.castle) SoundFX.castle();
      else if (moveRecord.captured) SoundFX.capture();
      else SoundFX.move();
      if (this.engine.isCheck()) setTimeout(() => SoundFX.check(), 120);
    }

    _showPromoModal(color, cb) {
      const modal = document.getElementById('promo-modal');
      const choices = document.getElementById('promo-choices');
      choices.innerHTML = '';
      const pieces = ['Q','R','B','N'];
      pieces.forEach(p => {
        const btn = document.createElement('button');
        btn.className = 'promo-btn';
        btn.textContent = PIECE_GLYPHS[color + p];
        btn.addEventListener('click', () => {
          modal.classList.remove('active');
          cb(p);
        });
        choices.appendChild(btn);
      });
      modal.classList.add('active');
    }

    // External API
    setPosition(moves) {
      this.engine.reset();
      moves.forEach(m => this.engine.move(m.from, m.to, m.promotion));
      this.lastMove = moves.length ? moves[moves.length-1] : null;
      this.render();
    }

    applyRemoteMove(move) {
      const rec = this.engine.move(move.from, move.to, move.promotion);
      if (rec) {
        this.lastMove = rec;
        this.selected = null;
        this.legalMoves = [];
        this.render();
        this._playMoveSound(rec);
      }
    }

    flip() {
      this.flipped = !this.flipped;
      this.render();
      this._buildCoords();
    }

    setPlayerColor(color) { this.playerColor = color; }
    setInteractive(val) { this.interactive = val; }
    getEngine() { return this.engine; }

    getCaptured() {
      const hist = this.engine.history;
      const captured = { w: [], b: [] };
      hist.forEach(m => { if (m.captured) captured[m.color === 'w' ? 'b' : 'w'].push(m.captured); });
      return captured;
    }
  }

  return Board;
})();
