// chess-engine.js — Full chess rules implementation
// Runs both in browser (window.ChessEngine) and Node.js (module.exports)

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ChessEngine = factory();
}(typeof self !== 'undefined' ? self : this, function () {

  const PIECES = { K:6, Q:5, R:4, B:3, N:2, P:1 };
  const FILES = 'abcdefgh';

  function ChessEngine() {
    this.reset();
  }

  ChessEngine.prototype.reset = function() {
    // board[rank][file], rank 0=rank1, rank 7=rank8
    this.board = this._initBoard();
    this.turn = 'w'; // 'w' or 'b'
    this.castling = { wK: true, wQ: true, bK: true, bQ: true };
    this.enPassant = null; // target square {rank, file}
    this.halfMoves = 0;
    this.fullMoves = 1;
    this.history = [];
    this.captured = { w: [], b: [] };
    this.kingPos = { w: {rank:0, file:4}, b: {rank:7, file:4} };
    this.status = 'active'; // 'active', 'check', 'checkmate', 'stalemate', 'draw'
    this.winner = null;
  };

  ChessEngine.prototype._initBoard = function() {
    const b = Array.from({length:8}, () => Array(8).fill(null));
    const backRow = ['R','N','B','Q','K','B','N','R'];
    for (let f = 0; f < 8; f++) {
      b[0][f] = { color:'w', type: backRow[f] };
      b[1][f] = { color:'w', type:'P' };
      b[6][f] = { color:'b', type:'P' };
      b[7][f] = { color:'b', type: backRow[f] };
    }
    return b;
  };

  ChessEngine.prototype.getBoard = function() { return this.board; };

  // Returns array of legal move destinations for piece at {rank, file}
  ChessEngine.prototype.getLegalMoves = function(from) {
    const piece = this.board[from.rank][from.file];
    if (!piece || piece.color !== this.turn) return [];
    const pseudo = this._getPseudoMoves(from, piece);
    return pseudo.filter(to => !this._wouldLeaveKingInCheck(from, to));
  };

  ChessEngine.prototype.getAllLegalMoves = function() {
    const moves = [];
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = this.board[r][f];
        if (p && p.color === this.turn) {
          const legal = this.getLegalMoves({rank:r, file:f});
          legal.forEach(to => moves.push({ from:{rank:r,file:f}, to }));
        }
      }
    }
    return moves;
  };

  ChessEngine.prototype._getPseudoMoves = function(from, piece) {
    const moves = [];
    const {rank, file} = from;
    const color = piece.color;
    const opp = color === 'w' ? 'b' : 'w';
    const add = (r, f, flags) => {
      if (r < 0 || r > 7 || f < 0 || f > 7) return false;
      const target = this.board[r][f];
      if (target && target.color === color) return false; // blocked by own piece
      moves.push({ rank: r, file: f, flags: flags || {} });
      return !target; // return true if square was empty (can continue sliding)
    };

    switch (piece.type) {
      case 'P': {
        const dir = color === 'w' ? 1 : -1;
        const startRank = color === 'w' ? 1 : 6;
        const promRank = color === 'w' ? 7 : 0;
        // Forward
        if (rank + dir >= 0 && rank + dir <= 7 && !this.board[rank+dir][file]) {
          const isPromo = (rank + dir === promRank);
          moves.push({ rank: rank+dir, file, flags: { pawn: true, promotion: isPromo } });
          // Double push
          if (rank === startRank && !this.board[rank+2*dir][file]) {
            moves.push({ rank: rank+2*dir, file, flags: { pawn: true, doublePush: true } });
          }
        }
        // Captures
        for (const df of [-1, 1]) {
          const nr = rank + dir, nf = file + df;
          if (nr < 0 || nr > 7 || nf < 0 || nf > 7) continue;
          const target = this.board[nr][nf];
          const isPromo = (nr === promRank);
          if (target && target.color === opp) {
            moves.push({ rank: nr, file: nf, flags: { pawn: true, capture: true, promotion: isPromo } });
          }
          // En passant
          if (this.enPassant && this.enPassant.rank === nr && this.enPassant.file === nf) {
            moves.push({ rank: nr, file: nf, flags: { pawn: true, enPassant: true } });
          }
        }
        break;
      }
      case 'N': {
        const jumps = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
        jumps.forEach(([dr,df]) => add(rank+dr, file+df));
        break;
      }
      case 'B': {
        for (const [dr,df] of [[-1,-1],[-1,1],[1,-1],[1,1]]) {
          let r=rank+dr, f=file+df;
          while(r>=0&&r<8&&f>=0&&f<8) { if(!add(r,f)) break; r+=dr; f+=df; }
        }
        break;
      }
      case 'R': {
        for (const [dr,df] of [[-1,0],[1,0],[0,-1],[0,1]]) {
          let r=rank+dr, f=file+df;
          while(r>=0&&r<8&&f>=0&&f<8) { if(!add(r,f)) break; r+=dr; f+=df; }
        }
        break;
      }
      case 'Q': {
        for (const [dr,df] of [[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]]) {
          let r=rank+dr, f=file+df;
          while(r>=0&&r<8&&f>=0&&f<8) { if(!add(r,f)) break; r+=dr; f+=df; }
        }
        break;
      }
      case 'K': {
        const dirs = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
        dirs.forEach(([dr,df]) => add(rank+dr, file+df));
        // Castling
        const baseRank = color === 'w' ? 0 : 7;
        if (rank === baseRank && file === 4) {
          // Kingside
          if (this.castling[color+'K'] && !this.board[baseRank][5] && !this.board[baseRank][6]) {
            if (!this._isSquareAttacked({rank:baseRank,file:4}, opp) &&
                !this._isSquareAttacked({rank:baseRank,file:5}, opp) &&
                !this._isSquareAttacked({rank:baseRank,file:6}, opp)) {
              moves.push({ rank: baseRank, file: 6, flags: { castle: 'K' } });
            }
          }
          // Queenside
          if (this.castling[color+'Q'] && !this.board[baseRank][3] && !this.board[baseRank][2] && !this.board[baseRank][1]) {
            if (!this._isSquareAttacked({rank:baseRank,file:4}, opp) &&
                !this._isSquareAttacked({rank:baseRank,file:3}, opp) &&
                !this._isSquareAttacked({rank:baseRank,file:2}, opp)) {
              moves.push({ rank: baseRank, file: 2, flags: { castle: 'Q' } });
            }
          }
        }
        break;
      }
    }
    return moves;
  };

  ChessEngine.prototype._isSquareAttacked = function(sq, byColor) {
    // Check if sq is attacked by byColor
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = this.board[r][f];
        if (!p || p.color !== byColor) continue;
        const moves = this._getPseudoMovesRaw({rank:r, file:f}, p);
        if (moves.some(m => m.rank === sq.rank && m.file === sq.file)) return true;
      }
    }
    return false;
  };

  // Raw pseudo moves without castling (to avoid recursion)
  ChessEngine.prototype._getPseudoMovesRaw = function(from, piece) {
    const originalCastling = this.castling;
    this.castling = { wK:false, wQ:false, bK:false, bQ:false };
    const moves = this._getPseudoMoves(from, piece);
    this.castling = originalCastling;
    return moves;
  };

  ChessEngine.prototype._wouldLeaveKingInCheck = function(from, to) {
    const backup = this._makeMove(from, to);
    const kingPos = this.kingPos[backup.movingPiece.color];
    const inCheck = this._isSquareAttacked(kingPos, backup.movingPiece.color === 'w' ? 'b' : 'w');
    this._undoMove(backup);
    return inCheck;
  };

  ChessEngine.prototype._makeMove = function(from, to) {
    const piece = this.board[from.rank][from.file];
    const captured = this.board[to.rank][to.file];
    const prevEnPassant = this.enPassant;
    const prevCastling = { ...this.castling };
    let enPassantCaptured = null;

    // Store backup
    const backup = { from, to, piece, captured, prevEnPassant, prevCastling, movingPiece: piece, prevKingPos: { ...this.kingPos } };

    this.board[to.rank][to.file] = piece;
    this.board[from.rank][from.file] = null;
    this.enPassant = null;

    if (piece.type === 'P') {
      if (to.flags && to.flags.doublePush) {
        this.enPassant = { rank: (from.rank + to.rank) / 2, file: from.file };
      }
      if (to.flags && to.flags.enPassant) {
        const capRank = from.rank;
        enPassantCaptured = this.board[capRank][to.file];
        this.board[capRank][to.file] = null;
        backup.enPassantCapturedRank = capRank;
        backup.enPassantCapturedFile = to.file;
        backup.enPassantCaptured = enPassantCaptured;
      }
    }

    if (piece.type === 'K') {
      this.kingPos[piece.color] = { rank: to.rank, file: to.file };
      this.castling[piece.color + 'K'] = false;
      this.castling[piece.color + 'Q'] = false;
      if (to.flags && to.flags.castle) {
        const baseRank = piece.color === 'w' ? 0 : 7;
        if (to.flags.castle === 'K') {
          this.board[baseRank][5] = this.board[baseRank][7];
          this.board[baseRank][7] = null;
          backup.rookFrom = {rank:baseRank,file:7};
          backup.rookTo = {rank:baseRank,file:5};
        } else {
          this.board[baseRank][3] = this.board[baseRank][0];
          this.board[baseRank][0] = null;
          backup.rookFrom = {rank:baseRank,file:0};
          backup.rookTo = {rank:baseRank,file:3};
        }
      }
    }

    if (piece.type === 'R') {
      if (from.file === 7) this.castling[piece.color + 'K'] = false;
      if (from.file === 0) this.castling[piece.color + 'Q'] = false;
    }

    return backup;
  };

  ChessEngine.prototype._undoMove = function(backup) {
    const { from, to, piece, captured } = backup;
    this.board[from.rank][from.file] = piece;
    this.board[to.rank][to.file] = captured;
    this.enPassant = backup.prevEnPassant;
    this.castling = backup.prevCastling;
    this.kingPos = { ...backup.prevKingPos };
    if (backup.enPassantCaptured) {
      this.board[backup.enPassantCapturedRank][backup.enPassantCapturedFile] = backup.enPassantCaptured;
    }
    if (backup.rookFrom) {
      this.board[backup.rookFrom.rank][backup.rookFrom.file] = this.board[backup.rookTo.rank][backup.rookTo.file];
      this.board[backup.rookTo.rank][backup.rookTo.file] = null;
    }
  };

  // Apply a move to game state. Returns move record or null if illegal.
  ChessEngine.prototype.move = function(from, to, promotion) {
    if (this.status === 'checkmate' || this.status === 'stalemate') return null;
    const legal = this.getLegalMoves(from);
    const target = legal.find(m => m.rank === to.rank && m.file === to.file);
    if (!target) return null;

    const piece = this.board[from.rank][from.file];
    const captured = this.board[to.rank][to.file];

    const backup = this._makeMove(from, target);

    // Promotion
    let promoPiece = null;
    if (piece.type === 'P' && (to.rank === 7 || to.rank === 0)) {
      promoPiece = promotion || 'Q';
      this.board[to.rank][to.file] = { color: piece.color, type: promoPiece };
    }

    // Switch turn
    this.turn = this.turn === 'w' ? 'b' : 'w';
    this.fullMoves += this.turn === 'w' ? 1 : 0;

    // Build move record
    const moveRecord = {
      from: { rank: from.rank, file: from.file, san: FILES[from.file] + (from.rank+1) },
      to: { rank: to.rank, file: to.file, san: FILES[to.file] + (to.rank+1) },
      piece: piece.type, color: piece.color,
      captured: captured ? captured.type : (backup.enPassantCaptured ? 'P' : null),
      flags: target.flags || {},
      promotion: promoPiece,
      san: this._toSAN(piece, from, to, captured, target.flags, promoPiece)
    };

    // Check game status
    this._updateStatus();
    if (this.status === 'check') moveRecord.san += '+';
    if (this.status === 'checkmate') moveRecord.san = moveRecord.san.replace('+','') + '#';

    this.history.push(moveRecord);
    return moveRecord;
  };

  ChessEngine.prototype._toSAN = function(piece, from, to, captured, flags, promo) {
    if (flags && flags.castle) return flags.castle === 'K' ? 'O-O' : 'O-O-O';
    let san = '';
    if (piece.type !== 'P') san += piece.type;
    if (captured || (flags && flags.enPassant)) {
      if (piece.type === 'P') san += FILES[from.file];
      san += 'x';
    }
    san += FILES[to.file] + (to.rank + 1);
    if (promo) san += '=' + promo;
    return san;
  };

  ChessEngine.prototype._updateStatus = function() {
    const allMoves = this.getAllLegalMoves();
    const inCheck = this._isSquareAttacked(this.kingPos[this.turn], this.turn === 'w' ? 'b' : 'w');
    if (allMoves.length === 0) {
      this.status = inCheck ? 'checkmate' : 'stalemate';
      this.winner = inCheck ? (this.turn === 'w' ? 'black' : 'white') : null;
    } else {
      this.status = inCheck ? 'check' : 'active';
    }
  };

  ChessEngine.prototype.isCheck = function() { return this.status === 'check' || this.status === 'checkmate'; };
  ChessEngine.prototype.isCheckmate = function() { return this.status === 'checkmate'; };
  ChessEngine.prototype.isStalemate = function() { return this.status === 'stalemate'; };
  ChessEngine.prototype.getKingPos = function(color) { return this.kingPos[color]; };

  // ─── AI (Minimax with Alpha-Beta) ─────────────────────────────────────────────
  const PIECE_VALUES = { P:100, N:320, B:330, R:500, Q:900, K:20000 };
  const PST = {
    P: [
      [ 0,  0,  0,  0,  0,  0,  0,  0],
      [50, 50, 50, 50, 50, 50, 50, 50],
      [10, 10, 20, 30, 30, 20, 10, 10],
      [ 5,  5, 10, 25, 25, 10,  5,  5],
      [ 0,  0,  0, 20, 20,  0,  0,  0],
      [ 5, -5,-10,  0,  0,-10, -5,  5],
      [ 5, 10, 10,-20,-20, 10, 10,  5],
      [ 0,  0,  0,  0,  0,  0,  0,  0]
    ],
    N: [
      [-50,-40,-30,-30,-30,-30,-40,-50],
      [-40,-20,  0,  0,  0,  0,-20,-40],
      [-30,  0, 10, 15, 15, 10,  0,-30],
      [-30,  5, 15, 20, 20, 15,  5,-30],
      [-30,  0, 15, 20, 20, 15,  0,-30],
      [-30,  5, 10, 15, 15, 10,  5,-30],
      [-40,-20,  0,  5,  5,  0,-20,-40],
      [-50,-40,-30,-30,-30,-30,-40,-50]
    ]
  };

  ChessEngine.prototype.evaluate = function() {
    let score = 0;
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = this.board[r][f];
        if (!p) continue;
        let val = PIECE_VALUES[p.type] || 0;
        if (PST[p.type]) {
          const row = p.color === 'w' ? r : 7-r;
          val += PST[p.type][row][f];
        }
        score += p.color === 'w' ? val : -val;
      }
    }
    return score;
  };

  ChessEngine.prototype.minimax = function(depth, alpha, beta, maximizing) {
    if (depth === 0 || this.status === 'checkmate' || this.status === 'stalemate') {
      if (this.status === 'checkmate') return maximizing ? -99999 : 99999;
      if (this.status === 'stalemate') return 0;
      return this.evaluate();
    }
    const moves = this.getAllLegalMoves();
    if (maximizing) {
      let best = -Infinity;
      for (const { from, to } of moves) {
        const backup = this._makeMove(from, to);
        this.turn = this.turn === 'w' ? 'b' : 'w';
        this._updateStatus();
        const score = this.minimax(depth-1, alpha, beta, false);
        this.turn = this.turn === 'w' ? 'b' : 'w';
        this._undoMove(backup);
        this._updateStatus();
        best = Math.max(best, score);
        alpha = Math.max(alpha, best);
        if (beta <= alpha) break;
      }
      return best;
    } else {
      let best = Infinity;
      for (const { from, to } of moves) {
        const backup = this._makeMove(from, to);
        this.turn = this.turn === 'w' ? 'b' : 'w';
        this._updateStatus();
        const score = this.minimax(depth-1, alpha, beta, true);
        this.turn = this.turn === 'w' ? 'b' : 'w';
        this._undoMove(backup);
        this._updateStatus();
        best = Math.min(best, score);
        beta = Math.min(beta, best);
        if (beta <= alpha) break;
      }
      return best;
    }
  };

  ChessEngine.prototype.getBestMove = function(depth) {
    depth = depth || 3;
    const moves = this.getAllLegalMoves();
    if (!moves.length) return null;
    let bestMove = null, bestScore = this.turn === 'w' ? -Infinity : Infinity;
    for (const m of moves) {
      const backup = this._makeMove(m.from, m.to);
      this.turn = this.turn === 'w' ? 'b' : 'w';
      this._updateStatus();
      const score = this.minimax(depth-1, -Infinity, Infinity, this.turn === 'w');
      this.turn = this.turn === 'w' ? 'b' : 'w';
      this._undoMove(backup);
      this._updateStatus();
      if ((this.turn === 'w' && score > bestScore) || (this.turn === 'b' && score < bestScore)) {
        bestScore = score;
        bestMove = m;
      }
    }
    return bestMove;
  };

  return ChessEngine;
}));
