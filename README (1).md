# ♚ Regicide Chess Platform

A full-featured online chess platform with real-time multiplayer, AI opponent, ELO rating, and more.

## Features

- **Full Chess Engine** — Legal moves, castling, en passant, pawn promotion, check/checkmate/stalemate detection
- **Real-time Multiplayer** — WebSocket-powered live games via Socket.io
- **Matchmaking** — Random opponent pairing by time control
- **Private Rooms** — 6-character room codes for friends
- **AI Opponent** — Minimax with alpha-beta pruning (depth 3)
- **ELO Rating System** — Full rating calculation after each game
- **Timers** — Bullet (1m, 1+1), Blitz (3m, 5m), Rapid (10m, 15+10)
- **Spectator Mode** — Watch any live public game
- **Leaderboard** — Top 50 players by rating
- **Chat** — In-game messaging
- **Sound Effects** — Web Audio API (no external files needed)
- **Dark / Light Mode** — Theme toggle with localStorage persistence
- **Mobile Responsive** — Touch drag-and-drop support
- **Auth** — JWT-based login/signup, guest mode

## Project Structure

```
chess-platform/
├── server/
│   └── index.js          # Express + Socket.io server
├── public/
│   ├── index.html        # Single-page app shell
│   ├── css/
│   │   └── style.css     # Full styling, themes, responsive
│   └── js/
│       ├── chess-engine.js  # Chess rules + AI minimax
│       ├── board.js         # Board rendering + drag/drop
│       ├── sound.js         # Web Audio sound effects
│       └── app.js           # App controller, socket, views
└── package.json
```

## Setup & Installation

### Prerequisites
- Node.js 16+ and npm

### Steps

```bash
# 1. Navigate to project directory
cd chess-platform

# 2. Install dependencies
npm install

# 3. Start the server
npm start

# 4. Open in browser
# Visit: http://localhost:3000
```

For development with auto-reload:
```bash
npm run dev
```

## How to Play

1. **Register** or continue as guest
2. Go to **Play** tab
3. Select a time control (Bullet / Blitz / Rapid)
4. Get matched with an opponent — or create/join a private room
5. Drag-and-drop pieces or click to move
6. Legal moves are highlighted automatically

### vs Computer
- Click **vs Computer** on the home screen
- You play White, computer plays Black
- AI uses Minimax depth-3 with alpha-beta pruning

### Private Game
1. Both players select a time control
2. One player clicks **Create Private Room** → gets a 6-character code
3. Other player enters the code and clicks **Join**

## Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | Vanilla HTML/CSS/JS (no frameworks) |
| Backend | Node.js + Express |
| Real-time | Socket.io (WebSocket) |
| Auth | JWT + bcryptjs |
| Chess Engine | Custom (full rules + minimax AI) |
| Storage | In-memory (restart resets data) |

## Notes

- **Data is in-memory only** — restarting the server resets all users, games, and ratings
- For persistence, replace the `users` and `games` Maps with a database (SQLite, MongoDB, etc.)
- The AI depth can be adjusted in `chess-engine.js` → `getBestMove(depth)` — depth 4+ is slow in-browser
- All assets (sounds, fonts via Google Fonts) are original — no copyrighted content
