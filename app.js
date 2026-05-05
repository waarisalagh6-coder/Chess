// app.js — Main application controller
(function () {
  'use strict';

  // ─── State ────────────────────────────────────────────────────────────────────
  const state = {
    token: localStorage.getItem('chess_token') || null,
    user: JSON.parse(localStorage.getItem('chess_user') || 'null'),
    currentView: 'home',
    currentGame: null,
    board: null,
    socket: null,
    selectedTC: null,
    isAIGame: false,
    aiColor: 'b',
    gameActive: false,
  };

  const PIECE_GLYPHS = {
    wK:'♔',wQ:'♕',wR:'♖',wB:'♗',wN:'♘',wP:'♙',
    bK:'♚',bQ:'♛',bR:'♜',bB:'♝',bN:'♞',bP:'♟'
  };

  // ─── Init ─────────────────────────────────────────────────────────────────────
  function init() {
    buildHeroBoard();
    setupAuthListeners();
    setupNavListeners();
    setupThemeToggle();

    if (state.token && state.user) {
      loginSuccess(state.token, state.user, false);
    } else {
      document.getElementById('auth-modal').classList.add('active');
    }
  }

  // ─── Auth ─────────────────────────────────────────────────────────────────────
  function setupAuthListeners() {
    let mode = 'login';
    const tabs = document.querySelectorAll('.auth-tab');
    tabs.forEach(t => t.addEventListener('click', () => {
      tabs.forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      mode = t.dataset.tab;
      document.getElementById('auth-submit').textContent = mode === 'login' ? 'Sign In' : 'Create Account';
      document.getElementById('auth-error').textContent = '';
    }));

    document.getElementById('auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('auth-username').value.trim();
      const password = document.getElementById('auth-password').value;
      if (!username || !password) return setAuthError('Please fill in all fields');
      try {
        const res = await fetch(`/api/${mode}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        if (!res.ok) return setAuthError(data.error || 'Authentication failed');
        loginSuccess(data.token, data.user, true);
      } catch { setAuthError('Connection error. Please try again.'); }
    });

    document.getElementById('guest-btn').addEventListener('click', () => {
      loginSuccess(null, { username: `Guest_${Math.floor(Math.random()*9000)+1000}`, rating: 1200, wins:0, losses:0, draws:0, games:[] }, false);
    });
  }

  function setAuthError(msg) {
    document.getElementById('auth-error').textContent = msg;
  }

  function loginSuccess(token, user, save) {
    state.token = token;
    state.user = user;
    if (save && token) {
      localStorage.setItem('chess_token', token);
      localStorage.setItem('chess_user', JSON.stringify(user));
    }
    document.getElementById('auth-modal').classList.remove('active');
    document.getElementById('app').classList.remove('hidden');
    updateNavUser();
    updateHomeStats();
    connectSocket();
    showView('home');
  }

  document.getElementById('logout-btn').addEventListener('click', () => {
    localStorage.removeItem('chess_token');
    localStorage.removeItem('chess_user');
    state.token = null; state.user = null;
    if (state.socket) state.socket.disconnect();
    document.getElementById('app').classList.add('hidden');
    document.getElementById('auth-modal').classList.add('active');
  });

  // ─── Socket ───────────────────────────────────────────────────────────────────
  function connectSocket() {
    state.socket = io({ auth: { token: state.token } });
    const s = state.socket;

    s.on('connected', ({ username, rating }) => {
      if (!state.user.username) state.user.username = username;
      updateNavUser();
    });

    s.on('waiting', ({ message }) => {
      document.getElementById('matchmaking-text').textContent = message;
      document.getElementById('matchmaking-status').classList.remove('hidden');
    });

    s.on('search_cancelled', () => {
      document.getElementById('matchmaking-status').classList.add('hidden');
    });

    s.on('room_created', ({ gameId, roomCode }) => {
      document.getElementById('room-code-text').textContent = roomCode;
      document.getElementById('room-code-display').classList.remove('hidden');
      document.getElementById('matchmaking-status').classList.add('hidden');
    });

    s.on('game_start', (game) => {
      document.getElementById('matchmaking-status').classList.add('hidden');
      document.getElementById('room-code-display').classList.add('hidden');
      startMultiplayerGame(game);
    });

    s.on('move_made', ({ move, turn, whiteTime, blackTime }) => {
      if (!state.currentGame) return;
      if (!state.board) return;
      if (move.movedByUs) return; // already applied
      state.board.applyRemoteMove(move);
      state.currentGame.turn = turn;
      updateTimers(whiteTime, blackTime);
      updateActiveTimer(turn);
      addMoveToList(move);
      updateCaptured();
    });

    s.on('timer_tick', ({ whiteTime, blackTime }) => {
      updateTimers(whiteTime, blackTime);
    });

    s.on('game_ended', ({ result, reason, whiteRating, blackRating, whiteChange, blackChange }) => {
      showGameOver(result, reason, whiteChange, blackChange);
      if (whiteRating !== undefined) {
        const isWhite = state.currentGame?.white === state.user.username;
        state.user.rating = isWhite ? whiteRating : blackRating;
        updateNavUser();
      }
    });

    s.on('draw_offered', ({ by }) => {
      if (by !== state.user.username) {
        addChatMsg('system', `${by} offers a draw`);
        SoundFX.notification();
      }
    });

    s.on('draw_declined', ({ by }) => { addChatMsg('system', `${by} declined the draw`); });

    s.on('rematch_offered', ({ by }) => {
      addChatMsg('system', `${by} wants a rematch`);
      SoundFX.notification();
    });

    s.on('chat_message', ({ from, message }) => { addChatMsg(from, message); });

    s.on('spectate_join', (game) => { startSpectateGame(game); });

    s.on('live_games', (games) => { renderLiveGames(games); });

    s.on('error', ({ message }) => { alert(message); });
  }

  // ─── Navigation ───────────────────────────────────────────────────────────────
  function setupNavListeners() {
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => showView(btn.dataset.view));
    });
    document.querySelectorAll('[data-view]').forEach(el => {
      el.addEventListener('click', () => showView(el.dataset.view));
    });
    document.getElementById('quick-play-btn').addEventListener('click', () => showView('play'));
    document.getElementById('vs-ai-btn').addEventListener('click', startAIGame);
    document.getElementById('refresh-live-btn').addEventListener('click', () => {
      state.socket?.emit('get_live_games');
    });
  }

  function showView(name) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    const view = document.getElementById('view-' + name);
    if (view) view.classList.add('active');
    document.querySelector(`.nav-btn[data-view="${name}"]`)?.classList.add('active');
    state.currentView = name;
    if (name === 'leaderboard') loadLeaderboard();
    if (name === 'live') state.socket?.emit('get_live_games');
    if (name === 'home') updateHomeStats();
    if (name === 'play') setupPlayView();
  }

  // ─── Theme ────────────────────────────────────────────────────────────────────
  function setupThemeToggle() {
    const saved = localStorage.getItem('chess_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', saved);
    document.getElementById('theme-toggle').textContent = saved === 'dark' ? '☽' : '☀';
    document.getElementById('theme-toggle').addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      const next = current === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      document.getElementById('theme-toggle').textContent = next === 'dark' ? '☽' : '☀';
      localStorage.setItem('chess_theme', next);
    });
  }

  // ─── User UI ──────────────────────────────────────────────────────────────────
  function updateNavUser() {
    const u = state.user;
    if (!u) return;
    document.getElementById('nav-username').textContent = u.username;
    document.getElementById('nav-rating').textContent = u.rating || 1200;
    document.getElementById('nav-avatar').textContent = u.username.charAt(0).toUpperCase();
  }

  function updateHomeStats() {
    const u = state.user;
    if (!u) return;
    document.getElementById('stat-wins').textContent = u.wins || 0;
    document.getElementById('stat-losses').textContent = u.losses || 0;
    document.getElementById('stat-draws').textContent = u.draws || 0;
    document.getElementById('stat-rating').textContent = u.rating || 1200;
    renderRecentGames(u.games || []);
  }

  function renderRecentGames(games) {
    const list = document.getElementById('recent-games-list');
    if (!games.length) { list.innerHTML = '<div style="color:var(--text-3);font-size:0.9rem;">No games yet. Play your first game!</div>'; return; }
    list.innerHTML = games.slice().reverse().slice(0,10).map(g => {
      const res = g.result === 'draw' ? 'draw' : (g.result === g.color ? 'win' : 'loss');
      const badge = res === 'win' ? 'W' : res === 'loss' ? 'L' : '½';
      const date = new Date(g.date).toLocaleDateString();
      return `<div class="game-history-item">
        <div class="game-result-badge ${res}">${badge}</div>
        <div><div class="game-opponent">vs ${g.opponent}</div><div class="game-meta">${g.color === 'white' ? '♔' : '♚'} ${date}</div></div>
        <div class="game-meta">${g.rating}</div>
      </div>`;
    }).join('');
  }

  // ─── Hero Board ───────────────────────────────────────────────────────────────
  function buildHeroBoard() {
    const preview = document.getElementById('hero-preview');
    if (!preview) return;
    const startPos = [
      '♜','♞','♝','♛','♚','♝','♞','♜',
      '♟','♟','♟','♟','♟','♟','♟','♟',
      '','','','','','','','',
      '','','','','','','','',
      '','','','','♙','','','',
      '','','','','','♘','','',
      '♙','♙','♙','♙','','♙','♙','♙',
      '♖','♘','♗','♕','♔','♗','','♖'
    ];
    for (let i = 0; i < 64; i++) {
      const cell = document.createElement('div');
      const r = Math.floor(i / 8), f = i % 8;
      cell.className = 'hero-cell ' + ((r + f) % 2 === 0 ? 'light' : 'dark');
      cell.textContent = startPos[i];
      preview.appendChild(cell);
    }
  }

  // ─── Play Setup ───────────────────────────────────────────────────────────────
  function setupPlayView() {
    document.querySelectorAll('.mode-btn').forEach(btn => {
      btn.addEventListener('click', function() {
        document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('selected'));
        this.classList.add('selected');
        state.selectedTC = this.dataset.tc;
        startMatchmaking(state.selectedTC);
      });
    });

    document.getElementById('create-room-btn').addEventListener('click', () => {
      if (!state.selectedTC) { alert('Select a time control first'); return; }
      state.socket.emit('create_room', { timeControl: state.selectedTC });
    });

    document.getElementById('join-room-btn').addEventListener('click', () => {
      const code = document.getElementById('room-code-input').value.trim().toUpperCase();
      if (code.length !== 6) { alert('Enter a valid 6-character room code'); return; }
      state.socket.emit('join_room', { roomCode: code });
    });

    document.getElementById('cancel-search-btn').addEventListener('click', () => {
      state.socket.emit('cancel_search');
    });
  }

  function startMatchmaking(tc) {
    document.getElementById('matchmaking-status').classList.remove('hidden');
    document.getElementById('matchmaking-text').textContent = 'Searching for opponent...';
    state.socket.emit('find_match', { timeControl: tc });
  }

  // ─── Multiplayer Game ─────────────────────────────────────────────────────────
  function startMultiplayerGame(game) {
    state.currentGame = game;
    state.isAIGame = false;
    const myColor = game.white === state.user.username ? 'w' : 'b';
    state.board = new ChessBoard('chess-board', {
      playerColor: myColor,
      flipped: myColor === 'b',
      onMove: (moveRecord) => {
        moveRecord.movedByUs = true;
        state.socket.emit('move', { gameId: game.id, move: { from: moveRecord.from, to: moveRecord.to, promotion: moveRecord.promotion } });
        addMoveToList(moveRecord);
        updateCaptured();
        checkGameEndLocal();
      }
    });
    setupGameUI(game, myColor);
    SoundFX.gameStart();
    showView('game');
    document.getElementById('game-over-overlay').classList.add('hidden');
    setupGameControls(game.id);
    setupChat(game.id);
  }

  function startSpectateGame(game) {
    state.currentGame = game;
    state.isAIGame = false;
    state.board = new ChessBoard('chess-board', { interactive: false });
    game.moves.forEach(m => state.board.applyRemoteMove(m));
    setupGameUI(game, null);
    showView('game');
  }

  function setupGameUI(game, myColor) {
    const isWhite = myColor === 'w';
    // Names
    document.getElementById('white-name').textContent = game.white || 'White';
    document.getElementById('black-name').textContent = game.black || 'Black';
    // Ratings (will update from server)
    document.getElementById('white-rating').textContent = '';
    document.getElementById('black-rating').textContent = '';
    // Timers
    const tc = parseTC(game.timeControl);
    updateTimers(tc * 1000, tc * 1000);
    updateActiveTimer('w');
    // Clear moves
    document.getElementById('moves-list').innerHTML = '';
    document.getElementById('chat-messages').innerHTML = '';
    document.getElementById('white-captured').innerHTML = '';
    document.getElementById('black-captured').innerHTML = '';
    document.getElementById('board-status').textContent = '';
    document.getElementById('game-over-overlay').classList.add('hidden');
  }

  function parseTC(tc) {
    const map = { bullet_1:60, bullet_2:120, blitz_3:180, blitz_5:300, rapid_10:600, rapid_15:900 };
    return map[tc] || 300;
  }

  function setupGameControls(gameId) {
    const resignBtn = document.getElementById('resign-btn');
    const drawBtn = document.getElementById('draw-btn');
    const flipBtn = document.getElementById('flip-btn');
    const rematchBtn = document.getElementById('rematch-btn');
    const newGameBtn = document.getElementById('new-game-btn');
    const analyzeBtn = document.getElementById('analyze-btn');

    resignBtn.onclick = () => {
      if (confirm('Resign this game?')) state.socket.emit('resign', { gameId });
    };
    drawBtn.onclick = () => state.socket.emit('offer_draw', { gameId });
    flipBtn.onclick = () => state.board?.flip();
    rematchBtn.onclick = () => state.socket.emit('rematch', { gameId });
    newGameBtn.onclick = () => showView('play');
    analyzeBtn.onclick = () => enterAnalysisMode();
  }

  function setupChat(gameId) {
    const input = document.getElementById('chat-input');
    const send = () => {
      const msg = input.value.trim();
      if (!msg) return;
      state.socket.emit('chat', { gameId, message: msg });
      input.value = '';
    };
    document.getElementById('chat-send-btn').onclick = send;
    input.onkeydown = (e) => { if (e.key === 'Enter') send(); };
  }

  function addChatMsg(from, text) {
    const el = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = 'chat-msg' + (from === 'system' ? ' system' : '');
    div.innerHTML = from !== 'system'
      ? `<span class="from">${escHtml(from)}:</span><span class="text">${escHtml(text)}</span>`
      : `<span class="text">${escHtml(text)}</span>`;
    el.appendChild(div);
    el.scrollTop = el.scrollHeight;
  }

  // ─── AI Game ──────────────────────────────────────────────────────────────────
  function startAIGame() {
    state.isAIGame = true;
    state.currentGame = { white: state.user.username, black: 'Computer', timeControl: 'blitz_5', id: 'ai' };
    const playerColor = 'w'; // Player is always white vs AI
    state.aiColor = 'b';
    state.board = new ChessBoard('chess-board', {
      playerColor,
      flipped: false,
      onMove: (moveRecord) => {
        addMoveToList(moveRecord);
        updateCaptured();
        const engine = state.board.getEngine();
        if (engine.isCheckmate()) { showGameOver(engine.winner, 'checkmate'); return; }
        if (engine.isStalemate()) { showGameOver('draw', 'stalemate'); return; }
        updateBoardStatus(engine);
        // AI response
        setTimeout(() => aiMove(), 400);
      }
    });
    setupGameUI(state.currentGame, playerColor);
    setupAITimers();
    showView('game');
    document.getElementById('game-over-overlay').classList.add('hidden');
    document.getElementById('resign-btn').onclick = () => {
      if (confirm('Resign?')) showGameOver('Computer', 'resignation');
    };
    document.getElementById('draw-btn').onclick = () => {
      if (confirm('Offer draw? (Computer will accept)')) showGameOver('draw', 'agreement');
    };
    document.getElementById('flip-btn').onclick = () => state.board?.flip();
    document.getElementById('rematch-btn').onclick = () => startAIGame();
    document.getElementById('new-game-btn').onclick = () => showView('play');
    document.getElementById('analyze-btn').onclick = () => enterAnalysisMode();
    SoundFX.gameStart();
  }

  function setupAITimers() {
    // Simple timer for AI game
    let wTime = 300000, bTime = 300000;
    updateTimers(wTime, bTime);
    updateActiveTimer('w');
    state.aiTimerInterval = setInterval(() => {
      if (!state.isAIGame || !state.gameActive) return;
      const engine = state.board?.getEngine();
      if (!engine || engine.status !== 'active' && engine.status !== 'check') return;
      if (engine.turn === 'w') { wTime -= 100; if (wTime <= 0) { showGameOver('black', 'timeout'); clearInterval(state.aiTimerInterval); return; } }
      else { bTime -= 100; if (bTime <= 0) { showGameOver('white', 'timeout'); clearInterval(state.aiTimerInterval); return; } }
      updateTimers(wTime, bTime);
    }, 100);
    state.gameActive = true;
  }

  function aiMove() {
    if (!state.board || !state.isAIGame) return;
    const engine = state.board.getEngine();
    if (engine.turn !== state.aiColor) return;
    const best = engine.getBestMove(3);
    if (!best) return;
    const rec = engine.move(best.from, best.to);
    if (!rec) return;
    state.board.lastMove = rec;
    state.board.selected = null;
    state.board.legalMoves = [];
    state.board.render();
    if (rec.captured) SoundFX.capture();
    else SoundFX.move();
    if (engine.isCheck()) setTimeout(() => SoundFX.check(), 100);
    addMoveToList(rec);
    updateCaptured();
    if (engine.isCheckmate()) { showGameOver(engine.winner, 'checkmate'); return; }
    if (engine.isStalemate()) { showGameOver('draw', 'stalemate'); return; }
    updateBoardStatus(engine);
  }

  function checkGameEndLocal() {
    if (!state.board) return;
    const engine = state.board.getEngine();
    if (engine.isCheckmate()) showGameOver(engine.winner, 'checkmate');
    else if (engine.isStalemate()) showGameOver('draw', 'stalemate');
    else updateBoardStatus(engine);
  }

  // ─── Timers ───────────────────────────────────────────────────────────────────
  function updateTimers(wMs, bMs) {
    document.getElementById('white-timer').textContent = msToTime(wMs);
    document.getElementById('black-timer').textContent = msToTime(bMs);
    document.getElementById('white-timer').classList.toggle('low', wMs < 30000);
    document.getElementById('black-timer').classList.toggle('low', bMs < 30000);
  }

  function updateActiveTimer(turn) {
    document.getElementById('white-timer').classList.toggle('active', turn === 'w');
    document.getElementById('black-timer').classList.toggle('active', turn === 'b');
    document.getElementById('player-white-card').classList.toggle('active-turn', turn === 'w');
    document.getElementById('player-black-card').classList.toggle('active-turn', turn === 'b');
  }

  function msToTime(ms) {
    if (ms <= 0) return '0:00';
    const s = Math.ceil(ms / 1000);
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${sec.toString().padStart(2,'0')}`;
  }

  // ─── Move List ────────────────────────────────────────────────────────────────
  function addMoveToList(move) {
    const list = document.getElementById('moves-list');
    const engine = state.board?.getEngine();
    const moveNum = engine ? Math.ceil(engine.history.length / 2) : Math.ceil(list.children.length / 3 + 1);

    if (move.color === 'w' || (engine && engine.history.length % 2 === 1)) {
      const numEl = document.createElement('div');
      numEl.className = 'move-num';
      numEl.textContent = moveNum + '.';
      list.appendChild(numEl);
    }

    const sanEl = document.createElement('div');
    sanEl.className = 'move-san current';
    sanEl.textContent = move.san || (move.from?.san + move.to?.san);
    document.querySelectorAll('.move-san.current').forEach(el => el.classList.remove('current'));
    list.appendChild(sanEl);

    // Placeholder for black's move if white just moved
    if (move.color === 'w' && (!engine || engine.history.length % 2 === 1)) {
      const placeholder = document.createElement('div');
      placeholder.className = 'move-san placeholder';
      list.appendChild(placeholder);
    }

    list.scrollTop = list.scrollHeight;
  }

  // ─── Captured ─────────────────────────────────────────────────────────────────
  function updateCaptured() {
    if (!state.board) return;
    const captured = state.board.getCaptured();
    const GLYPHS = { wQ:'♕',wR:'♖',wB:'♗',wN:'♘',wP:'♙', bQ:'♛',bR:'♜',bB:'♝',bN:'♞',bP:'♟' };
    ['white','black'].forEach(side => {
      const color = side === 'white' ? 'w' : 'b';
      const oppColor = color === 'w' ? 'b' : 'w';
      const el = document.getElementById(`${side}-captured`);
      // White's captures = black pieces captured by white
      const pieces = captured[color]; // pieces captured FROM this side (i.e., shown on opponent's side)
      el.innerHTML = '';
      // Actually show pieces captured BY this side
      const byThis = captured[oppColor]; // No wait — let me rethink
    });
    // White's captured section shows black pieces white captured
    const byWhite = state.board.getEngine().history.filter(m => m.color === 'w' && m.captured).map(m => m.captured);
    const byBlack = state.board.getEngine().history.filter(m => m.color === 'b' && m.captured).map(m => m.captured);
    renderCapturedList('white-captured', byWhite, 'b');
    renderCapturedList('black-captured', byBlack, 'w');
  }

  function renderCapturedList(elId, types, color) {
    const el = document.getElementById(elId);
    const GLYPHS = { K:'♔',Q:'♕',R:'♖',B:'♗',N:'♘',P:'♙', k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟' };
    el.innerHTML = types.map(t => {
      const key = color === 'w' ? t : t.toLowerCase();
      return `<span class="cap-piece">${GLYPHS[key] || GLYPHS[t] || ''}</span>`;
    }).join('');
  }

  // ─── Status / Game Over ───────────────────────────────────────────────────────
  function updateBoardStatus(engine) {
    const statusEl = document.getElementById('board-status');
    if (engine.status === 'check') statusEl.textContent = '⚠ Check!';
    else statusEl.textContent = '';
  }

  function showGameOver(result, reason, whiteChange, blackChange) {
    state.gameActive = false;
    clearInterval(state.aiTimerInterval);
    SoundFX.gameOver();

    const overlay = document.getElementById('game-over-overlay');
    const title = document.getElementById('game-over-title');
    const icon = document.getElementById('game-over-icon');
    const reasonEl = document.getElementById('game-over-reason');
    const ratingEl = document.getElementById('rating-changes');

    const myUsername = state.user.username;
    const game = state.currentGame;
    let titleText = '', iconText = '';
    if (result === 'draw') { titleText = 'Draw'; iconText = '½'; }
    else if ((result === 'white' && game?.white === myUsername) || (result === 'black' && game?.black === myUsername)) {
      titleText = 'You Win!'; iconText = '♛';
    } else if (result === 'white' || result === 'black') {
      titleText = 'You Lose'; iconText = '♟';
    } else {
      titleText = result + ' wins'; iconText = '♚';
    }

    title.textContent = titleText;
    icon.textContent = iconText;
    reasonEl.textContent = reasonText(reason);
    ratingEl.innerHTML = '';

    if (whiteChange !== undefined && !state.isAIGame) {
      const isWhite = game?.white === myUsername;
      const myChange = isWhite ? whiteChange : blackChange;
      ratingEl.innerHTML = `
        <div class="rating-change-item">
          <div class="rc-label">Rating Change</div>
          <div class="rc-value ${myChange >= 0 ? 'pos' : 'neg'}">${myChange >= 0 ? '+' : ''}${myChange}</div>
        </div>`;
    }

    overlay.classList.remove('hidden');
  }

  function reasonText(reason) {
    const map = { checkmate:'Checkmate', stalemate:'Stalemate', timeout:'Time Out', resignation:'Resignation', agreement:'Draw by Agreement', disconnect:'Opponent Disconnected' };
    return map[reason] || reason || '';
  }

  // ─── Analysis Mode ────────────────────────────────────────────────────────────
  function enterAnalysisMode() {
    if (!state.board) return;
    document.getElementById('game-over-overlay').classList.add('hidden');
    state.board.setPlayerColor(null); // allow both sides
    state.board.setInteractive(true);
    document.getElementById('board-status').textContent = 'Analysis Mode';
  }

  // ─── Leaderboard ──────────────────────────────────────────────────────────────
  async function loadLeaderboard() {
    try {
      const res = await fetch('/api/leaderboard');
      const data = await res.json();
      const medals = ['🥇','🥈','🥉'];
      document.getElementById('leaderboard-body').innerHTML = data.map((u, i) => `
        <tr>
          <td class="lb-rank ${i<3?'top':''}">${medals[i] || (i+1)}</td>
          <td class="lb-player">${escHtml(u.username)}</td>
          <td class="lb-rating">${u.rating}</td>
          <td>${u.wins}</td>
          <td>${u.losses}</td>
          <td>${u.draws}</td>
        </tr>`).join('');
    } catch {}
  }

  // ─── Live Games ───────────────────────────────────────────────────────────────
  function renderLiveGames(games) {
    const container = document.getElementById('live-games-list');
    if (!games.length) {
      container.innerHTML = '<div style="color:var(--text-3)">No live games right now. Be the first to play!</div>';
      return;
    }
    container.innerHTML = games.map(g => `
      <div class="live-game-card" onclick="spectateGame('${g.id}')">
        <div class="live-players">
          <span class="live-player-name">♔ ${escHtml(g.white)}</span>
          <span class="live-vs">vs</span>
          <span class="live-player-name">♚ ${escHtml(g.black)}</span>
        </div>
        <div class="live-meta">
          <span class="live-indicator"><span class="live-dot"></span> Live</span>
          <span>${g.moves} moves</span>
          <span>${formatTC(g.timeControl)}</span>
        </div>
      </div>`).join('');
  }

  window.spectateGame = function(gameId) {
    state.socket?.emit('spectate', { gameId });
  };

  function formatTC(tc) {
    const map = { bullet_1:'1 min', bullet_2:'1+1', blitz_3:'3 min', blitz_5:'5 min', rapid_10:'10 min', rapid_15:'15+10' };
    return map[tc] || tc;
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────────
  function escHtml(str) {
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  // ─── Boot ─────────────────────────────────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', init);
})();
