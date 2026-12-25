/**
 * Unconventional Chess Arena — frontend application.
 * Single-page, fetch-driven, renders bots/variants from the API.
 * No images: pieces are Unicode symbols (beta).
 */

const API = '/api';

// Unicode chess pieces
const PIECES = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

const state = {
  bots: [],
  variants: [],
  page: 'home',
  gameId: null,
  playerColor: 'w',
  botId: null,
  variantId: 'standard',
  selectedSquare: null,
  legalMoves: [],        // verbose moves from engine
  legalTargets: new Set(),
  board: [],             // 8x8
  turn: 'w',
  inCheck: false,
  status: 'active',
  result: null,
  reason: null,
  variantState: null,
  botUI: null,
  botStats: null,
  thinking: false,

  // Chessboard instance
  chessboard: null,

  // Stats (persisted in localStorage)
  stats: null,
};

// ---- Router ----
const router = {
  routes: {
    home: '#page-home',
    arena: '#page-arena',
    variants: '#page-variants',
    'bot-detail': '#page-bot-detail',
    game: '#page-game',
    achievements: '#page-achievements',
  },
  go(name, params) {
    // Navigating away mid-drag must never leave a stuck ghost piece behind
    if (state.chessboard) { try { state.chessboard.cancelDrag(); } catch {} }
    // Hide all pages
    document.querySelectorAll('.page').forEach((el) => {
      el.classList.remove('block');
      el.style.display = 'none';
    });
    state.page = name;
    document.querySelectorAll('.nav-link').forEach((a) => {
      a.classList.toggle('active', a.dataset.nav === name);
    });
    const el = document.querySelector(this.routes[name]);
    if (!el) {
      console.error('Unknown page', name);
      return;
    }
    el.style.display = 'block';
    el.classList.add('block');

    window.scrollTo(0, 0);

    trackEvent('page_view', { page: name });
    if (name === 'home') this._renderHome();
    else if (name === 'arena') this._renderArena();
    else if (name === 'variants') this._renderVariants();
    else if (name === 'bot-detail') this._renderBotDetail(params.id);
    else if (name === 'game') initGame();
    else if (name === 'achievements') this._renderAchievements();
  },
  async _renderHome() {
    renderHeroBoard();
    await loadBots();
    await loadVariants();
    const featuredBots = state.bots.filter((b) => b.tags && b.tags.includes('featured')).slice(0, 4);
    const featuredVariants = state.variants.filter((v) => v.tags && v.tags.includes('featured')).slice(0, 4);
    const recentBots = [...state.bots].reverse().slice(0, 4);
    renderGrid('home-featured-bots', featuredBots, (b) => router.go('bot-detail', { id: b.id }));
    renderGrid('home-featured-variants', featuredVariants, (v) => {
      app.openOpponentPicker(v.id);
    });
    renderGrid('home-recent-bots', recentBots, (b) => router.go('bot-detail', { id: b.id }));
    renderRecentGames();
    renderPuzzle();
    const statsEl = document.getElementById('home-stats');
    if (statsEl) {
      const house = state.bots.filter((b) => b.category === 'house').length;
      statsEl.innerHTML = `
        <span class="home-stat"><strong>${state.bots.length}</strong> bots</span>
        <span class="home-stat"><strong>${house}</strong> house bots</span>
        <span class="home-stat"><strong>${state.variants.length}</strong> variants</span>`;
    }
  },
  async _renderArena() {
    await loadBots();
    renderBossRush();
    const grid = document.getElementById('arena-grid');
    const empty = document.getElementById('arena-empty');
    const selCat = document.getElementById('arena-filter-category');
    const selDif = document.getElementById('arena-filter-difficulty');
    const search = document.getElementById('arena-search');
    const sortSel = document.getElementById('arena-sort');

    const cats = [...new Set(state.bots.map((b) => b.category))];
    const difs = [...new Set(state.bots.map((b) => b.difficulty))];
    selCat.innerHTML = '<option value="all">All Categories</option>' + cats.map((c) => `<option value="${c}">${escapeHtml(c)}</option>`).join('');
    selDif.innerHTML = '<option value="all">All Difficulties</option>' + difs.map((d) => `<option value="${d}">${escapeHtml(d)}</option>`).join('');

    const apply = () => {
      const cat = selCat.value;
      const dif = selDif.value;
      const q = search.value.toLowerCase();
      let list = state.bots.filter((b) =>
        (cat === 'all' || b.category === cat) &&
        (dif === 'all' || b.difficulty === dif) &&
        (b.name.toLowerCase().includes(q) || b.description.toLowerCase().includes(q) || b.tags.some((t) => t.toLowerCase().includes(q)))
      );
      const sort = sortSel.value;
      if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
      else if (sort === 'difficulty') list.sort((a, b) => a.difficulty.localeCompare(b.difficulty));
      else list.sort((a, b) => a.category.localeCompare(b.category));
      grid.innerHTML = '';
      if (!list.length) { empty.style.display = 'block'; return; }
      empty.style.display = 'none';
      list.forEach((b) => {
        const card = document.createElement('article');
        const isHouse = b.category === 'house';
        card.className = 'card' + (isHouse ? ' house-card' : '');
        card.tabIndex = 0;
        card.setAttribute('role', 'button');
        card.setAttribute('aria-label', `View ${b.name}`);
        card.innerHTML = `
          <div class="card-top">
            ${iconFor(b.icon) ? `<div class="card-icon">${iconFor(b.icon)}</div>` : ''}
            ${isHouse ? '<span class="badge badge-house">House bot</span>' : ''}
          </div>
          <h3>${escapeHtml(b.name)}</h3>
          <p>${escapeHtml(b.description)}</p>
          <div class="card-meta">
            <span class="badge">${escapeHtml(b.difficulty)}</span>
            ${b.elo != null ? `<span class="badge badge-elo">${escapeHtml(b.elo)} Elo</span>` : ''}
          </div>
          <button class="btn btn-primary card-play-btn" onclick="event.stopPropagation(); app.openColorPicker({ variantId: 'standard', botId: '${b.id}' })">Play ${escapeHtml(b.name)}</button>
        `;
        card.onclick = () => {
          router.go('bot-detail', { id: b.id });
        };
        card.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); router.go('bot-detail', { id: b.id }); }
        };
        grid.appendChild(card);
      });
    };
    selCat.onchange = apply;
    selDif.onchange = apply;
    search.oninput = apply;
    sortSel.onchange = apply;
    apply();
  },
  async _renderVariants() {
    await loadVariants();
    renderGrid('variants-grid', state.variants, (v) => {
      app.openOpponentPicker(v.id);
    });
  },
  async _renderBotDetail(id) {
    try {
      const r = await fetch(`${API}/bots/${id}`);
      if (!r.ok) throw new Error('Bot not found');
      const bot = await r.json();
      const content = document.getElementById('bot-detail-content');
      content.innerHTML = `
        <div class="bot-detail-main">
          <div class="bot-detail-header">
            ${iconFor(bot.icon) ? `<div class="bot-icon">${iconFor(bot.icon)}</div>` : ''}
            <h2>${escapeHtml(bot.name)}</h2>
            <p>${escapeHtml(bot.description)}</p>
            <div class="bot-meta">
              <span class="badge">${escapeHtml(bot.difficulty)}</span>
              ${bot.elo != null ? `<span class="badge badge-elo">${escapeHtml(bot.elo)} Elo</span>` : ''}
              ${bot.category === 'house' ? '<span class="badge badge-house">House bot</span>' : ''}
            </div>
            <div class="bot-abilities">
              <h4>Special abilities</h4>
              <ul>${(bot.specialAbilities || []).map((a) => `<li>${escapeHtml(a)}</li>`).join('')}</ul>
            </div>
          </div>
        </div>
        <div class="bot-detail-side">
          <div class="detail-card">
            <h4>Start a game</h4>
            <p>Standard chess against this bot. You'll pick your colour (White, Black or Random) next.</p>
          </div>
          <button class="btn btn-primary btn-large bot-start-btn" onclick="app.startBotGame('${id}')">Start Game</button>
        </div>
      `;
    } catch (err) {
      document.getElementById('bot-detail-content').innerHTML = `<p style="color:var(--danger)">Error loading bot: ${escapeHtml(err.message)}</p>`;
    }
  },
  async _renderAchievements() {
    loadStats();
    const viewSel = document.getElementById('ach-view');
    const statsView = document.getElementById('ach-stats-view');
    const leaderboardView = document.getElementById('ach-leaderboard-view');

    const apply = () => {
      if (viewSel.value === 'stats') {
        statsView.style.display = 'block';
        leaderboardView.style.display = 'none';
        renderStats();
      } else {
        statsView.style.display = 'none';
        leaderboardView.style.display = 'block';
        renderLeaderboard();
      }
    };
    viewSel.onchange = apply;
    apply();
  },
};

window.router = router;

// ---- Stats / Achievements (localStorage persisted) ----
const STATS_STORAGE_KEY = 'uca_stats_v1';

const DEFAULT_STATS = {
  playerName: 'Player',
  gamesPlayed: 0,
  gamesWon: 0,
  gamesLost: 0,
  gamesDrawn: 0,
  winsByBot: {},
  lossesByBot: {},
  variantsPlayed: {},
  totalMoves: 0,
  achievements: {},
};

function loadStats() {
  try {
    const raw = localStorage.getItem(STATS_STORAGE_KEY);
    if (raw) {
      state.stats = { ...DEFAULT_STATS, ...JSON.parse(raw) };
    } else {
      state.stats = { ...DEFAULT_STATS };
    }
  } catch {
    state.stats = { ...DEFAULT_STATS };
  }
}

function saveStats() {
  try {
    localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(state.stats));
  } catch {
    // best-effort
  }
  syncProgress();
}

function recordGameResult(botId, variantId, result) {
  trackEvent('game_finished', { botId, variantId, result });
  if (!state.stats) return;
  state.stats.gamesPlayed++;
  if (result === 'win') state.stats.gamesWon++;
  else if (result === 'loss') state.stats.gamesLost++;
  else if (result === 'draw') state.stats.gamesDrawn++;

  if (botId) {
    if (result === 'win') {
      state.stats.winsByBot[botId] = (state.stats.winsByBot[botId] || 0) + 1;
    } else if (result === 'loss') {
      state.stats.lossesByBot[botId] = (state.stats.lossesByBot[botId] || 0) + 1;
    }
  }

  if (variantId) {
    state.stats.variantsPlayed[variantId] = (state.stats.variantsPlayed[variantId] || 0) + 1;
    if (variantId === 'secret-queen' && result === 'win') {
      state.stats.winsByBot.__secretQueenWin = (state.stats.winsByBot.__secretQueenWin || 0) + 1;
    }
  }

  // Boss Rush: winning the current ladder bot advances the ladder.
  try {
    if (result === 'win' && state._bossRushBotId && botId === state._bossRushBotId) {
      const order = bossRushOrder();
      const idx = order.indexOf(botId);
      if (idx >= 0 && idx + 1 > bossRushProgress()) setBossRushProgress(idx + 1);
      state._bossRushBotId = null;
    }
  } catch {}

  checkAchievements();
  saveStats();
}

const HOUSE_BOT_IDS = ['pip', 'milo', 'nova', 'vera', 'austin', 'justice', 'antoine', 'rex', 'luke'];
const VARIANT_IDS = ['pawn-alternator', 'reverse-chess', 'circular-chess', 'double-trouble', 'infection-chess', 'secret-objectives', 'secret-queen'];

// ---- Boss Rush Ladder (house bots in Elo order) ----
const BOSS_RUSH_KEY = 'uca_boss_rush';
function bossRushOrder() {
  const byId = new Map((state.bots || []).map((b) => [b.id, b]));
  return [...HOUSE_BOT_IDS].sort((a, b) => {
    const ea = byId.get(a)?.elo === '????' ? Infinity : Number(byId.get(a)?.elo) || 0;
    const eb = byId.get(b)?.elo === '????' ? Infinity : Number(byId.get(b)?.elo) || 0;
    return ea - eb;
  });
}
function bossRushProgress() {
  try { return Math.max(0, Math.min(bossRushOrder().length, parseInt(localStorage.getItem(BOSS_RUSH_KEY) || '0', 10) || 0)); }
  catch { return 0; }
}
function setBossRushProgress(n) {
  try { localStorage.setItem(BOSS_RUSH_KEY, String(n)); } catch {}
}
function renderBossRush() {
  const el = document.getElementById('boss-rush-steps');
  const btn = document.getElementById('boss-rush-btn');
  if (!el) return;
  const order = bossRushOrder();
  const done = bossRushProgress();
  const byId = new Map((state.bots || []).map((b) => [b.id, b]));
  el.innerHTML = order.map((id, i) => {
    const b = byId.get(id);
    const cls = i < done ? ' done' : i === done ? ' current' : '';
    const mark = i < done ? ' ✓' : '';
    return `<span class="boss-step${cls}">${i + 1}. ${escapeHtml(b ? b.name : id)}${mark}</span>`;
  }).join('');
  if (btn) {
    const cur = order[done];
    const curBot = cur ? byId.get(cur) : null;
    btn.textContent = done >= order.length ? 'Ladder cleared — run it again' : curBot ? `Face ${curBot.name} next` : 'Start Boss Rush';
  }
}
window.app = window.app || {};
window.app.startBossRush = () => {
  const order = bossRushOrder();
  let idx = bossRushProgress();
  if (idx >= order.length) { setBossRushProgress(0); idx = 0; }
  const botId = order[idx];
  state._bossRushBotId = botId;
  app.openColorPicker({ variantId: 'standard', botId, bossRush: true });
};
window.app.startMystery = () => {
  state._bossRushBotId = null;
  app.openColorPicker({ variantId: 'standard', botId: null, mystery: true });
};

// ---- Recent saved games (this device) ----
const RECENT_GAMES_KEY = 'uca_recent_games';
function loadRecentGames() {
  try { const v = JSON.parse(localStorage.getItem(RECENT_GAMES_KEY) || '[]'); return Array.isArray(v) ? v.filter((g) => g && g.id) : []; }
  catch { return []; }
}
function saveRecentGame(st) {
  const entry = {
    id: st.id || state.gameId,
    botId: st.revealedBotId || state.botId || null,
    botName: state.botUI ? state.botUI.name : 'Opponent',
    variantId: state.variantId,
    result: state.result || st.result,
    moves: (state.history || []).map((h) => h.san).filter(Boolean),
    date: new Date().toISOString(),
  };
  try {
    const list = [entry, ...loadRecentGames().filter((g) => g.id !== entry.id)].slice(0, 12);
    localStorage.setItem(RECENT_GAMES_KEY, JSON.stringify(list));
  } catch {}
}
function renderRecentGames() {
  const el = document.getElementById('recent-games-list');
  if (!el) return;
  const list = loadRecentGames();
  if (!list.length) {
    el.innerHTML = '<p class="settings-note">No finished games yet. Play one and it will appear here.</p>';
    return;
  }
  el.innerHTML = list.map((g) => {
    const when = new Date(g.date).toLocaleDateString();
    const res = g.result === 'win' ? 'Won' : g.result === 'loss' ? 'Lost' : 'Drew';
    return `<div class="recent-game"><div><strong>${escapeHtml(g.botName)}</strong> <span class="meta">· ${escapeHtml(g.variantId)} · ${res} · ${g.moves.length} moves · ${when}</span></div><button class="btn btn-outline" onclick="app.replayGame('${g.id}')">Review</button></div>`;
  }).join('');
}
window.app.replayGame = async (id) => {
  try {
    const res = await fetch(`${API}/game/${id}/state`, { headers: authHeaders() });
    if (!res.ok) { notify('That saved game has expired on the server. Finished games are kept for a while, not forever.', true); return; }
    const st = await res.json();
    st._replay = true;
    state._replayState = st;
    state.mystery = false;
    router.go('game');
  } catch { notify('Could not load that game.', true); }
};

// ---- Daily Puzzle ----
let puzzleBoard = null;
let puzzleData = null;
let puzzleSelected = null;
let puzzleSolved = false;
function puzzleStreak() {
  try { return JSON.parse(localStorage.getItem('uca_puzzle_streak') || '{"streak":0,"solved":""}'); }
  catch { return { streak: 0, solved: '' }; }
}
function markPuzzleSolved(dateKey) {
  const cur = puzzleStreak();
  if (cur.solved === dateKey) return cur.streak;
  const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const streak = cur.solved === y ? (cur.streak || 0) + 1 : 1;
  try { localStorage.setItem('uca_puzzle_streak', JSON.stringify({ streak, solved: dateKey })); } catch {}
  return streak;
}
async function renderPuzzle() {
  const statusEl = document.getElementById('puzzle-status');
  try {
    const res = await fetch(`${API}/daily-puzzle`);
    if (!res.ok) throw new Error('puzzle unavailable');
    puzzleData = await res.json();
  } catch {
    const t = document.getElementById('puzzle-title');
    if (t) t.textContent = 'Daily Puzzle is unavailable right now.';
    return;
  }
  puzzleSelected = null;
  puzzleSolved = puzzleStreak().solved === puzzleData.dateKey;
  const title = document.getElementById('puzzle-title');
  const goal = document.getElementById('puzzle-goal');
  const note = document.getElementById('puzzle-streak-note');
  if (title) title.textContent = puzzleData.title;
  if (goal) goal.textContent = `${puzzleData.goal} — ${puzzleData.turn === 'w' ? 'White' : 'Black'} to move.`;
  if (statusEl) statusEl.textContent = puzzleSolved ? 'Solved today ✓ Come back tomorrow for a new one.' : '';
  if (note) {
    const s = puzzleStreak();
    note.textContent = s.streak ? `Current streak: ${s.streak} day${s.streak === 1 ? '' : 's'}.` : 'A new position every day. Solve it to start a streak.';
  }
  if (puzzleBoard) { try { puzzleBoard.destroy(); } catch {} puzzleBoard = null; }
  puzzleBoard = new Chessboard('puzzle-board', {
    orientation: puzzleData.turn === 'b' ? 'black' : 'white',
    onSquareClick: (sq) => onPuzzleSquare(sq),
  });
  puzzleBoard.setBoard(puzzleData.board);
}
async function onPuzzleSquare(sq) {
  if (!puzzleData || puzzleSolved) return;
  const statusEl = document.getElementById('puzzle-status');
  const moves = puzzleData.verboseMoves || [];
  if (!puzzleSelected) {
    const mine = moves.filter((m) => m.from === sq);
    if (mine.length) {
      puzzleSelected = sq;
      puzzleBoard.setSelection(sq, [...new Set(mine.map((m) => m.to))]);
    }
    return;
  }
  const candidates = moves.filter((m) => m.from === puzzleSelected && m.to === sq);
  if (!candidates.length) {
    const mine = moves.filter((m) => m.from === sq);
    if (mine.length) { puzzleSelected = sq; puzzleBoard.setSelection(sq, [...new Set(mine.map((m) => m.to))]); }
    else { puzzleSelected = null; puzzleBoard.clearSelection(); }
    return;
  }
  try {
    const res = await fetch(`${API}/daily-puzzle/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateKey: puzzleData.dateKey, from: puzzleSelected, to: sq }),
    });
    const data = await res.json();
    if (data.correct) {
      puzzleSolved = true;
      const streak = markPuzzleSolved(puzzleData.dateKey);
      if (statusEl) statusEl.textContent = `Correct — ${data.solution}. Streak: ${streak} day${streak === 1 ? '' : 's'}.`;
      puzzleBoard.setLastMove(puzzleSelected, sq);
      puzzleBoard.clearSelection();
      puzzleSelected = null;
      const note = document.getElementById('puzzle-streak-note');
      if (note) note.textContent = `Current streak: ${streak} day${streak === 1 ? '' : 's'}.`;
    } else if (statusEl) {
      statusEl.textContent = 'Not that one — try again.';
      puzzleSelected = null;
      puzzleBoard.clearSelection();
    }
  } catch { if (statusEl) statusEl.textContent = 'Could not check that move. Try again.'; }
}
window.app.showPuzzleHint = () => {
  const el = document.getElementById('puzzle-status');
  if (el && puzzleData) el.textContent = puzzleData.hint;
};

// ---- Mystery guess widget ----
function renderMysteryGuess() {
  const wrap = document.getElementById('mystery-guess');
  if (!wrap) return;
  wrap.style.display = state.mystery ? 'block' : 'none';
  if (!state.mystery) return;
  const sel = document.getElementById('mystery-guess-select');
  const result = document.getElementById('mystery-guess-result');
  if (sel && !sel.dataset.bound) {
    sel.dataset.bound = '1';
    sel.addEventListener('change', () => { state._mysteryGuess = sel.value || null; });
  }
  if (sel && sel.options.length <= 1 && (state.bots || []).length) {
    sel.innerHTML = '<option value="">Make your guess…</option>' + (state.bots || []).map((b) => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('');
  }
  if (state.status === 'over' && state.revealedBotId && result) {
    const name = (state.bots || []).find((b) => b.id === state.revealedBotId)?.name || state.revealedBotId;
    result.textContent = state._mysteryGuess
      ? (state._mysteryGuess === state.revealedBotId ? `Correct — it was ${name}.` : `It was ${name}, not your guess.`)
      : `The mystery bot was ${name}.`;
  }
}

// ---- Game Review Coach ----
window.app.loadCoach = async () => {
  const out = document.getElementById('coach-result');
  if (!out || !state.gameId) return;
  out.textContent = 'Analyzing your moves…';
  try {
    const res = await fetch(`${API}/game/${state.gameId}/review`, { headers: authHeaders() });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Review failed');
    if (!data.supported) { out.textContent = data.note || 'Coach unavailable for this variant.'; return; }
    let html = `<div>Accuracy (moves within 50cp of best): <strong>${data.accuracy}%</strong> <span style="color:var(--text-muted)">(${data.goodMoves}/${data.playerMoves} good moves)</span></div>`;
    if (data.turningPoints && data.turningPoints.length) {
      html += data.turningPoints.map((t) => `<div class="coach-turn"><strong>Move ${t.moveNumber}. ${escapeHtml(t.san)}</strong> — ${t.label}, about ${t.lossCp}cp lost. Engine preferred <strong>${escapeHtml(t.bestSan)}</strong>.</div>`).join('');
    } else {
      html += '<div style="margin-top:6px">No big turning points — clean game.</div>';
    }
    out.innerHTML = html;
  } catch (e) {
    out.textContent = 'Coach could not review this game: ' + e.message;
  }
};

function achievementDefinitions() {
  return [
    // Visible ladder
    { id: 'first-win', name: 'First Victory', desc: 'Win your first game against any bot.' },
    { id: 'five-wins', name: 'Rising Star', desc: 'Win 5 games total.' },
    { id: 'ten-wins', name: 'Veteran', desc: 'Win 10 games total.' },
    { id: 'twentyfive-wins', name: 'Arena Regular', desc: 'Win 25 games total.' },
    { id: 'fifty-wins', name: 'Arena Master', desc: 'Win 50 games total.' },
    { id: 'bot-collector', name: 'Bot Collector', desc: 'Beat 5 different bots.' },
    { id: 'bot-safari', name: 'Bot Safari', desc: 'Beat 15 different bots.' },
    { id: 'master-of-all', name: 'Master of All', desc: 'Beat all 26 casual bots.' },
    { id: 'house-breaker', name: 'House Breaker', desc: 'Beat every house bot.' },
    { id: 'centurion', name: 'Centurion', desc: 'Play 100 games.' },
    { id: 'marathon', name: 'Marathon', desc: 'Play 250 games.' },
    { id: 'variant-explorer', name: 'Variant Explorer', desc: 'Play every variant at least once.' },
    { id: 'blunderfish-bane', name: 'Blunderfish Bane', desc: 'Beat Blunderfish.' },
    { id: 'kingless-conqueror', name: 'Kingless Conqueror', desc: 'Beat Kingless.' },
    { id: 'chaos-tamer', name: 'Chaos Tamer', desc: 'Beat Chaos Engine.' },
    { id: 'pacifist-overcome', name: 'Pacifist Overcome', desc: 'Beat Pacifist.' },
    { id: 'final-boss-down', name: 'Final Boss Down', desc: 'Beat Final Boss.' },
    { id: 'impossible-made-possible', name: 'Impossible Made Possible', desc: 'Beat Impossible Bot.' },
    { id: 'time-traveler-tamed', name: 'Time Traveler Tamed', desc: 'Beat The Time Traveler.' },
    { id: 'evolution-slayer', name: 'Evolution Slayer', desc: 'Beat Evolution Engine.' },
    // Hidden / secret achievements (criteria intentionally not shown)
    { id: 'secret-pip-slayer', name: '???', desc: 'You found something. Keep it quiet.', secret: true },
    { id: 'secret-austin-win', name: '???', desc: 'A familiar face falls. Hmm.', secret: true },
    { id: 'secret-luke-win', name: '???', desc: 'That should not have happened.', secret: true },
    { id: 'secret-secret-queen-win', name: '???', desc: 'The hidden queen strikes gold.', secret: true },
    { id: 'secret-250-moves', name: '???', desc: 'Endurance, rewarded quietly.', secret: true },
  ];
}

function achievementCondition(id, s) {
  const totalWins = Object.values(s.winsByBot || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const botsBeaten = Object.keys(s.winsByBot || {}).length;
  const gamesPlayed = Number(s.gamesPlayed) || 0;
  const variantsTried = Object.keys(s.variantsPlayed || {}).filter((v) => (Number(s.variantsPlayed[v]) || 0) > 0).length;
  const houseBeaten = HOUSE_BOT_IDS.filter((b) => s.winsByBot && s.winsByBot[b]).length;
  switch (id) {
    case 'first-win': return totalWins >= 1;
    case 'five-wins': return totalWins >= 5;
    case 'ten-wins': return totalWins >= 10;
    case 'twentyfive-wins': return totalWins >= 25;
    case 'fifty-wins': return totalWins >= 50;
    case 'bot-collector': return botsBeaten >= 5;
    case 'bot-safari': return botsBeaten >= 15;
    case 'master-of-all': return (() => { const casual = (state.bots || []).filter((b) => b.category !== 'house'); return casual.length >= 26 && casual.every((b) => s.winsByBot && s.winsByBot[b.id]); })();
    case 'house-breaker': return houseBeaten >= HOUSE_BOT_IDS.length;
    case 'centurion': return gamesPlayed >= 100;
    case 'marathon': return gamesPlayed >= 250;
    case 'variant-explorer': return variantsTried >= VARIANT_IDS.length;
    case 'blunderfish-bane': return !!(s.winsByBot && s.winsByBot.blunderfish);
    case 'kingless-conqueror': return !!(s.winsByBot && s.winsByBot.kingless);
    case 'chaos-tamer': return !!(s.winsByBot && s.winsByBot['chaos-engine']);
    case 'pacifist-overcome': return !!(s.winsByBot && s.winsByBot.pacifist);
    case 'final-boss-down': return !!(s.winsByBot && s.winsByBot['final-boss']);
    case 'impossible-made-possible': return !!(s.winsByBot && s.winsByBot['impossible-bot']);
    case 'time-traveler-tamed': return !!(s.winsByBot && s.winsByBot['the-time-traveler']);
    case 'evolution-slayer': return !!(s.winsByBot && s.winsByBot['evolution-engine']);
    case 'secret-pip-slayer': return !!(s.winsByBot && s.winsByBot.pip);
    case 'secret-austin-win': return !!(s.winsByBot && s.winsByBot.austin);
    case 'secret-luke-win': return !!(s.winsByBot && s.winsByBot.luke);
    case 'secret-secret-queen-win': return !!(s.winsByBot && s.winsByBot.__secretQueenWin);
    case 'secret-250-moves': return (Number(s.totalMoves) || 0) >= 250;
    default: return false;
  }
}

function checkAchievements() {
  const s = state.stats;
  const ach = state.stats.achievements;
  const now = Date.now();
  const newly = [];
  for (const d of achievementDefinitions()) {
    if (!ach[d.id] && achievementCondition(d.id, s)) {
      ach[d.id] = { unlocked: true, at: now };
      newly.push(d);
    }
  }
  for (const d of newly) {
    notify(d.secret ? 'Secret achievement unlocked' : `Achievement unlocked: ${d.name}`);
  }
}

function getAchievementDefinitions() {
  return achievementDefinitions();
}

function renderStats() {
  const s = state.stats;
  const grid = document.getElementById('ach-stats-grid');
  const totalWins = Object.values(s.winsByBot || {}).reduce((a, b) => a + b, 0);
  const botsBeaten = Object.keys(s.winsByBot || {}).length;
  const totalLosses = Object.values(s.lossesByBot || {}).reduce((a, b) => a + b, 0);

  grid.innerHTML = `
    <div class="ach-stat-card">
      <div class="stat-value">${s.gamesPlayed}</div>
      <div class="stat-label">Games Played</div>
    </div>
    <div class="ach-stat-card">
      <div class="stat-value">${s.gamesWon}</div>
      <div class="stat-label">Games Won</div>
    </div>
    <div class="ach-stat-card">
      <div class="stat-value">${s.gamesLost}</div>
      <div class="stat-label">Games Lost</div>
    </div>
    <div class="ach-stat-card">
      <div class="stat-value">${botsBeaten}</div>
      <div class="stat-label">Bots Beaten</div>
    </div>
    <div class="ach-stat-card">
      <div class="stat-value">${totalWins > 0 ? ((totalWins / s.gamesPlayed) * 100).toFixed(1) : 0}%</div>
      <div class="stat-label">Win Rate</div>
    </div>
    <div class="ach-stat-card">
      <div class="stat-value">${Object.keys(s.variantsPlayed || {}).length}</div>
      <div class="stat-label">Variants Tried</div>
    </div>
  `;

  // Achievements go in their own full-width grid (4 per row), NOT inside the stats grid
  const achDefs = getAchievementDefinitions();
  const achGrid = document.getElementById('achievements-grid');
  if (achGrid) {
    achGrid.innerHTML = '';
    for (const d of achDefs) {
      const unlocked = s.achievements[d.id] && s.achievements[d.id].unlocked;
      const card = document.createElement('div');
      card.className = 'achievement-card ' + (unlocked ? 'unlocked' : 'locked') + (d.secret && !unlocked ? ' secret-locked' : '');
      const shownName = d.secret && !unlocked ? '???' : escapeHtml(d.name);
      const shownDesc = d.secret && !unlocked ? 'A hidden achievement is waiting.' : escapeHtml(d.desc);
      card.innerHTML = `
        <h4>${shownName}</h4>
        <p>${shownDesc}</p>
        ${unlocked ? '<span class="badge" style="background:var(--success);color:#fff">Unlocked</span>' : '<span class="badge">Locked</span>'}
      `;
      achGrid.appendChild(card);
    }
  }
}

async function renderLeaderboard() {
  const list = document.getElementById('leaderboard-list');
  if (!list) return;
  list.innerHTML = '<p class="settings-note">Loading leaderboard…</p>';
  let data = null;
  try {
    const res = await fetch(`${API}/leaderboard?limit=50`, { headers: authHeaders() });
    if (res.ok) data = await res.json();
  } catch { data = null; }

  if (!data || !Array.isArray(data.entries)) {
    list.innerHTML = '<p class="settings-note">Leaderboard unavailable right now. Your own stats are still saved below.</p>';
    return;
  }
  if (!data.entries.length) {
    list.innerHTML = state.user
      ? '<p class="settings-note">No ranked players yet. Finish a game and you will appear here.</p>'
      : '<p class="settings-note">No ranked players yet. <a href="#" onclick="app.openAuth(\'signup\'); return false;">Sign up free</a> and finish a game to claim the first spot.</p>';
    return;
  }
  list.innerHTML = data.entries.map((e, i) => {
    const rank = i + 1;
    const rankClass = rank <= 3 ? ` rank-${rank}` : '';
    const mine = data.meId && e.id === data.meId;
    return `
    <div class="leaderboard-entry${rankClass}${mine ? ' is-me' : ''}">
      <span class="leaderboard-rank">${rank}</span>
      <span class="leaderboard-name">${escapeHtml(e.name)}${mine ? ' <span class="badge badge-elo">You</span>' : ''}</span>
      <span class="leaderboard-meta">${e.botsBeaten} bots beaten · ${e.wins} wins · ${e.gamesPlayed} games</span>
      <span class="leaderboard-value">${e.botsBeaten} / ${state.bots.length || 35}</span>
    </div>`;
  }).join('') + `<p class="settings-note" style="margin-top:10px">Ranked by bots beaten, then wins. Guest stats stay on this device; sign in to appear here.</p>`;
}

window.app = Object.assign(window.app || {}, {
  startBotGame: (botId) => {
    app.openColorPicker({ variantId: 'standard', botId });
  },
});

// ---- Board themes (settings) ----
const BOARD_THEMES = [
  { id: 'classic', name: 'Classic Brown', light: '#f0d9b5', dark: '#b58863' },
  { id: 'mono', name: 'Black & White', light: '#ececec', dark: '#4d4d4d' },
  { id: 'blue', name: 'Blue & White', light: '#dee3e6', dark: '#8ca2ad' },
  { id: 'green', name: 'Green & White', light: '#eeeed2', dark: '#769656' },
  { id: 'purple', name: 'Purple', light: '#e8e0f0', dark: '#7359a3' },
];
const BOARD_THEME_KEY = 'uca_board_theme';

function loadBoardTheme() {
  try {
    const id = localStorage.getItem(BOARD_THEME_KEY);
    state.boardTheme = BOARD_THEMES.some((t) => t.id === id) ? id : 'classic';
  } catch {
    state.boardTheme = 'classic';
  }
}

function applyBoardTheme(id) {
  const theme = BOARD_THEMES.find((t) => t.id === id) || BOARD_THEMES[0];
  state.boardTheme = theme.id;
  const el = document.getElementById('chessboard');
  if (el) {
    el.style.setProperty('--sq-light', theme.light);
    el.style.setProperty('--sq-dark', theme.dark);
  }
  document.querySelectorAll('.theme-option').forEach((btn) => {
    btn.classList.toggle('selected', btn.dataset.theme === theme.id);
  });
}

function renderThemeOptions() {
  const grid = document.getElementById('theme-grid');
  if (!grid) return;
  grid.innerHTML = '';
  for (const t of BOARD_THEMES) {
    const btn = document.createElement('button');
    btn.className = 'theme-option' + (state.boardTheme === t.id ? ' selected' : '');
    btn.dataset.theme = t.id;
    btn.onclick = () => app.selectTheme(t.id);
    const preview = document.createElement('div');
    preview.className = 'theme-preview';
    preview.style.background = `conic-gradient(${t.dark} 25%, ${t.light} 0 50%, ${t.dark} 0 75%, ${t.light} 0)`;
    const label = document.createElement('div');
    label.className = 'theme-name';
    label.textContent = t.name;
    btn.appendChild(preview);
    btn.appendChild(label);
    grid.appendChild(btn);
  }
}

window.app.openSettings = () => {
  loadBoardTheme();
  renderThemeOptions();
  applyBoardTheme(state.boardTheme);
  document.getElementById('settings-overlay').style.display = 'flex';
};
window.app.closeSettings = () => {
  document.getElementById('settings-overlay').style.display = 'none';
};
window.app.selectTheme = (id) => {
  state.boardTheme = id;
  try { localStorage.setItem(BOARD_THEME_KEY, id); } catch {}
  applyBoardTheme(id);
};

// ---- Opponent picker (variant games: let the player choose the level/bot) ----
// Direct bot picks from the Arena skip this popup entirely (e.g. Blunderfish
// is a fixed personality), but variant games always ask who to face.
function renderOpponentList(filter = '') {
  const list = document.getElementById('opponent-list');
  if (!list) return;
  const q = filter.trim().toLowerCase();
  const matches = (b) => !q || b.name.toLowerCase().includes(q) || b.description.toLowerCase().includes(q) || String(b.difficulty).toLowerCase().includes(q) || String(b.elo ?? '').includes(q);
  const house = (state.bots || []).filter((b) => b.category === 'house' && matches(b));
  // Rated ladder order: strongest first (Luke's "????" counts as highest)
  house.sort((a, b) => {
    const ea = a.elo === '????' ? Infinity : Number(a.elo) || 0;
    const eb = b.elo === '????' ? Infinity : Number(b.elo) || 0;
    return eb - ea;
  });
  const casual = (state.bots || []).filter((b) => b.category !== 'house' && matches(b));
  list.innerHTML = '';
  if (!house.length && !casual.length) {
    list.innerHTML = '<p class="settings-note">No bots match that search.</p>';
    return;
  }
  const section = (title, items) => {
    if (!items.length) return;
    const h = document.createElement('div');
    h.className = 'opponent-section';
    h.textContent = title;
    list.appendChild(h);
    for (const b of items) {
      const btn = document.createElement('button');
      btn.className = 'opponent-row';
      const quirk = (b.specialAbilities && b.specialAbilities[0]) || b.description;
      const badgeText = b.elo != null ? `${b.elo} Elo` : b.difficulty;
      btn.innerHTML = `
        ${iconFor(b.icon) ? `<span class="opponent-icon">${iconFor(b.icon)}</span>` : ''}
        <span class="opponent-meta">
          <span class="opponent-name">${escapeHtml(b.name)}</span>
          <span class="opponent-quirk" style="display:block">${escapeHtml(quirk)}</span>
        </span>
        <span class="badge">${escapeHtml(badgeText)}</span>`;
      btn.onclick = () => app.selectOpponent(b.id);
      list.appendChild(btn);
    }
  };
  section('House Bots — rated ladder', house);
  section('Casual Bots — quirks & gimmicks', casual);
}

window.app.openOpponentPicker = async (variantId) => {
  state._pendingVariant = variantId;
  await loadBots();
  const search = document.getElementById('opponent-search');
  if (search) { search.value = ''; search.oninput = () => renderOpponentList(search.value); }
  renderOpponentList('');
  document.getElementById('opponent-overlay').style.display = 'flex';
};

window.app.closeOpponentPicker = () => {
  document.getElementById('opponent-overlay').style.display = 'none';
};

window.app.selectOpponent = (botId) => {
  app.closeOpponentPicker();
  app.openColorPicker({ variantId: state._pendingVariant || state.variantId, botId });
};

// ---- Colour picker (before every game: White / Random / Black) ----
window.app.openColorPicker = (pending) => {
  state._pendingGame = pending || { variantId: state.variantId, botId: state.botId };
  document.getElementById('color-overlay').style.display = 'flex';
};

window.app.closeColorPicker = () => {
  document.getElementById('color-overlay').style.display = 'none';
};

window.app.selectColor = (choice) => {
  app.closeColorPicker();
  const pending = state._pendingGame || {};
  state.variantId = pending.variantId || 'standard';
  state.botId = pending.botId || null;
  state.mystery = !!pending.mystery;
  state._mysteryGuess = null;
  if (pending.bossRush) state._bossRushBotId = pending.botId || null;
  state.playerColor = choice === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : choice;
  router.go('game');
};

// ---- Accounts (optional signup: saved stats, achievements, leaderboard) ----
function updateAuthButton() {
  const btn = document.getElementById('auth-btn');
  if (!btn) return;
  btn.textContent = state.user ? state.user.name : 'Sign up';
}

function syncProgress() {
  if (!state.user || !state._authToken) return;
  clearTimeout(state._syncTimer);
  state._syncTimer = setTimeout(async () => {
    try {
      await fetch(`${API}/auth/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state._authToken}` },
        body: JSON.stringify({ stats: state.stats }),
      });
    } catch { /* offline — localStorage still has it */ }
  }, 600);
}

async function loadAuth() {
  try {
    state._authToken = localStorage.getItem('uca_auth_token');
  } catch { state._authToken = null; }
  updateAuthButton();
  if (!state._authToken) return;
  try {
    const r = await fetch(`${API}/auth/me`, { headers: { Authorization: `Bearer ${state._authToken}` } });
    if (!r.ok) throw new Error('expired');
    const data = await r.json();
    state.user = data.user;
    if (data.user && data.user.stats && (data.user.stats.gamesPlayed || 0) > (state.stats?.gamesPlayed || 0)) {
      state.stats = { ...DEFAULT_STATS, ...data.user.stats };
      try { localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(state.stats)); } catch {}
    }
    updateAuthButton();
  } catch {
    state._authToken = null;
    state.user = null;
    try { localStorage.removeItem('uca_auth_token'); } catch {}
    updateAuthButton();
  }
}

window.app.openAuth = (mode) => {
  const form = document.getElementById('auth-form');
  const toggleLine = document.getElementById('auth-toggle-line');
  const accountView = document.getElementById('auth-account-view');
  if (state.user) {
    // Logged in: show account management instead of the form
    if (form) form.style.display = 'none';
    if (toggleLine) toggleLine.style.display = 'none';
    if (accountView) {
      accountView.style.display = 'block';
      const s = state.stats || {};
      document.getElementById('account-info').innerHTML = `
        <li><strong>${escapeHtml(state.user.name)}</strong> · ${escapeHtml(state.user.email)}</li>
        <li>${s.gamesPlayed || 0} games played · ${s.gamesWon || 0} won · win rate ${s.gamesPlayed ? ((s.gamesWon / s.gamesPlayed) * 100).toFixed(1) : 0}%</li>
        <li>Bots beaten: ${Object.keys(s.winsByBot || {}).length} / 32</li>`;
      document.getElementById('account-new-name').value = state.user.name;
    }
    document.getElementById('auth-overlay').style.display = 'flex';
    return;
  }
  if (form) form.style.display = '';
  if (toggleLine) toggleLine.style.display = '';
  if (accountView) accountView.style.display = 'none';
  app.setAuthMode(mode || state._authMode || 'signup');
  document.getElementById('auth-overlay').style.display = 'flex';
};

window.app.logout = () => {
  state.user = null;
  state._authToken = null;
  try { localStorage.removeItem('uca_auth_token'); } catch {}
  updateAuthButton();
  app.closeAuth();
  notify('Logged out — your stats stay saved on this device as guest data');
};

async function authPost(path, body) {
  const r = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state._authToken}` },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}

window.app.changeName = async () => {
  const status = document.getElementById('account-status');
  const name = document.getElementById('account-new-name').value.trim();
  try {
    const data = await authPost('/auth/profile', { name });
    state.user = data.user;
    updateAuthButton();
    status.textContent = 'Name updated ✓';
    status.className = 'feedback-status ok';
  } catch (e) { status.textContent = e.message; status.className = 'feedback-status error'; }
};

window.app.changePassword = async () => {
  const status = document.getElementById('account-status');
  const currentPassword = document.getElementById('account-current-password').value;
  const newPassword = document.getElementById('account-new-password').value;
  try {
    const data = await authPost('/auth/password', { currentPassword, newPassword });
    if (data.token) {
      state._authToken = data.token;
      try { localStorage.setItem('uca_auth_token', data.token); } catch {}
    }
    document.getElementById('account-current-password').value = '';
    document.getElementById('account-new-password').value = '';
    status.textContent = 'Password changed ✓';
    status.className = 'feedback-status ok';
  } catch (e) { status.textContent = e.message; status.className = 'feedback-status error'; }
};

window.app.showDeleteConfirm = () => {
  document.getElementById('auth-account-view').style.display = 'none';
  const view = document.getElementById('delete-confirm-view');
  view.style.display = '';
  const pw = document.getElementById('delete-password');
  pw.value = '';
  updateDeleteHoldState();
  const status = document.getElementById('delete-status');
  status.textContent = '';
  status.className = 'feedback-status';
  setTimeout(() => pw.focus(), 50);
};

window.app.cancelDelete = () => {
  document.getElementById('delete-confirm-view').style.display = 'none';
  document.getElementById('auth-account-view').style.display = '';
};

function updateDeleteHoldState() {
  const pw = document.getElementById('delete-password');
  const btn = document.getElementById('delete-hold-btn');
  if (btn) btn.disabled = !(pw && pw.value.length > 0);
}

window.app.performDelete = async () => {
  const status = document.getElementById('delete-status');
  const password = document.getElementById('delete-password').value;
  try {
    await authPost('/auth/delete', { password });
    state.user = null;
    state._authToken = null;
    try { localStorage.removeItem('uca_auth_token'); } catch {}
    updateAuthButton();
    app.closeAuth();
    notify('Account deleted');
  } catch (e) {
    status.textContent = e.message;
    status.className = 'feedback-status error';
  }
};

// Hold-to-confirm: press and hold for ~1.2 seconds (with a fill progress)
// before the action fires. Quick clicks and accidental presses do nothing.
// Attaches to any .hold-btn; the button keeps its normal click handler for
// keyboard activation (Enter/Space) as an accessibility fallback.
function armHoldButtons() {
  const HOLD_MS = 1200;
  document.querySelectorAll('.hold-btn').forEach((btn) => {
    if (btn.dataset.holdArmed) return;
    btn.dataset.holdArmed = '1';
    btn.classList.add('hold-ready');
    let timer = null, start = 0, raf = null;
    const reset = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (raf) { cancelAnimationFrame(raf); raf = null; }
      btn.style.setProperty('--hold', '0%');
      btn.classList.remove('holding');
    };
    const tick = () => {
      const p = Math.min(100, ((Date.now() - start) / HOLD_MS) * 100);
      btn.style.setProperty('--hold', p.toFixed(1) + '%');
      if (p < 100) raf = requestAnimationFrame(tick);
    };
    const fire = () => {
      reset();
      if (btn.id === 'delete-hold-btn') window.app.performDelete();
      else if (btn.id === 'resign-btn') resign();
    };
    const begin = (e) => {
      if (btn.disabled) return;
      if (e && e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
      if (e && e.type !== 'keydown') e.preventDefault();
      start = Date.now();
      btn.classList.add('holding');
      tick();
      timer = setTimeout(fire, HOLD_MS);
    };
    btn.addEventListener('pointerdown', begin);
    // Keyboard: Enter/Space keydown fires immediately (accessible alternative
    // to holding). Plain mouse clicks never fire — hold is required.
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fire(); }
    });
    ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((ev) => btn.addEventListener(ev, reset));
    btn.addEventListener('keyup', reset);
    btn.addEventListener('click', (e) => e.preventDefault());
  });
}

window.app.closeAuth = () => {
  document.getElementById('auth-overlay').style.display = 'none';
};

window.app.setAuthMode = (mode) => {
  state._authMode = mode;
  const signup = mode === 'signup';
  document.getElementById('auth-title').textContent = signup ? 'Create your account' : 'Welcome back';
  document.getElementById('auth-submit-btn').textContent = signup ? 'Create account' : 'Log in';
  document.getElementById('auth-toggle-text').textContent = signup ? 'Already have an account?' : 'New here?';
  document.getElementById('auth-toggle-link').textContent = signup ? 'Log in' : 'Sign up';
  document.getElementById('auth-name-row').style.display = signup ? '' : 'none';
  document.getElementById('auth-email').placeholder = signup ? 'Email' : 'Email or username';
  document.getElementById('auth-password').autocomplete = signup ? 'new-password' : 'current-password';
  const st = document.getElementById('auth-status');
  if (st) { st.textContent = ''; st.className = 'feedback-status'; }
};

window.app.submitAuth = async (event) => {
  event.preventDefault();
  const status = document.getElementById('auth-status');
  const mode = state._authMode || 'signup';
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-password').value;
  const name = document.getElementById('auth-name').value.trim();
  status.textContent = 'One moment…';
  status.className = 'feedback-status';
  try {
    const body = mode === 'signup'
      ? { name, email, password, stats: state.stats }
      : { login: email, password };
    const r = await fetch(`${API}/auth/${mode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (data.needsVerification) {
        status.innerHTML = 'Please verify your email first. Check your inbox for the verification link. <a href="#" id="auth-resend-link">Resend verification email</a>';
        status.className = 'feedback-status error';
        const link = document.getElementById('auth-resend-link');
        if (link) link.onclick = (ev) => { ev.preventDefault(); window.app.resendVerification(email); };
        return;
      }
      throw new Error(data.error || 'Something went wrong');
    }
    if (data.pendingVerification) {
      state._pendingVerificationEmail = email;
      status.innerHTML = `Account created. We sent a verification link${data.emailSent ? '' : ' (check your email)'} to <strong>${escapeHtml(email)}</strong>. Click it to finish, then log in. <a href="#" id="auth-resend-link">Resend verification email</a>`;
      status.className = 'feedback-status ok';
      const link = document.getElementById('auth-resend-link');
      if (link) link.onclick = (ev) => { ev.preventDefault(); window.app.resendVerification(email); };
      notify('Verify your email to activate your account');
      return;
    }
    state._authToken = data.token;
    try { localStorage.setItem('uca_auth_token', data.token); } catch {}
    state.user = data.user;
    // Merge: server stats win if ahead, otherwise upload local progress
    if (data.user && data.user.stats && (data.user.stats.gamesPlayed || 0) > (state.stats?.gamesPlayed || 0)) {
      state.stats = { ...DEFAULT_STATS, ...data.user.stats };
      try { localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(state.stats)); } catch {}
    } else {
      syncProgress();
    }
    updateAuthButton();
    trackEvent(mode === 'signup' ? 'signup' : 'login', {});
    app.closeAuth();
    const nudge = document.getElementById('signup-nudge');
    if (nudge) nudge.style.display = 'none';
    notify(mode === 'signup' ? `Welcome, ${state.user.name}! Stats saved.` : `Welcome back, ${state.user.name}!`);
  } catch (err) {
    status.textContent = err.message;
    status.className = 'feedback-status error';
  }
};

window.app.resendVerification = async (emailArg) => {
  const status = document.getElementById('auth-status');
  const email = String(emailArg || state._pendingVerificationEmail || document.getElementById('auth-email')?.value || '').trim();
  if (!email) { if (status) { status.textContent = 'Enter your email first.'; status.className = 'feedback-status error'; } return; }
  try {
    const r = await fetch(`${API}/auth/resend-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Could not resend right now');
    if (status) { status.textContent = data.message || 'If that email needs verification, a new link is on its way.'; status.className = 'feedback-status ok'; }
    notify('Verification email requested');
  } catch (err) {
    if (status) { status.textContent = err.message; status.className = 'feedback-status error'; }
  }
};

window.app.dismissSignupNudge = () => {
  const nudge = document.getElementById('signup-nudge');
  if (nudge) nudge.style.display = 'none';
};

window.app.setRating = (n) => {
  state._feedbackRating = n;
  document.querySelectorAll('#feedback-stars button').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.star) <= n);
  });
};

window.app.submitFeedback = async (event) => {
  event.preventDefault();
  const status = document.getElementById('feedback-status');
  const name = document.getElementById('feedback-name').value.trim();
  const message = document.getElementById('feedback-message').value.trim();
  if (!message) { status.textContent = 'Please write a message first.'; status.className = 'feedback-status error'; return; }
  status.textContent = 'Sending…';
  status.className = 'feedback-status';
  try {
    const r = await fetch(`${API}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, message, rating: state._feedbackRating || null }),
    });
    if (!r.ok) throw new Error('Request failed');
    status.textContent = 'Thanks! Your feedback was saved. ❤️';
    status.className = 'feedback-status ok';
    document.getElementById('feedback-message').value = '';
    document.getElementById('feedback-name').value = '';
    state._feedbackRating = null;
    document.querySelectorAll('#feedback-stars button').forEach((b) => b.classList.remove('active'));
  } catch {
    status.textContent = 'Could not send right now — please try again later.';
    status.className = 'feedback-status error';
  }
};

// ---- Helpers ----
async function loadBots() {
  const r = await fetch(`${API}/bots`);
  const j = await r.json();
  state.bots = j.bots || [];
}
async function loadVariants() {
  const r = await fetch(`${API}/variants`);
  const j = await r.json();
  state.variants = j.variants || [];
}
function renderGrid(id, items, onClick) {
  const grid = document.getElementById(id);
  grid.innerHTML = '';
  items.forEach((item) => {
    const card = document.createElement('article');
    const isHouse = item.category === 'house';
    card.className = 'card' + (isHouse ? ' house-card' : '');
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `Open ${item.name}`);
    card.innerHTML = `
      <div class="card-top">
        ${iconFor(item.icon) ? `<div class="card-icon">${iconFor(item.icon)}</div>` : ''}
        ${isHouse ? '<span class="badge badge-house">House bot</span>' : ''}
      </div>
      <h3>${escapeHtml(item.name)}</h3>
      <p>${escapeHtml(item.description)}</p>
      <div class="card-meta">
        <span class="badge">${escapeHtml(item.difficulty)}</span>
        ${item.elo != null ? `<span class="badge badge-elo">${escapeHtml(item.elo)} Elo</span>` : ''}
      </div>
    `;
    card.onclick = () => onClick(item);
    card.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(item); }
    };
    grid.appendChild(card);
  });
}
function iconFor(name) {
  // Deliberately spare: typography and badges identify cards. Only symbols
  // that read as chess notation (not decorative emoji) are kept.
  const icons = {
    pawn: '♙', queen: '♛', crown: '♚',
  };
  return icons[name] || '';
}
function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

// Hero demo board: a static Italian Game position rendered with the same
// Chessboard component the game page uses (display only, no interaction).
function renderHeroBoard() {
  const FEN = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQKBNR w KQkq - 0 5';
  const rows = { r: 'r', n: 'n', b: 'b', q: 'q', k: 'k', p: 'p' };
  const parseFen = (fen) => {
    const boardStr = fen.split(' ')[0];
    const board = [];
    const ranks = boardStr.split('/');
    for (let r = 0; r < 8; r++) {
      const row = [];
      let f = 0;
      for (const ch of ranks[r]) {
        if (/\d/.test(ch)) { for (let i = 0; i < Number(ch); i++) row.push(null); f += Number(ch); }
        else { row.push({ type: rows[ch.toLowerCase()], color: ch === ch.toUpperCase() ? 'w' : 'b', square: String.fromCharCode(97 + f) + (8 - r) }); f++; }
      }
      board.push(row);
    }
    return board;
  };
  try {
    const cb = new Chessboard('hero-board', { orientation: 'white' });
    cb.setBoard(parseFen(FEN));
    cb.setLastMove('f1', 'c4');
    const el = document.getElementById('hero-board');
    if (el) el.setAttribute('aria-hidden', 'true');
  } catch { /* hero board is decorative; the page works without it */ }
}
function authHeaders(extra = {}) {
  return state._authToken ? { ...extra, Authorization: `Bearer ${state._authToken}` } : extra;
}

function trackEvent(type, meta = {}) {
  try {
    fetch(`${API}/analytics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ type, meta }),
    }).catch(() => {});
  } catch { /* analytics never breaks the app */ }
}

function notify(msg, error) {
  const n = document.getElementById('game-notification');
  n.textContent = msg;
  n.className = 'game-notification show ' + (error ? 'error' : '');
  setTimeout(() => n.classList.remove('show'), 2500);
}

// ---- Game page ----
async function initGame() {
  // Fresh board for every new game — no stale selection/highlights from the last one
  if (state.chessboard) { try { state.chessboard.destroy(); } catch {} state.chessboard = null; }
  state.selectedSquare = null;
  state.legalTargets = new Set();
  state.premove = null;
  state.premoves = [];
  state._premoveTargets = null;
  state.history = [];
  state.captures = { w: [], b: [] };
  state.thinking = false;
  // Recent-games replay: open the saved final position instead of creating a game.
  if (state._replayState) {
    const st = state._replayState;
    state._replayState = null;
    applyGameState(st);
    renderGame();
    return;
  }
  const coachOut = document.getElementById('coach-result');
  if (coachOut) coachOut.textContent = '';
  // Secret Objectives / Secret Queen must have an opponent — ask first, never default silently
  if ((state.variantId === 'secret-objectives' || state.variantId === 'secret-queen') && !state.botId) {
    app.openOpponentPicker(state.variantId);
    return;
  }
  try {
    const res = await fetch(`${API}/game/create`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        variantId: state.variantId,
        botId: state.mystery ? 'mystery' : (state.botId || null),
        mystery: !!state.mystery,
        playerColor: state.playerColor,
        botConfig: state.botConfig || {},
      }),
    });
    if (!res.ok) throw new Error('Failed to create game');
    const st = await res.json();
    applyGameState(st);
    renderGame();
    trackEvent('game_started', { botId: state.botId, variantId: state.variantId, color: state.playerColor });
    // If bot moves first
    if (st.status === 'active' && st.turn === st.botColor && st.botColor) {
      await triggerBotMove();
    }
  } catch (err) {
    notify(err.message, true);
  }
}

async function triggerBotMove() {
  state.thinking = true;
  renderGame();
  try {
    const res = await fetch(`${API}/game/${state.gameId}/bot-move`, { method: 'POST', headers: authHeaders() });
    if (!res.ok) {
      let msg = 'Bot move failed';
      try { const e = await res.json(); if (e && e.error) msg = e.error; } catch {}
      throw new Error(msg);
    }
    const st = await res.json();
    state.thinking = false;
    applyGameState(st);
    renderGame();
    if (st.status === 'over') showGameOver(st);
  } catch (err) {
    state.thinking = false;
    renderGame();
    notify('Bot error: ' + err.message, true);
  }
}

function applyGameState(st) {
  // Preserve the client-side premove queue across server reconciliation;
  // the server board is authoritative, premoves are only a preview layer.
  const preservedPremoves = Array.isArray(state.premoves) ? [...state.premoves] : [];
  state.gameId = st.id;
  state.playerColor = st.playerColor;
  state.botId = st.botId;
  state.variantId = st.variantId;
  state.turn = st.turn;
  state.inCheck = st.inCheck;
  state.status = st.status;
  state.result = st.result;
  state.reason = st.reason;
  state.board = st.board || [];
  state.legalMoves = st.legalMoves || [];
  state.verboseMoves = st.verboseMoves || [];
  state.legalTargets = new Set(st.verboseMoves ? st.verboseMoves.filter((m) => !m.pass).map((m) => m.to) : []);
  state.variantState = st.variantState;
  state.secretQueenReplay = st.secretQueenReplay || null;
  state.secretReveal = st.secretReveal || null;
  state.botUI = st.botUI;
  state.botStats = st.botStats;
  state.mystery = !!st.mystery;
  state._isReplay = !!st._replay;
  state.revealedBotId = st.revealedBotId || null;
  if (st.revealedBotId) state.botId = st.revealedBotId;
  state.botColor = st.botColor || (state.playerColor === 'w' ? 'b' : 'w');
  state.history = st.history || [];
  state.captures = st.captures || { w: [], b: [] };
  state.lastBotMoveSan = st.lastBotMoveSan || null;
  state.premoves = preservedPremoves;
  state.premove = state.premoves[0] || null;
}

function isSecretQueenChoicePending() {
  const vs = state.variantState;
  return state.variantId === 'secret-queen' && vs && vs.pendingChoiceColor === state.playerColor;
}

function renderSecretChoiceOverlay() {
  const overlay = document.getElementById('secret-choice-overlay');
  if (!overlay) return;
  const pending = isSecretQueenChoicePending();
  overlay.style.display = pending ? 'flex' : 'none';
  if (state.chessboard) {
    document.querySelectorAll('#chessboard .cb-square.secret-choice').forEach((el) => el.classList.remove('secret-choice'));
    if (pending) {
      for (const row of state.board || []) {
        for (const cell of row) {
          if (cell && cell.type === 'p' && cell.color === state.playerColor) {
            const el = document.querySelector(`#chessboard .cb-square[data-square="${cell.square}"]`);
            if (el) el.classList.add('secret-choice');
          }
        }
      }
    }
    const vs = state.variantState || {};
    const ownHiddenQueen = (!vs.mySecretRevealed && vs.mySecretSquare) ? vs.mySecretSquare : null;
    if (typeof state.chessboard.setPrivateMarker === 'function') {
      state.chessboard.setPrivateMarker(ownHiddenQueen);
    }
  }
}

async function chooseSecretQueen(square) {
  const status = document.getElementById('secret-choice-status');
  try {
    const res = await fetch(`${API}/game/${state.gameId}/choose-secret`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ square }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Could not choose that pawn');
    }
    const st = await res.json();
    applyGameState(st);
    renderGame();
    if (status) status.textContent = '';
    if (st.status === 'active' && st.turn === st.botColor && st.botColor) await triggerBotMove();
  } catch (err) {
    if (status) { status.textContent = err.message; status.className = 'feedback-status error'; }
    notify(err.message, true);
  }
}

function renderGame() {
  const page = document.getElementById('page-game');
  page.style.display = 'block';
  page.classList.add('block');

  renderMysteryGuess();
  const coachPanel = document.getElementById('coach-panel');
  if (coachPanel) coachPanel.style.display = state.status === 'over' && state.variantId === 'standard' ? 'block' : 'none';

  // Player bars: opponent on top, you at the bottom (chess.com style)
  const botName = state.botUI ? state.botUI.name : 'Opponent';
  const nameTop = document.getElementById('name-top');
  if (nameTop) nameTop.textContent = botName;
  const avatarTop = document.getElementById('avatar-top');
  if (avatarTop) {
    const glyph = state.botUI ? iconFor(state.botUI.icon) : '';
    avatarTop.textContent = glyph;
    avatarTop.style.display = glyph ? '' : 'none';
  }

  const statusEl = document.getElementById('game-status');
  if (state.status === 'over') {
    statusEl.textContent = 'Game over';
  } else if (state.thinking) {
    statusEl.textContent = 'Bot thinking…';
  } else {
    const isMyTurn = state.turn === state.playerColor;
    statusEl.textContent = isMyTurn ? 'Your turn' : (state.botUI ? state.botUI.name + "'s turn" : 'Opponent turn');
    statusEl.style.color = isMyTurn ? 'var(--success)' : 'var(--accent)';
  }

  const badge = document.getElementById('game-variant-badge');
  const hint = document.getElementById('board-hint');
  const vs = state.variantState;
  if (vs) {
    badge.style.display = '';
    badge.textContent = vs.variant;
    let msg = vs.message || '';
    if (vs.movesLeft !== undefined) msg += ` (${vs.movesLeft} move${vs.movesLeft !== 1 ? 's' : ''} left)`;
    hint.textContent = msg;
  } else {
    badge.style.display = 'none';
    hint.textContent = '';
  }

  renderCaptured();
  renderMoves();
  renderBoard();
  renderVariantPanel();
  renderSecretChoiceOverlay();
  if (state.secretReveal && state.secretReveal.length) {
    notify(`Secret queen revealed on ${state.secretReveal.map((r) => r.square).join(', ')}`);
    state.secretReveal = null;
  }
  tryExecutePremove();

  if (state.status === 'over') {
    showGameOver({ result: state.result, reason: state.reason });
  } else {
    document.getElementById('game-over-overlay').style.display = 'none';
  }
}

function renderBoard() {
  if (!state.chessboard) {
    state.chessboard = new window.Chessboard('chessboard', {
      orientation: state.playerColor === 'b' ? 'black' : 'white',
      onSquareClick: (squareId) => handleSquareClick(squareId),
      canDrag: (squareId) => canPlayerMoveFrom(squareId),
      onDragStart: (squareId) => handleSquareClick(squareId, { fromDrag: true }),
      onDrop: (from, to) => handleDrop(from, to),
      onDragCancel: () => {
        state.selectedSquare = null;
        state._premoveTargets = null;
        state.legalTargets = new Set();
        renderBoard();
      },
      onPremoveCancel: () => {
        cancelQueuedPremove();
      },
    });
  }
  state.chessboard.setBoard(displayBoardForPremoves());
  if (typeof state.chessboard.setPremoves === 'function') state.chessboard.setPremoves(state.premoves || []);
  applyBoardTheme(state.boardTheme || 'classic');
  if (state.selectedSquare) {
    state.chessboard.setSelection(state.selectedSquare, Array.from(state.legalTargets));
  } else {
    state.chessboard.clearSelection();
  }
  // Highlight the last move played; ALWAYS reset first so a new game
  // never inherits the previous game's last-move highlight.
  const hist = state.history || [];
  const last = hist[hist.length - 1];
  if (last && last.from && last.to) state.chessboard.setLastMove(last.from, last.to);
  else state.chessboard.setLastMove(null, null);
}

function findKingSquare(color, board) {
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const p = board[r][f];
    if (p && p.color === color && p.type === 'k') return String.fromCharCode(97 + f) + (8 - r);
  }
  return null;
}

function handleSquareClick(squareId, opts = {}) {
  if (state.status === 'over') return;
  if (isSecretQueenChoicePending()) {
    const piece = pieceAt(squareId);
    if (piece && piece.type === 'p' && piece.color === state.playerColor) chooseSecretQueen(squareId);
    return;
  }
  if (state.turn !== state.playerColor || state.thinking) { handlePremoveClick(squareId, opts.fromDrag); return; }

  // Clicking the selected piece again deselects it (drag-start exempts this)
  if (!opts.fromDrag && squareId === state.selectedSquare) {
    state.selectedSquare = null;
    state.legalTargets = new Set();
    renderBoard();
    return;
  }

  const piece = previewPieceAt(squareId);

  if (state.selectedSquare && state.legalTargets.has(squareId)) {
    attemptMove(state.selectedSquare, squareId);
    return;
  }

  if (piece && piece.color === state.playerColor) {
    const targets = state.verboseMoves
      .filter((m) => m.from === squareId && !m.pass)
      .map((m) => m.to);
    if (targets.length) {
      state.selectedSquare = squareId;
      state.legalTargets = new Set(targets);
      renderBoard();
    }
  }
}

function canPlayerMoveFrom(squareId) {
  if (state.status === 'over') return false;
  if (isSecretQueenChoicePending()) {
    const piece = pieceAt(squareId);
    return Boolean(piece && piece.type === 'p' && piece.color === state.playerColor);
  }
  const piece = previewPieceAt(squareId);
  if (!piece || piece.color !== state.playerColor) return false;
  // During the opponent's turn, dragging plots a premove (same as clicking).
  if (state.turn !== state.playerColor || state.thinking) return true;
  return state.verboseMoves.some((m) => m.from === squareId && !m.pass);
}

function previewPieceAt(squareId) {
  const board = displayBoardForPremoves();
  const pos = coordToPos(squareId);
  return board[pos.r] ? board[pos.r][pos.f] : null;
}

// Pseudo-legal targets for premove plotting (ignores check; legality is
// re-checked against the real position when the premove executes). Targets
// are computed from the preview board so chained premoves can continue
// from the square a prior premove moved the piece to.
function pseudoTargets(fromSq) {
  const previewBoard = displayBoardForPremoves();
  const pos = coordToPos(fromSq);
  const piece = previewBoard[pos.r] ? previewBoard[pos.r][pos.f] : null;
  const targets = new Set();
  if (!piece) return targets;
  const { f, r } = pos;
  const at = (ff, rr) => (ff < 0 || ff > 7 || rr < 0 || rr > 7) ? undefined : previewBoard[rr][ff];
  const sqName = (ff, rr) => String.fromCharCode(97 + ff) + (8 - rr);
  const color = piece.color;
  const enemy = color === 'w' ? 'b' : 'w';
  const capturable = (t) => t && t.color === enemy && t.type !== 'k';
  if (piece.type === 'p') {
    const dir = color === 'w' ? -1 : 1;
    const startRow = color === 'w' ? 6 : 1;
    if (!at(f, r + dir)) {
      targets.add(sqName(f, r + dir));
      if (r === startRow && !at(f, r + 2 * dir)) targets.add(sqName(f, r + 2 * dir));
    }
    for (const df of [-1, 1]) {
      const t = at(f + df, r + dir);
      if (capturable(t)) targets.add(sqName(f + df, r + dir));
    }
  } else if (piece.type === 'n' || piece.type === 'k') {
    const offs = piece.type === 'n'
      ? [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]
      : [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
    for (const [df, dr] of offs) {
      const t = at(f + df, r + dr);
      if (t !== undefined && (!t || capturable(t))) targets.add(sqName(f + df, r + dr));
    }
  } else {
    const dirs = piece.type === 'b' ? [[-1,-1],[-1,1],[1,-1],[1,1]]
      : piece.type === 'r' ? [[-1,0],[1,0],[0,-1],[0,1]]
      : [[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]];
    for (const [df, dr] of dirs) {
      for (let d = 1; d <= 7; d++) {
        const t = at(f + df * d, r + dr * d);
        if (t === undefined) break;
        if (!t) targets.add(sqName(f + df * d, r + dr * d));
        else { if (capturable(t)) targets.add(sqName(f + df * d, r + dr * d)); break; }
      }
    }
  }
  return targets;
}

function cloneBoardCells(board) {
  return (board || []).map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function displayBoardForPremoves() {
  let board = cloneBoardCells(state.board);
  const queue = Array.isArray(state.premoves) ? state.premoves : [];
  for (const premove of queue) {
    const from = coordToPos(premove.from);
    const to = coordToPos(premove.to);
    const piece = board[from.r] && board[from.r][from.f];
    if (!piece) continue;
    board[from.r][from.f] = null;
    board[to.r][to.f] = premove.promotion
      ? { type: premove.promotion, color: piece.color, square: premove.to }
      : { ...piece, square: premove.to };
    if (premove.san && premove.san.includes('O-O-O')) {
      board[from.r][3] = board[from.r][0];
      if (board[from.r][3]) board[from.r][3] = { ...board[from.r][3], square: squareNameForPremove(3, from.r) };
      board[from.r][0] = null;
    } else if (premove.san && premove.san.includes('O-O')) {
      board[from.r][5] = board[from.r][7];
      if (board[from.r][5]) board[from.r][5] = { ...board[from.r][5], square: squareNameForPremove(5, from.r) };
      board[from.r][7] = null;
    }
  }
  return board;
}

function squareNameForPremove(file, rowFromTop) {
  return String.fromCharCode(97 + file) + (8 - rowFromTop);
}

function premoveSquareSet() {
  const squares = new Set();
  for (const premove of state.premoves || []) {
    squares.add(premove.from);
    squares.add(premove.to);
  }
  return squares;
}

function setPremove(from, to) {
  if (!Array.isArray(state.premoves)) state.premoves = [];
  if (state.premove && !state.premoves.length) state.premoves = [state.premove];
  state.premoves.push({ from, to });
  state.premove = state.premoves[state.premoves.length - 1] || null;
  state.selectedSquare = null;
  state._premoveTargets = null;
  renderBoard();
}

function clearPremove() {
  state.premove = null;
  state.premoves = [];
  if (state.chessboard) state.chessboard.setPremoves([]);
}

function cancelQueuedPremove() {
  const hadPremove = Array.isArray(state.premoves) && state.premoves.length > 0;
  const hadPlotting = !!state._premoveTargets;
  clearPremove();
  if (hadPlotting) {
    state.selectedSquare = null;
    state._premoveTargets = null;
    if (state.chessboard) state.chessboard.clearSelection();
  }
  if (hadPremove || hadPlotting) renderBoard();
  return hadPremove || hadPlotting;
}

function handlePremoveClick(squareId, fromDrag = false) {
  // Clicking (or drag-starting on) the plotting piece again cancels the plot.
  // Drag-start is allowed through here so the drag ghost/selection shows;
  // the actual premove is only committed on drop (handleDrop).
  if (squareId === state.selectedSquare && !fromDrag) {
    state.selectedSquare = null;
    state._premoveTargets = null;
    renderBoard();
    return;
  }
  if (state.selectedSquare && state._premoveTargets && state._premoveTargets.has(squareId)) {
    setPremove(state.selectedSquare, squareId);
    return;
  }
  const piece = previewPieceAt(squareId);
  if (piece && piece.color === state.playerColor) {
    state.selectedSquare = squareId;
    state._premoveTargets = pseudoTargets(squareId);
    if (state.chessboard) state.chessboard.setSelection(squareId, [...state._premoveTargets]);
    return;
  }
  clearPremove();
  state.selectedSquare = null;
  state._premoveTargets = null;
  renderBoard();
}

function tryExecutePremove() {
  if (state.status !== 'active' || state.turn !== state.playerColor || state.thinking || state._executingPremove) return;
  if (!Array.isArray(state.premoves) || !state.premoves.length) {
    // Discard any half-plotted premove selection when the turn arrives. A
    // queued premove that no longer resolves is discarded in the loop below.
    if (state._premoveTargets) {
      state._premoveTargets = null;
      state.selectedSquare = null;
      if (state.chessboard) state.chessboard.clearSelection();
    }
    return;
  }
  const next = state.premoves[0];
  const candidates = (state.verboseMoves || []).filter((m) => m.from === next.from && m.to === next.to && !m.pass);
  if (!candidates.length) {
    state.premoves.shift();
    state.premove = state.premoves[0] || null;
    notify('Premove no longer legal — discarded');
    renderBoard();
    return;
  }
  if (candidates.length > 1 || candidates[0].promotion) {
    state._executingPremove = true;
    showPromotionPicker(candidates);
    state._executingPremove = false;
    return;
  }
  state._executingPremove = true;
  state.premoves.shift();
  state.premove = state.premoves[0] || null;
  makePlayerMove(candidates[0].san).finally(() => {
    state._executingPremove = false;
    if (state.status === 'active' && state.turn === state.playerColor && !state.thinking) {
      tryExecutePremove();
    }
  });
}

function handleDrop(from, to) {
  if (isSecretQueenChoicePending()) {
    if (from === to) chooseSecretQueen(from);
    return;
  }
  // During the opponent's turn, a drop queues a premove (like a click).
  if (state.turn !== state.playerColor || state.thinking) {
    if (state._premoveTargets && state._premoveTargets.has(to)) setPremove(from, to);
    else if (from === to) {
      // Dropped back on its own square: keep it selected for click-plotting.
      if (state.chessboard) state.chessboard.setSelection(from, [...(state._premoveTargets || [])]);
    } else {
      state.selectedSquare = null;
      state._premoveTargets = null;
      renderBoard();
    }
    return;
  }
  if (!attemptMove(from, to)) {
    // Dropped on an illegal square: cancel selection
    state.selectedSquare = null;
    state.legalTargets = new Set();
    renderBoard();
  }
}

// Attempt a move from->to. If it's a promotion (multiple candidate pieces),
// show the picker popup instead of auto-promoting. Returns true if handled.
function attemptMove(from, to) {
  const candidates = state.verboseMoves.filter((m) => m.from === from && m.to === to && !m.pass);
  if (!candidates.length) return false;
  if (candidates.length > 1 || candidates[0].promotion) {
    showPromotionPicker(candidates);
    return true;
  }
  makePlayerMove(candidates[0].san);
  return true;
}

const PROMOTION_ORDER = { q: 0, r: 1, b: 2, n: 3 };
const PROMOTION_NAMES = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' };

function showPromotionPicker(candidates) {
  const sorted = [...candidates].sort((a, b) =>
    (PROMOTION_ORDER[(a.promotion || 'q').toLowerCase()] ?? 9) -
    (PROMOTION_ORDER[(b.promotion || 'q').toLowerCase()] ?? 9));
  state._pendingPromotion = sorted;
  const wrap = document.getElementById('promotion-options');
  wrap.innerHTML = '';
  for (const cand of sorted) {
    const pType = (cand.promotion || 'q').toLowerCase();
    const btn = document.createElement('button');
    btn.className = 'promotion-btn';
    btn.innerHTML = `
      <img src="/pieces/${state.playerColor}${pType.toUpperCase()}.svg?v=1" alt="${PROMOTION_NAMES[pType] || pType}">
      <span>${PROMOTION_NAMES[pType] || pType}</span>`;
    btn.onclick = () => {
      hidePromotionPicker();
      state._executingPremove = true;
      const premoveIndex = (state.premoves || []).findIndex((p) => p.from === cand.from && p.to === cand.to);
      if (premoveIndex >= 0) state.premoves.splice(premoveIndex, 1);
      state.premove = (state.premoves || [])[0] || null;
      makePlayerMove(cand.san).finally(() => {
        state._executingPremove = false;
        if (state.status === 'active' && state.turn === state.playerColor && !state.thinking) tryExecutePremove();
      });
    };
    wrap.appendChild(btn);
  }
  document.getElementById('promotion-overlay').style.display = 'flex';
}

function hidePromotionPicker() {
  document.getElementById('promotion-overlay').style.display = 'none';
  state._pendingPromotion = null;
}

window.app.cancelPromotion = () => {
  hidePromotionPicker();
  state.selectedSquare = null;
  state.legalTargets = new Set();
  renderBoard();
};

function pieceAt(squareId) {
  const f = squareId.charCodeAt(0) - 97;
  const r = 8 - parseInt(squareId[1], 10);
  return state.board[r] ? state.board[r][f] : null;
}

function buildSan(from, to) {
  const found = state.verboseMoves.find((m) => m.from === from && m.to === to);
  return found ? found.san : null;
}

async function makePlayerMove(san) {
  state.selectedSquare = null;
  state.legalTargets = new Set();
  // Optimistic render: show the move instantly, reconcile when server replies
  const snapshot = optimisticApply(san);
  try {
    const st = await fetch(`${API}/game/${state.gameId}/move`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ san }),
    }).then(async (r) => {
      if (!r.ok) {
        let msg = 'Illegal move';
        try { const e = await r.json(); if (e && e.error) msg = e.error; } catch {}
        throw new Error(msg);
      }
      return r.json();
    });
    applyGameState(st);
    renderBoard();
    renderMoves();
    renderCaptured();
    updateStatus();
    if (st.status === 'over') { showGameOver(st); return; }
    if (st.turn === st.botColor && st.botColor) await triggerBotMove();
  } catch (err) {
    if (snapshot) { state.board = snapshot.board; state.history = snapshot.history; }
    notify(err.message, true);
    renderBoard();
    renderMoves();
  }
}

function coordToPos(sq) { return { f: sq.charCodeAt(0) - 97, r: 8 - parseInt(sq[1], 10) }; }

// Move the piece on the client board immediately (before server confirms).
// Returns a snapshot for rollback on error, or null if not applicable.
function optimisticApply(san) {
  if (!san) return null;
  const mv = (state.verboseMoves || []).find((m) => m.san === san && m.from && m.to);
  if (!mv) return null;
  const piece = pieceAt(mv.from);
  if (!piece) return null;
  const snapshot = { board: JSON.parse(JSON.stringify(state.board)), history: [...(state.history || [])] };
  const fromPos = coordToPos(mv.from);
  const toPos = coordToPos(mv.to);
  if (mv.flags && mv.flags.includes('e')) {
    state.board[fromPos.r][toPos.f] = null; // en passant captured pawn
  }
  state.board[toPos.r][toPos.f] = mv.promotion
    ? { type: mv.promotion, color: piece.color, square: mv.to }
    : { ...piece, square: mv.to };
  state.board[fromPos.r][fromPos.f] = null;
  if (san.includes('O-O-O')) {
    const rank = fromPos.r;
    state.board[rank][3] = state.board[rank][0];
    state.board[rank][0] = null;
  } else if (san.includes('O-O')) {
    const rank = fromPos.r;
    state.board[rank][5] = state.board[rank][7];
    state.board[rank][7] = null;
  }
  state.history = [...(state.history || []), {
    san, player: state.playerColor, from: mv.from, to: mv.to,
    piece: mv.piece || piece.type, capture: !!mv.captured, capturedPiece: mv.captured || null,
  }];
  renderBoard();
  renderMoves();
  return snapshot;
}

function renderMoves() {
  const list = document.getElementById('moves-list');
  list.innerHTML = '';
  const hist = state.history || [];
  if (!hist.length) {
    list.innerHTML = '<p style="color:var(--text-muted);font-size:13px;padding:6px 2px">No moves yet — White to play.</p>';
    return;
  }
  const fmt = (entry) => {
    if (!entry) return '';
    let suffix = entry.pass ? ' (pass)' : '';
    if (state.variantId === 'secret-queen' && entry.capturedSecret) suffix += ' [secret queen captured]';
    else if (state.variantId === 'secret-queen' && entry.secretRevealed) suffix += ' [secret queen revealed]';
    return `${escapeHtml(entry.san)}${suffix}`;
  };
  // One row per full move: "1. e4 e5" / "2. Nf3 Nc6" ...
  for (let i = 0; i < hist.length; i += 2) {
    const white = hist[i];
    const black = hist[i + 1];
    const row = document.createElement('div');
    row.className = 'move-row';
    const num = document.createElement('span');
    num.className = 'move-num';
    num.textContent = `${i / 2 + 1}.`;
    const wCell = document.createElement('span');
    wCell.className = 'move-w' + (i === hist.length - 1 ? ' current' : '');
    wCell.innerHTML = fmt(white);
    const bCell = document.createElement('span');
    bCell.className = 'move-b' + (i + 1 === hist.length - 1 ? ' current' : '');
    bCell.innerHTML = fmt(black);
    row.appendChild(num);
    row.appendChild(wCell);
    row.appendChild(bCell);
    list.appendChild(row);
  }
  list.scrollTop = list.scrollHeight;
}

function renderCaptured() {
  // Chess.com style: captured pieces sit next to the capturing player's name.
  // state.captures[color] = pieces OF that color that were captured.
  const caps = state.captures || { w: [], b: [] };
  const playerColor = state.playerColor || 'w';
  const botColor = state.botColor || (playerColor === 'w' ? 'b' : 'w');
  const byPlayer = caps[botColor] || [];   // bot's lost pieces -> your bar (bottom)
  const byBot = caps[playerColor] || [];   // your lost pieces -> bot bar (top)

  const fill = (id, list, pieceColor) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = '';
    for (const t of list) {
      const img = document.createElement('img');
      img.className = 'cap-img';
      img.src = `/pieces/${pieceColor}${String(t).toUpperCase()}.svg?v=1`;
      img.alt = t;
      img.draggable = false;
      img.title = t;
      el.appendChild(img);
    }
  };
  fill('cap-bottom', byPlayer, botColor);
  fill('cap-top', byBot, playerColor);

  // Material diff (+N next to whoever is ahead)
  const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const sum = (list) => list.reduce((a, t) => a + (VALUES[t] || 0), 0);
  const diff = sum(byPlayer) - sum(byBot);
  const top = document.getElementById('mat-top');
  const bottom = document.getElementById('mat-bottom');
  if (top) top.textContent = diff < 0 ? `+${-diff}` : '';
  if (bottom) bottom.textContent = diff > 0 ? `+${diff}` : '';
}

function renderVariantPanel() {
  // Right panel = the opponent: bot name + what its quirk is.
  const panel = document.getElementById('variant-indicator');
  const title = document.getElementById('bot-panel-title');
  if (!panel) return;
  const vs = state.variantState;

  if (state.botUI) {
    if (title) title.textContent = state.botUI.name;
    const parts = [];
    if (state.botUI.description) {
      parts.push(`<p style="margin-bottom:10px">${escapeHtml(state.botUI.description)}</p>`);
    }
    if (state.botUI.specialAbilities && state.botUI.specialAbilities.length) {
      parts.push('<ul style="list-style:none;display:flex;flex-direction:column;gap:5px;">' +
        state.botUI.specialAbilities.map((a) => `<li style="font-size:12.5px">▹ ${escapeHtml(a)}</li>`).join('') + '</ul>');
    }
    if (state.botUI.difficulty) {
      parts.push(`<p style="font-size:12px;color:var(--text-muted);margin-top:10px">Difficulty: ${escapeHtml(state.botUI.difficulty)}</p>`);
    }
    if (vs && vs.message) {
      parts.push(`<p style="font-size:13px;color:var(--accent);margin-top:10px">${escapeHtml(vs.message)}</p>`);
    }
    panel.innerHTML = parts.join('') || '<p style="color:var(--text-muted)">Good luck.</p>';
    return;
  }

  // No bot (variant lab): show variant info instead.
  if (title) title.textContent = vs ? vs.variant : 'Variant';
  if (!vs) { panel.innerHTML = '<p style="color:var(--text-muted)">Standard chess rules.</p>'; return; }
  let html = '';
  if (vs.message) html += `<p style="font-size:13px;color:var(--accent)">${escapeHtml(vs.message)}</p>`;
  if (vs.pawnRequired !== undefined) html += `<p style="font-size:13px">${vs.pawnRequired ? 'Pawn move required' : 'Any piece may move'}</p>`;
  if (vs.movesLeft !== undefined) html += `<p style="font-size:13px">Moves left: ${vs.movesLeft}</p>`;
  if (vs.kingCaptured) html += `<p style="color:var(--danger)">King captured!</p>`;
  panel.innerHTML = html || '<p style="color:var(--text-muted)">Custom rules in effect.</p>';
}

function updateStatus() {
  renderGame();
}

function resign() {
  fetch(`${API}/game/${state.gameId}/resign`, { method: 'POST', headers: authHeaders() })
    .then((r) => r.json())
    .then((st) => { applyGameState(st); renderGame(); showGameOver(st); })
    .catch((err) => notify(err.message, true));
}

function restart() {
  fetch(`${API}/game/${state.gameId}/dispose`, { method: 'POST', headers: authHeaders() })
    .then(() => initGame());
}

function showGameOver(st) {
  document.getElementById('game-over-overlay').style.display = 'flex';
  const title = document.getElementById('game-over-title');
  const msg = document.getElementById('game-over-message');
  const stats = document.getElementById('game-over-stats');
  const result = st.result || state.result;
  const reason = st.reason || state.reason;
  title.textContent = result === 'win' ? 'You Win!' : result === 'loss' ? 'You Lose!' : 'Draw';
  title.style.color = result === 'win' ? 'var(--success)' : result === 'loss' ? 'var(--danger)' : 'var(--warn)';
  msg.textContent = reasonText(reason);

  // Record the result for stats/achievements — once per game only
  // (showGameOver can be re-triggered by re-renders).
  if (state._recordedGameId !== state.gameId && !state._isReplay) {
    state._recordedGameId = state.gameId;
    recordGameResult(state.botId, state.variantId, result);
    saveRecentGame(st);
  }

  // Post-game signup nudge for guests
  const nudge = document.getElementById('signup-nudge');
  if (nudge) nudge.style.display = state.user ? 'none' : 'block';

  let statsHtml = '';
  if (state.botStats) {
    statsHtml = `<div style="margin-bottom:10px"><strong>${escapeHtml(state.botUI ? state.botUI.name : 'Bot')} stats:</strong></div>`;
    for (const [k, v] of Object.entries(state.botStats)) {
      if (k === 'blunderEvents') continue;
      statsHtml += `<div style="font-size:12px;color:var(--text-muted)">• ${k}: ${v}</div>`;
    }
  }
  stats.innerHTML = statsHtml;
}

function reasonText(r) {
  const map = {
    checkmate: 'Checkmate.',
    stalemate: 'Stalemate.',
    'insufficient-material': 'Insufficient material.',
    'threefold-repetition': 'Threefold repetition.',
    resign: 'Resignation.',
    'reverse-king-captured': 'King captured.',
    'no-legal-moves': 'No legal moves.',
  };
  return map[r] || r || 'Game over.';
}

// ---- Public hooks for inline HTML ----
window.initGame = initGame;
window.gameUI = { resign, restart };
window.makePlayerMove = makePlayerMove;

// ---- Magnetic CTA ("Enter the Arena") ----
// As the cursor approaches, the button is pulled a fraction of the way
// toward it, but with a heavy smoothed follow: every animation frame it
// only closes a small share of the remaining distance, so it trails
// behind the cursor like it's glued down and struggling to reach it.
// On leave it slowly creeps back to its spot. Disabled on touch devices
// and for reduced-motion users.
function armMagneticButton() {
  const btn = document.getElementById('enter-arena-btn');
  if (!btn) return;
  if (window.matchMedia && (window.matchMedia('(hover: none)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  const RADIUS = 150;    // px from the button edge where the pull starts
  const STRENGTH = 0.22; // fraction of the offset it strains toward (weak = glued)
  const APPROACH = 0.035; // per-frame share of remaining distance while chasing
  const RETURN = 0.03;    // per-frame share while creeping back home
  let tx = 0, ty = 0;     // target offset
  let cx = 0, cy = 0;     // current (rendered) offset
  let raf = null;
  const loop = () => {
    const k = (tx === 0 && ty === 0) ? RETURN : APPROACH;
    cx += (tx - cx) * k;
    cy += (ty - cy) * k;
    if (Math.abs(tx - cx) < 0.05 && Math.abs(ty - cy) < 0.05 && tx === 0 && ty === 0) {
      cx = 0; cy = 0;
      btn.style.transform = '';
      btn.classList.remove('is-hover');
      raf = null;
      return;
    }
    btn.style.transform = `translate(${cx.toFixed(2)}px, ${cy.toFixed(2)}px)`;
    raf = requestAnimationFrame(loop);
  };
  const kick = () => { if (raf === null) raf = requestAnimationFrame(loop); };
  const onMove = (e) => {
    const r = btn.getBoundingClientRect();
    const bx = r.left + cx, by = r.top + cy; // home position (unmoved)
    const dx = e.clientX - (bx + r.width / 2), dy = e.clientY - (by + r.height / 2);
    const nx = Math.max(bx, Math.min(e.clientX, bx + r.width));
    const ny = Math.max(by, Math.min(e.clientY, by + r.height));
    const edgeDist = Math.hypot(e.clientX - nx, e.clientY - ny);
    if (edgeDist > RADIUS) { tx = 0; ty = 0; kick(); return; }
    const pull = 1 - edgeDist / RADIUS; // 0 far away -> 1 touching
    tx = dx * STRENGTH * (0.35 + 0.65 * pull);
    ty = dy * STRENGTH * (0.35 + 0.65 * pull);
    btn.classList.add('is-hover');
    kick();
  };
  window.addEventListener('pointermove', onMove, { passive: true });
  btn.addEventListener('pointerleave', () => { tx = 0; ty = 0; kick(); });
}

// ---- Site theme (light/dark) ----
// The initial theme is applied by the inline head script before first paint;
// this loader only backfills when that script could not run.
const SITE_THEME_KEY = 'uca_site_theme';
function loadSiteTheme() {
  if (document.documentElement.dataset.theme) return;
  try {
    const saved = localStorage.getItem(SITE_THEME_KEY);
    if (saved === 'dark' || saved === 'light') { document.documentElement.dataset.theme = saved; return; }
  } catch {}
  document.documentElement.dataset.theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
window.app.toggleTheme = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(SITE_THEME_KEY, next); } catch {}
};

// Start
document.addEventListener('DOMContentLoaded', () => {
  loadSiteTheme();
  loadStats();
  loadAuth();
  loadBoardTheme();
  applyBoardTheme(state.boardTheme);
  armHoldButtons();
  armMagneticButton();
  const delPw = document.getElementById('delete-password');
  if (delPw) delPw.addEventListener('input', updateDeleteHoldState);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    app.closeSettings();
    app.closeAuth();
    app.closeColorPicker();
    app.closeOpponentPicker();
    app.cancelPromotion();
  });
  router.go('home');
});
