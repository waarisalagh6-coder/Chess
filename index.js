const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

const JWT_SECRET = 'regicide_chess_secret_2024';

// ─── In-memory stores ──────────────────────────────────────────────────────────
const users = new Map();        // username -> user object
const games = new Map();        // gameId -> game object
const matchQueue = [];          // waiting players
const socketToUser = new Map(); // socketId -> username
const userToSocket = new Map(); // username -> socketId

// ─── ELO Rating ────────────────────────────────────────────────────────────────
function calcElo(ratingA, ratingB, scoreA) {
  const K = 32;
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  return Math.round(ratingA + K * (scoreA - expectedA));
}

// ─── Auth Routes ────────────────────────────────────────────────────────────────
app.post('/api/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Missing fields' });
  if (users.has(username)) return res.status(409).json({ error: 'Username taken' });
  if (username.length < 3 || username.length > 20) return res.status(400).json({ error: 'Username must be 3-20 chars' });

  const hash = await bcrypt.hash(password, 10);
  users.set(username, {
    username,
    password: hash,
    rating: 1200,
    wins: 0,
    losses: 0,
    draws: 0,
    games: [],
    createdAt: Date.now()
  });
  const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: sanitizeUser(users.get(username)) });
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  const user = users.get(username);
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });
  const valid = await bcrypt.compare(password, user.password);
  if (!valid) return res.status(401).json({ error: 'Invalid credentials' });
  const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: sanitizeUser(user) });
});

app.get('/api/leaderboard', (req, res) => {
  const sorted = [...users.values()]
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 50)
    .map(u => sanitizeUser(u));
  res.json(sorted);
});

app.get('/api/profile/:username', (req, res) => {
  const user = users.get(req.params.username);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json(sanitizeUser(user));
});

app.get('/api/game/:gameId', (req, res) => {
  const game = games.get(req.params.gameId);
  if (!game) return res.status(404).json({ error: 'Game not found' });
  res.json(sanitizeGame(game));
});

function sanitizeUser(u) {
  return { username: u.username, rating: u.rating, wins: u.wins, losses: u.losses, draws: u.draws, games: u.games.slice(-20) };
}

function sanitizeGame(g) {
  return {
    id: g.id, white: g.white, black: g.black,
    moves: g.moves, status: g.status, result: g.result,
    timeControl: g.timeControl, startedAt: g.startedAt, endedAt: g.endedAt
  };
}

// ─── Auth Middleware for Sockets ────────────────────────────────────────────────
io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) { socket.username = `Guest_${Math.floor(Math.random()*9000)+1000}`; return next(); }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    socket.username = decoded.username;
  } catch { socket.username = `Guest_${Math.floor(Math.random()*9000)+1000}`; }
  next();
});

// ─── Socket.io Events ──────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  const username = socket.username;
  socketToUser.set(socket.id, username);
  userToSocket.set(username, socket.id);

  socket.emit('connected', { username, rating: users.get(username)?.rating || 1200 });

  // ── Matchmaking ──
  socket.on('find_match', ({ timeControl }) => {
    const idx = matchQueue.findIndex(p => p.timeControl === timeControl && p.username !== username);
    if (idx !== -1) {
      const opponent = matchQueue.splice(idx, 1)[0];
      createGame(socket, opponent.socket, timeControl, 'public');
    } else {
      matchQueue.push({ socket, username, timeControl });
      socket.emit('waiting', { message: 'Searching for opponent...' });
    }
  });

  socket.on('cancel_search', () => {
    const idx = matchQueue.findIndex(p => p.username === username);
    if (idx !== -1) matchQueue.splice(idx, 1);
    socket.emit('search_cancelled');
  });

  // ── Private Rooms ──
  socket.on('create_room', ({ timeControl }) => {
    const roomCode = Math.random().toString(36).substr(2, 6).toUpperCase();
    const gameId = uuidv4();
    const game = initGame(gameId, username, null, timeControl, 'private', roomCode);
    games.set(gameId, game);
    socket.join(gameId);
    socket.emit('room_created', { gameId, roomCode });
  });

  socket.on('join_room', ({ roomCode }) => {
    const game = [...games.values()].find(g => g.roomCode === roomCode && !g.black && g.status === 'waiting');
    if (!game) return socket.emit('error', { message: 'Room not found or already full' });
    game.black = username;
    game.status = 'active';
    game.startedAt = Date.now();
    socket.join(game.id);
    io.to(game.id).emit('game_start', sanitizeGame(game));
    startTimers(game.id);
  });

  // ── Spectate ──
  socket.on('spectate', ({ gameId }) => {
    const game = games.get(gameId);
    if (!game || game.status !== 'active') return socket.emit('error', { message: 'Game not available' });
    socket.join(gameId);
    game.spectators = game.spectators || [];
    game.spectators.push(username);
    socket.emit('spectate_join', sanitizeGame(game));
    io.to(gameId).emit('spectator_joined', { username, count: game.spectators.length });
  });

  // ── Move ──
  socket.on('move', ({ gameId, move }) => {
    const game = games.get(gameId);
    if (!game || game.status !== 'active') return;
    const isWhite = game.white === username;
    const isBlack = game.black === username;
    if (!isWhite && !isBlack) return;
    if ((game.turn === 'w' && !isWhite) || (game.turn === 'b' && !isBlack)) return;

    // Record move
    game.moves.push({ ...move, timestamp: Date.now() });
    game.turn = game.turn === 'w' ? 'b' : 'w';
    game.lastMove = move;

    // Reset move timer
    if (game.turn === 'w') {
      game.whiteTime = game.whiteTime + (game.increment * 1000);
    } else {
      game.blackTime = game.blackTime + (game.increment * 1000);
    }

    io.to(gameId).emit('move_made', { move, turn: game.turn, whiteTime: game.whiteTime, blackTime: game.blackTime });
  });

  // ── Game End Events ──
  socket.on('game_over', ({ gameId, result, reason }) => {
    endGame(gameId, result, reason);
  });

  socket.on('resign', ({ gameId }) => {
    const game = games.get(gameId);
    if (!game) return;
    const isWhite = game.white === username;
    endGame(gameId, isWhite ? 'black' : 'white', 'resignation');
  });

  socket.on('offer_draw', ({ gameId }) => {
    const game = games.get(gameId);
    if (!game) return;
    io.to(gameId).emit('draw_offered', { by: username });
  });

  socket.on('accept_draw', ({ gameId }) => {
    endGame(gameId, 'draw', 'agreement');
  });

  socket.on('decline_draw', ({ gameId }) => {
    io.to(gameId).emit('draw_declined', { by: username });
  });

  socket.on('rematch', ({ gameId }) => {
    const game = games.get(gameId);
    if (!game) return;
    game.rematchVotes = game.rematchVotes || new Set();
    game.rematchVotes.add(username);
    if (game.rematchVotes.size >= 2) {
      const white = game.white;
      const black = game.black;
      const ws = userToSocket.get(white) ? io.sockets.sockets.get(userToSocket.get(white)) : null;
      const bs = userToSocket.get(black) ? io.sockets.sockets.get(userToSocket.get(black)) : null;
      if (ws && bs) createGame(ws, bs, game.timeControl, game.type);
    } else {
      io.to(gameId).emit('rematch_offered', { by: username });
    }
  });

  // ── Chat ──
  socket.on('chat', ({ gameId, message }) => {
    if (!message || message.length > 200) return;
    io.to(gameId).emit('chat_message', { from: username, message, time: Date.now() });
  });

  // ── List public games ──
  socket.on('get_live_games', () => {
    const live = [...games.values()]
      .filter(g => g.status === 'active' && g.type === 'public')
      .map(g => ({ id: g.id, white: g.white, black: g.black, timeControl: g.timeControl, moves: g.moves.length }));
    socket.emit('live_games', live);
  });

  socket.on('disconnect', () => {
    socketToUser.delete(socket.id);
    userToSocket.delete(username);
    const qIdx = matchQueue.findIndex(p => p.username === username);
    if (qIdx !== -1) matchQueue.splice(qIdx, 1);
    // Notify games
    for (const [gameId, game] of games) {
      if ((game.white === username || game.black === username) && game.status === 'active') {
        endGame(gameId, game.white === username ? 'black' : 'white', 'disconnect');
      }
    }
  });
});

// ─── Game Helpers ───────────────────────────────────────────────────────────────
function initGame(id, white, black, timeControl, type, roomCode = null) {
  const tc = parseTimeControl(timeControl);
  return {
    id, white, black, type, roomCode,
    timeControl, increment: tc.increment,
    whiteTime: tc.time * 1000,
    blackTime: tc.time * 1000,
    moves: [], turn: 'w',
    status: black ? 'active' : 'waiting',
    result: null, reason: null,
    startedAt: black ? Date.now() : null,
    endedAt: null, lastMove: null,
    spectators: [], timers: null
  };
}

function parseTimeControl(tc) {
  const map = { 'bullet_1': {time:60,increment:0}, 'bullet_2': {time:120,increment:1}, 'blitz_3': {time:180,increment:0}, 'blitz_5': {time:300,increment:0}, 'rapid_10': {time:600,increment:0}, 'rapid_15': {time:900,increment:10} };
  return map[tc] || { time: 300, increment: 0 };
}

function createGame(socket1, socket2, timeControl, type) {
  const gameId = uuidv4();
  const isWhite = Math.random() > 0.5;
  const white = isWhite ? socket1.username : socket2.username;
  const black = isWhite ? socket2.username : socket1.username;
  const game = initGame(gameId, white, black, timeControl, type);
  games.set(gameId, game);
  socket1.join(gameId);
  socket2.join(gameId);
  io.to(gameId).emit('game_start', sanitizeGame(game));
  startTimers(gameId);
}

function startTimers(gameId) {
  const game = games.get(gameId);
  if (!game) return;
  if (game.timers) clearInterval(game.timers);
  game.timers = setInterval(() => {
    if (game.status !== 'active') { clearInterval(game.timers); return; }
    if (game.turn === 'w') game.whiteTime -= 100;
    else game.blackTime -= 100;
    if (game.whiteTime <= 0) { game.whiteTime = 0; endGame(gameId, 'black', 'timeout'); }
    else if (game.blackTime <= 0) { game.blackTime = 0; endGame(gameId, 'white', 'timeout'); }
    else io.to(gameId).emit('timer_tick', { whiteTime: game.whiteTime, blackTime: game.blackTime });
  }, 100);
}

function endGame(gameId, result, reason) {
  const game = games.get(gameId);
  if (!game || game.status !== 'active') return;
  clearInterval(game.timers);
  game.status = 'ended';
  game.result = result;
  game.reason = reason;
  game.endedAt = Date.now();

  // Update ELO
  const wu = users.get(game.white);
  const bu = users.get(game.black);
  if (wu && bu) {
    const score = result === 'white' ? 1 : result === 'black' ? 0 : 0.5;
    const newWhiteRating = calcElo(wu.rating, bu.rating, score);
    const newBlackRating = calcElo(bu.rating, wu.rating, 1 - score);
    const whiteChange = newWhiteRating - wu.rating;
    const blackChange = newBlackRating - bu.rating;
    wu.rating = newWhiteRating;
    bu.rating = newBlackRating;
    if (result === 'white') { wu.wins++; bu.losses++; }
    else if (result === 'black') { bu.wins++; wu.losses++; }
    else { wu.draws++; bu.draws++; }
    const gameRecord = { id: gameId, opponent: game.black, color: 'white', result, rating: newWhiteRating, date: game.endedAt };
    wu.games.push(gameRecord);
    bu.games.push({ id: gameId, opponent: game.white, color: 'black', result, rating: newBlackRating, date: game.endedAt });
    io.to(gameId).emit('game_ended', { result, reason, whiteRating: wu.rating, blackRating: bu.rating, whiteChange, blackChange });
  } else {
    io.to(gameId).emit('game_ended', { result, reason });
  }
}

// ─── Start Server ───────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`♟  Regicide Chess running on http://localhost:${PORT}`));
