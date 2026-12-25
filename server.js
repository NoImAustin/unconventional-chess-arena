/**
 * Unconventional Chess Arena — Express server.
 *
 * Serves the static frontend and exposes:
 *   GET    /api/bots              — auto-discovered bots
 *   GET    /api/bots/:id          — bot metadata + config + UI info
 *   GET    /api/variants          — auto-discovered variants
 *   POST   /api/game/create       — start a game
 *   GET    /api/game/:id/state    — current game state
 *   POST   /api/game/:id/move     — player move
 *   POST   /api/game/:id/bot-move — ask bot to move
 *   POST   /api/game/:id/resign   — resign
 *   POST   /api/game/:id/configure— configure bot mid-game
 *   GET    /api/validate          — build validation (metadata, stale refs)
 *
 * Bot discovery is filesystem-based: deleting src/bots/<id> removes the bot.
 * No bot is imported by name in the server — modules are loaded dynamically.
 */

import express from 'express';
import cors from 'cors';
import crypto from 'crypto';
import { getStore, listUsers, listLeaderboard, deleteUser, updateUser, setVerification, getVerification, deleteVerification, verifyEmail } from './src/core/auth/store.js';
import { sendVerificationEmail, mailConfigured } from './src/core/email/mailer.js';
import { listFeedback, deleteFeedback } from './src/core/feedback/store.js';
import { trackEvent, listEvents } from './src/core/analytics/store.js';
import { createRequire } from 'module';
import path from 'path';

import {
  discoverBots,
  validateBot,
  buildManifest as buildBotsManifest,
  getBotPath,
  loadBotModule,
  validateAllBots,
} from './src/core/bot-system/registry.js';

import {
  discoverVariants,
  buildManifest as buildVariantsManifest,
  loadVariantModule,
  validateAllVariants,
} from './src/core/variant-system/registry.js';

import { GameController } from './src/core/game-controller.js';
import ChessGame from './src/core/chess-engine/game.js';
import { puzzleForDate, getPuzzleByDateKey, puzzleDateKey } from './src/core/puzzles.js';

const require = createRequire(import.meta.url);
const app = express();
const PORT = process.env.PORT || 3000;

const __dirname = path.resolve();

// Scoped CORS: our own origins + Vercel preview/production domains only
const ALLOWED_ORIGINS = new Set([
  'https://unconventional-chess-arena.vercel.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    try {
      const u = new URL(origin);
      if (ALLOWED_ORIGINS.has(origin) || u.hostname.endsWith('.vercel.app')) return cb(null, true);
    } catch {}
    return cb(null, false);
  },
}));

// Security headers (defense in depth alongside frontend escaping)
app.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(express.json({ limit: '1mb' }));

// ---- Rate limiting (in-memory per instance; Vercel WAF is the outer backstop) ----
const rateBuckets = new Map();
function hitRate(key, limit, windowMs) {
  const now = Date.now();
  const arr = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) return false;
  arr.push(now);
  rateBuckets.set(key, arr);
  if (rateBuckets.size > 10000 && Math.random() < 0.02) rateBuckets.clear();
  return true;
}
function rateLimit(routeKey, limit, windowMs) {
  return (req, res, next) => {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || 'unknown';
    if (!hitRate(routeKey + ':' + ip, limit, windowMs)) {
      return res.status(429).json({ error: 'Too many requests — slow down a bit' });
    }
    next();
  };
}
app.use('/api/auth/login', rateLimit('login', 10, 60000));
app.use('/api/auth/signup', rateLimit('signup', 5, 60000));
app.use('/api/auth/verify-email', rateLimit('verify-email', 20, 60000));
app.use('/api/auth/resend-verification', rateLimit('resend-verification', 5, 60000));
app.use('/api/feedback', rateLimit('feedback', 20, 60000));
app.use('/api/analytics', rateLimit('analytics', 240, 60000));
app.use('/api/game/create', rateLimit('game-create', 60, 60000));
app.use('/api/game', (req, res, next) => {
  if (req.path.endsWith('/bot-move')) return rateLimit('bot-move', 300, 60000)(req, res, next);
  if (req.path.endsWith('/move')) return rateLimit('move', 300, 60000)(req, res, next);
  next();
});

// ---- Static frontend ----
const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));

// ---- Bot + Variant discovery ----
const botsDir = path.join(__dirname, 'src', 'bots');
const variantsDir = path.join(__dirname, 'src', 'variants');

let botsCache = [];
let botsCacheTime = 0;
const BOTS_CACHE_MS = 2000; // rediscover every 2s (deletion reflects quickly)

async function getBots(force = false) {
  const now = Date.now();
  if (!force && botsCache.length && now - botsCacheTime < BOTS_CACHE_MS) {
    return botsCache;
  }
  const list = await discoverBots(botsDir);
  // Strip internal paths from public response
  botsCache = list.map((b) => {
    const { path: p, folderName, ...rest } = b;
    return rest;
  });
  botsCacheTime = now;
  return botsCache;
}

async function getVariants(force = false) {
  const list = await discoverVariants(variantsDir);
  return list.map((v) => {
    const { path: p, folderName, ...rest } = v;
    return rest;
  });
}

// ---- Game controller ----
const controller = new GameController({
  botLoader: async (id) => loadBotModule(botsDir, id),
  variantLoader: async (id) => loadVariantModule(variantsDir, id),
});

// ---- API routes ----

app.get('/api/bots', async (_req, res) => {
  try {
    const bots = await getBots();
    res.json({ bots, total: bots.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/bots/:id', async (req, res) => {
  try {
    const bots = await getBots(true);
    const bot = bots.find((b) => b.id === req.params.id);
    if (!bot) return res.status(404).json({ error: 'Bot not found' });
    const botDir = getBotPath(botsDir, req.params.id);
    const validation = await validateBot(botDir);
    // Load metadata + config for detail
    const fs = await import('fs');
    const metadata = JSON.parse(await fs.promises.readFile(path.join(botDir, 'metadata.json'), 'utf8'));
    const config = JSON.parse(await fs.promises.readFile(path.join(botDir, 'config.json'), 'utf8'));
    res.json({ ...bot, metadata, config, valid: validation.valid, errors: validation.errors });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/variants', async (_req, res) => {
  try {
    const variants = await getVariants();
    res.json({ variants, total: variants.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- Daily Puzzle + Game Review Coach ----
app.get('/api/daily-puzzle', async (req, res) => {
  try {
    const dateKey = typeof req.query.date === 'string' ? req.query.date : puzzleDateKey(new Date());
    const puzzle = getPuzzleByDateKey(dateKey) || puzzleForDate(new Date());
    const game = new ChessGame(puzzle.fen);
    res.json({
      id: puzzle.id,
      title: puzzle.title,
      hint: puzzle.hint,
      goal: puzzle.goal,
      fen: puzzle.fen,
      board: game.board(),
      turn: game.turn(),
      legalMoves: game.moves(),
      verboseMoves: game.moves({ verbose: true }),
      dateKey: puzzle.dateKey,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/daily-puzzle/check', async (req, res) => {
  try {
    const { dateKey, from, to } = req.body || {};
    const puzzle = getPuzzleByDateKey(dateKey || puzzleDateKey(new Date())) || puzzleForDate(new Date());
    const game = new ChessGame(puzzle.fen);
    const core = (s) => String(s || '').replace(/[+#]$/, '');
    const verbose = game.moves({ verbose: true });
    const candidates = verbose.filter((m) => m.from === from && m.to === to);
    const correct = candidates.some((m) => core(m.san) === core(puzzle.solution));
    res.json({ correct, solution: correct ? puzzle.solution : null, title: puzzle.title });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/game/:id/review', async (req, res) => {
  try {
    const session = await controller.getSession(req.params.id);
    if (!session) return res.status(404).json({ error: 'Game not found' });
    if (!(await checkGameBinding(req, res, session))) return;
    const review = await controller.reviewSession(req.params.id);
    res.json(review);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/game/create', async (req, res) => {
  try {
    const { variantId = 'standard', playerColor = 'w', botConfig = {} } = req.body || {};
    let { botId, mystery = false } = req.body || {};
    // Mystery Opponent: server picks the real bot; client never sees it until game over.
    if (mystery || botId === 'mystery') {
      const all = await getBots(true);
      const pick = all[Math.floor(Math.random() * all.length)];
      if (!pick) throw new Error('No bots available');
      botId = pick.id;
      mystery = true;
    }
    const userId = await optionalAuthUserId(req);
    const state = await controller.createSession({ variantId, botId, playerColor, botConfig, userId: userId || undefined, mystery });
    res.json(state);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/game/:id/state', async (req, res) => {
  const session = await controller.getSession(req.params.id);
  if (!session) return res.status(404).json({ error: 'Game not found' });
  if (!(await checkGameBinding(req, res, session))) return;
  // Single source of truth for public game state (verbose moves etc.)
  res.json(controller._publicState(session));
});

app.post('/api/game/:id/choose-secret', async (req, res) => {
  try {
    const session = await controller.getSession(req.params.id);
    if (!session) return res.status(404).json({ error: 'Game not found' });
    if (!(await checkGameBinding(req, res, session))) return;
    const { square } = req.body || {};
    const state = await controller.chooseSecret(req.params.id, session.playerColor, square);
    res.json(state);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/game/:id/move', async (req, res) => {
  try {
    const session = await controller.getSession(req.params.id);
    if (session && !(await checkGameBinding(req, res, session))) return;
    const { san } = req.body || {};
    if (!san && san !== null) return res.status(400).json({ error: 'Missing san' });
    const state = await controller.playerMove(req.params.id, san);
    res.json(state);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/game/:id/bot-move', async (req, res) => {
  try {
    const session = await controller.getSession(req.params.id);
    if (session && !(await checkGameBinding(req, res, session))) return;
    const state = await controller.botMove(req.params.id);
    res.json(state);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/game/:id/resign', async (req, res) => {
  try {
    const session = await controller.getSession(req.params.id);
    if (session && !(await checkGameBinding(req, res, session))) return;
    const state = await controller.resign(req.params.id);
    res.json(state);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/game/:id/configure', async (req, res) => {
  try {
    const session = await controller.getSession(req.params.id);
    if (session && !(await checkGameBinding(req, res, session))) return;
    const { config } = req.body || {};
    const state = await controller.configureBot(req.params.id, config);
    res.json(state);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/game/:id/dispose', async (req, res) => {
  const session = await controller.getSession(req.params.id);
  if (session && !(await checkGameBinding(req, res, session))) return;
  await controller.disposeSession(req.params.id);
  res.json({ ok: true });
});

// ---- Auth (signup / login / saved progress) ----
const authSecret = () => process.env.AUTH_SECRET || process.env.BLOB_READ_WRITE_TOKEN || process.env.TURSO_AUTH_TOKEN || '';

function signToken(userId, tokenVersion = 0) {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 7;
  const payload = Buffer.from(JSON.stringify({ id: userId, exp, tv: tokenVersion })).toString('base64url');
  const sig = crypto.createHmac('sha256', authSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  try {
    const [payload, sig] = String(token || '').split('.');
    if (!payload || !sig) return null;
    const expected = crypto.createHmac('sha256', authSecret()).update(payload).digest('base64url');
    const a = Buffer.from(sig), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.exp || Date.now() > data.exp) return null;
    return data;
  } catch { return null; }
}

function tokenVersionOf(record) {
  if (!record) return 0;
  const v = record.tokenVersion ?? record.token_version ?? 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// Resolve the authenticated user record (or null). Always loads the record
// so token-version revocation (password change) takes effect immediately.
async function resolveAuthUser(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return null;
  const data = verifyToken(token);
  if (!data || !data.id) return null;
  try {
    const record = await getStore().byId(data.id);
    if (!record) return null;
    if ((data.tv ?? 0) !== tokenVersionOf(record)) return null;
    return record;
  } catch { return null; }
}

async function getAuthUser(req, res) {
  const record = await resolveAuthUser(req);
  if (!record) { res.status(401).json({ error: 'Please log in again' }); return null; }
  return record;
}

// Optional auth for game binding: valid token -> userId, else null (guest)
async function optionalAuthUserId(req) {
  const record = await resolveAuthUser(req).catch(() => null);
  return record ? record.id : null;
}

// If a game session is bound to an account, only that account may act on it
async function checkGameBinding(req, res, session) {
  if (session && session.userId) {
    const uid = await optionalAuthUserId(req);
    if (uid !== session.userId) {
      res.status(403).json({ error: 'This game belongs to another account — log in with that account' });
      return false;
    }
  }
  return true;
}

function validateStats(stats) {
  if (stats === null || stats === undefined) return null;
  if (typeof stats !== 'object' || Array.isArray(stats)) return undefined; // invalid marker
  try { if (JSON.stringify(stats).length > 32768) return undefined; } catch { return undefined; }
  const intIn = (v, max = 1000000) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.floor(n))) : 0;
  };
  const countMap = (o) => {
    const out = {};
    if (o && typeof o === 'object' && !Array.isArray(o)) {
      for (const [k, v] of Object.entries(o).slice(0, 200)) {
        if (typeof k === 'string' && k.length <= 60) out[k] = intIn(v);
      }
    }
    return out;
  };
  // Server-side achievement allowlist mirror (kept in sync with the client
  // definitions in public/app.js). Unknown ids are dropped on save.
  const ALLOWED_ACHIEVEMENT_IDS = new Set([
    'first-win', 'five-wins', 'ten-wins', 'twentyfive-wins', 'fifty-wins',
    'bot-collector', 'bot-safari', 'master-of-all', 'house-breaker',
    'centurion', 'marathon', 'variant-explorer',
    'blunderfish-bane', 'kingless-conqueror', 'chaos-tamer', 'pacifist-overcome',
    'final-boss-down', 'impossible-made-possible', 'time-traveler-tamed', 'evolution-slayer',
    'secret-pip-slayer', 'secret-austin-win', 'secret-luke-win', 'secret-secret-queen-win', 'secret-250-moves',
  ]);
  const achievements = {};
  if (stats.achievements && typeof stats.achievements === 'object' && !Array.isArray(stats.achievements)) {
    for (const [k, v] of Object.entries(stats.achievements).slice(0, 100)) {
      if (typeof k === 'string' && k.length <= 60 && ALLOWED_ACHIEVEMENT_IDS.has(k) && v && typeof v === 'object') {
        achievements[k] = { unlocked: !!v.unlocked, at: intIn(v.at, 4102444800000) };
      }
    }
  }
  return {
    playerName: typeof stats.playerName === 'string' ? stats.playerName.slice(0, 30) : 'Player',
    gamesPlayed: intIn(stats.gamesPlayed),
    gamesWon: intIn(stats.gamesWon),
    gamesLost: intIn(stats.gamesLost),
    gamesDrawn: intIn(stats.gamesDrawn),
    winsByBot: countMap(stats.winsByBot),
    lossesByBot: countMap(stats.lossesByBot),
    variantsPlayed: countMap(stats.variantsPlayed),
    totalMoves: intIn(stats.totalMoves),
    achievements,
  };
}

// ---- Display-name filter ----
// Blocks profanity/slurs in usernames, including common obfuscations
// (leet substitutions, separators, repeated letters). Deliberately
// word-boundary aware so ordinary names containing a blocked substring
// (e.g. "Scunthorpe") are not rejected; compacted forms are also checked
// so "f.u.c.k" style names are caught.
const BLOCKED_NAME_WORDS = new Set([
  'fuck', 'fucks', 'fucked', 'fucking', 'fucker', 'fuckers', 'motherfucker', 'motherfuckers',
  'shit', 'shits', 'shitty', 'bullshit', 'shithead',
  'bitch', 'bitches', 'bitching',
  'asshole', 'assholes', 'arsehole',
  'bastard', 'bastards',
  'dick', 'dicks', 'cock', 'cocks', 'pussy', 'pussies', 'cunt', 'cunts',
  'whore', 'whores', 'slut', 'sluts', 'retard', 'retards', 'retarded',
  'nigger', 'niggers', 'nigga', 'niggas', 'faggot', 'faggots', 'fag', 'fags',
  'porn', 'porno', 'sex', 'sexual', 'nude', 'nudes',
  'kill yourself', 'kys', 'die', 'suicide',
]);
// Slurs/profanity severe enough to block even when embedded in a longer
// token (e.g. "xfuckx", "fuckyou"). Ordinary names that merely contain
// these letters as part of a different word are still allowed via the
// word-boundary pass above unless the collapsed form matches exactly.
const BLOCKED_NAME_SUBSTRINGS = [
  'fuck', 'motherfucker', 'nigger', 'nigga', 'cunt', 'faggot',
  'kys', 'kill yourself', 'killurself',
];
const ALLOWED_NAME_SUBSTRINGS = new Set([
  'scunthorpe', 'penistone', 'hitchcock', 'peacock', 'hancock', 'cockburn',
  'assassin', 'passion', 'compass', 'chessex', 'susse x', 'essex',
  'michigan', 'chick', 'hick',
]);
function normalizeNameForFilter(name) {
  return String(name || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[013457!|]/g, (c) => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '!': 'i', '|': 'i' }[c] || c))
    .replace(/[@]/g, 'a')
    .replace(/[$]/g, 's')
    .replace(/vv/g, 'w');
}
function nameIsBlocked(name) {
  const normalized = normalizeNameForFilter(name);
  const words = normalized.split(/[^a-z]+/).filter(Boolean);
  const compact = words.join('');
  const collapse = (s) => s.replace(/(.)\1{2,}/g, '$1$1');
  const collapsedWords = words.map(collapse);
  const collapsedCompact = collapse(compact);
  const phrases = ['kill yourself', 'kys'];
  if (phrases.some((p) => normalized.includes(p))) return true;
  const wordSet = new Set([...words, ...collapsedWords]);
  for (const w of BLOCKED_NAME_WORDS) {
    if (w.includes(' ')) continue;
    if (wordSet.has(w) || wordSet.has(collapse(w))) return true;
    // Compacted whole-name check catches separators/leet between letters
    if (compact === w || collapsedCompact === collapse(w)) return true;
  }
  for (const sub of BLOCKED_NAME_SUBSTRINGS) {
    if (compact.includes(sub) && !ALLOWED_NAME_SUBSTRINGS.has(compact)) return true;
    if (collapsedCompact.includes(sub) && !ALLOWED_NAME_SUBSTRINGS.has(collapsedCompact)) return true;
  }
  return false;
}
function nameFilterError(name) {
  return nameIsBlocked(name) ? 'That name contains language we do not allow. Please choose another.' : null;
}

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}

function publicUser(record) {
  if (!record) return null;
  let stats = record.stats ?? null;
  if (typeof stats === 'string') { try { stats = JSON.parse(stats); } catch { stats = null; } }
  const verifiedRaw = record.emailVerified ?? record.email_verified;
  return { id: record.id, name: record.name, email: record.email, stats, emailVerified: verifiedRaw === undefined ? true : Boolean(Number(verifiedRaw)), createdAt: record.created_at || record.createdAt || null };
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

async function issueVerification(email, name) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24).toISOString();
  await setVerification(email, hashToken(token), expiresAt);
  const sent = await sendVerificationEmail({ to: email, name, token });
  return { token, sent, devToken: sent && sent.devToken ? sent.devToken : token };
}

// (requireAuth superseded by async getAuthUser above, which also enforces
// token-version revocation after password changes.)

app.post('/api/auth/signup', async (req, res) => {
  try {
    const { name, email, password, stats } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (cleanName.length < 2 || cleanName.length > 30) return res.status(400).json({ error: 'Name must be 2-30 characters' });
    const blockedName = nameFilterError(cleanName);
    if (blockedName) return res.status(400).json({ error: blockedName });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) return res.status(400).json({ error: 'Enter a valid email' });
    if (!password || String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    const store = getStore();
    if (await store.byLogin(cleanEmail) || await store.byLogin(cleanName)) {
      return res.status(409).json({ error: 'An account with that email or name already exists — try logging in' });
    }
    const cleanStats = validateStats(stats);
    if (stats != null && cleanStats === undefined) return res.status(400).json({ error: 'Invalid stats format' });
    const salt = crypto.randomBytes(16).toString('hex');
    const user = {
      id: crypto.randomUUID(),
      name: cleanName,
      email: cleanEmail,
      passHash: hashPassword(password, salt),
      salt,
      tokenVersion: 0,
      stats: cleanStats,
      createdAt: new Date().toISOString(),
    };
    user.emailVerified = false;
    await store.create(user);
    let emailSent = false;
    let devToken = null;
    try {
      const issued = await issueVerification(cleanEmail, cleanName);
      emailSent = Boolean(issued.sent && issued.sent.sent);
      if (issued.sent && issued.sent.devToken) devToken = issued.sent.devToken;
    } catch (err) {
      console.error('Verification email failed:', err.message);
    }
    void trackEvent('signup', {});
    if (!mailConfigured() && process.env.NODE_ENV !== 'production') {
      // Local dev without a mail provider: surface the token for the
      // developer running the server (never sent in production).
      return res.json({ ok: true, pendingVerification: true, emailSent, devMode: true, devToken: devToken || null, user: publicUser(user) });
    }
    return res.json({ ok: true, pendingVerification: true, emailSent, user: publicUser(user) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { login, password } = req.body || {};
    if (!login || !password) return res.status(400).json({ error: 'Email/username and password required' });
    const store = getStore();
    const record = await store.byLogin(String(login).trim());
    // Generic failure + dummy hash for missing users (no enumeration/timing oracle)
    if (!record) {
      hashPassword(password, '00'.repeat(16));
      void trackEvent('login_failed', {});
      return res.status(401).json({ error: 'Invalid email/username or password' });
    }
    const storedHash = record.passHash || record.pass_hash;
    const candidate = hashPassword(password, record.salt);
    const a = Buffer.from(candidate), b = Buffer.from(String(storedHash || ''));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      void trackEvent('login_failed', {});
      return res.status(401).json({ error: 'Invalid email/username or password' });
    }
    const verifiedRaw = record.emailVerified ?? record.email_verified;
    const isVerified = verifiedRaw === undefined ? true : Boolean(Number(verifiedRaw));
    if (!isVerified) {
      void trackEvent('login_unverified', {});
      return res.status(403).json({ error: 'Please verify your email first. Check your inbox for the verification link.', needsVerification: true });
    }
    void trackEvent('login', {});
    return res.json({ ok: true, token: signToken(record.id, tokenVersionOf(record)), user: publicUser(record) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/auth/me', async (req, res) => {
  const record = await getAuthUser(req, res);
  if (!record) return;
  return res.json({ user: publicUser(record) });
});

app.post('/api/auth/progress', async (req, res) => {
  const authUser = await getAuthUser(req, res);
  if (!authUser) return;
  try {
    const { stats } = req.body || {};
    if (!stats || typeof stats !== 'object') return res.status(400).json({ error: 'Stats object required' });
    const validated = validateStats(stats);
    if (validated === undefined) return res.status(400).json({ error: 'Invalid stats format' });
    await getStore().saveStats(authUser.id, validated);
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---- Account management (logged-in user) ----
app.post('/api/auth/profile', async (req, res) => {
  const authUser = await getAuthUser(req, res);
  if (!authUser) return;
  const userId = authUser.id;
  try {
    const { name } = req.body || {};
    const cleanName = String(name || '').trim();
    if (cleanName.length < 2 || cleanName.length > 30) return res.status(400).json({ error: 'Name must be 2-30 characters' });
    const blockedName = nameFilterError(cleanName);
    if (blockedName) return res.status(400).json({ error: blockedName });
    const store = getStore();
    const existing = await store.byLogin(cleanName);
    if (existing && existing.id !== userId) return res.status(409).json({ error: 'That name is taken' });
    await updateUser(userId, { name: cleanName });
    const record = await store.byId(userId);
    return res.json({ ok: true, user: publicUser(record) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/password', async (req, res) => {
  const record = await getAuthUser(req, res);
  if (!record) return;
  const userId = record.id;
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });
    const storedHash = record.passHash || record.pass_hash;
    const candidate = hashPassword(currentPassword || '', record.salt);
    const a = Buffer.from(candidate), b = Buffer.from(String(storedHash || ''));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Current password is wrong' });
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const newTv = tokenVersionOf(record) + 1;
    await updateUser(userId, { passHash: hashPassword(newPassword, salt), salt, tokenVersion: newTv });
    void trackEvent('password_changed', {});
    // Fresh token with the bumped version; all older tokens are now revoked
    return res.json({ ok: true, token: signToken(userId, newTv) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/delete', async (req, res) => {
  const record = await getAuthUser(req, res);
  if (!record) return;
  const userId = record.id;
  try {
    const { password } = req.body || {};
    const storedHash = record.passHash || record.pass_hash;
    const candidate = hashPassword(password || '', record.salt);
    const a = Buffer.from(candidate), b = Buffer.from(String(storedHash || ''));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Wrong password' });
    }
    await deleteUser(userId);
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---- Leaderboard (public, accounts only; ranked by bots beaten) ----
app.get('/api/leaderboard', async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
    const rows = await listLeaderboard(500);
    const entries = rows.map((r) => {
      let stats = r.stats ?? null;
      if (typeof stats === 'string') { try { stats = JSON.parse(stats); } catch { stats = null; } }
      const winsByBot = (stats && stats.winsByBot && typeof stats.winsByBot === 'object') ? stats.winsByBot : {};
      const botsBeaten = Object.keys(winsByBot).length;
      const wins = Object.values(winsByBot).reduce((a, b) => a + (Number(b) || 0), 0);
      return {
        id: r.id,
        name: r.name,
        botsBeaten,
        wins,
        gamesPlayed: Number(stats?.gamesPlayed) || 0,
        winRate: stats?.gamesPlayed ? Math.round((Number(stats.gamesWon || 0) / Number(stats.gamesPlayed)) * 1000) / 10 : 0,
        createdAt: r.createdAt || null,
      };
    }).filter((e) => e.gamesPlayed > 0 && !/\b(qa|test|tester|secprobe|browserqa|probe)\b/i.test(String(e.name || '')));
    entries.sort((a, b) => b.botsBeaten - a.botsBeaten || b.wins - a.wins || b.gamesPlayed - a.gamesPlayed || String(a.name).localeCompare(String(b.name)));
    const top = entries.slice(0, limit);
    const me = await resolveAuthUser(req).catch(() => null);
    return res.json({ entries: top, total: entries.length, meId: me ? me.id : null });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/verify-email', async (req, res) => {
  try {
    const { email, token } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !token) return res.status(400).json({ error: 'Email and token are required' });
    const record = await getStore().byLogin(cleanEmail);
    if (!record) return res.status(400).json({ error: 'Invalid or expired verification link' });
    const stored = await getVerification(cleanEmail);
    if (!stored || !stored.token_hash) return res.status(400).json({ error: 'Invalid or expired verification link' });
    const expiresAt = stored.expires_at || stored.expiresAt;
    if (expiresAt && Date.now() > new Date(expiresAt).getTime()) {
      await deleteVerification(cleanEmail);
      return res.status(400).json({ error: 'This verification link has expired. Request a new one.' });
    }
    const candidate = hashToken(token);
    const a = Buffer.from(candidate);
    const b = Buffer.from(String(stored.token_hash));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(400).json({ error: 'Invalid or expired verification link' });
    }
    await verifyEmail(cleanEmail);
    const fresh = await getStore().byId(record.id);
    void trackEvent('email_verified', {});
    return res.json({ ok: true, token: signToken(record.id, tokenVersionOf(fresh || record)), user: publicUser(fresh || record) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/resend-verification', async (req, res) => {
  try {
    const { email } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) return res.status(400).json({ error: 'Email required' });
    const record = await getStore().byLogin(cleanEmail);
    // Generic response regardless of account existence (no enumeration).
    if (record) {
      const verifiedRaw = record.emailVerified ?? record.email_verified;
      const isVerified = verifiedRaw === undefined ? true : Boolean(Number(verifiedRaw));
      if (!isVerified) {
        try { await issueVerification(cleanEmail, record.name); } catch (err) { console.error('Resend verification failed:', err.message); }
      }
    }
    void trackEvent('verification_resent', {});
    return res.json({ ok: true, message: 'If that email needs verification, a new link is on its way.' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---- Analytics (lightweight, Turso/Blob/local — see src/core/analytics) ----
app.post('/api/analytics', async (req, res) => {
  try {
    const { type, meta } = req.body || {};
    if (!type || typeof type !== 'string') return res.status(400).json({ error: 'type required' });
    // Only allow our known event types (no arbitrary junk)
    const allowed = ['page_view', 'game_started', 'game_finished', 'signup', 'login', 'feedback'];
    if (!allowed.includes(type)) return res.status(400).json({ error: 'unknown event type' });
    await trackEvent(type, meta && typeof meta === 'object' ? meta : {});
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---- Feedback (Help & Feedback in settings) ----
// With TURSO_DATABASE_URL + TURSO_AUTH_TOKEN set (e.g. on Vercel), feedback is
// stored in Turso; otherwise appended to data/feedback.jsonl locally.
app.post('/api/feedback', async (req, res) => {
  try {
    const { name, message, rating } = req.body || {};
    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Message is required' });
    }
    const entry = {
      name: String(name || 'Anonymous').slice(0, 80),
      message: message.trim().slice(0, 2000),
      rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null,
      at: new Date().toISOString(),
    };

    const tursoUrl = process.env.TURSO_DATABASE_URL;
    const tursoToken = process.env.TURSO_AUTH_TOKEN;
    if (tursoUrl && tursoToken) {
      try {
        const base = tursoUrl.replace(/^libsql:\/\//, 'https://').replace(/\/$/, '');
        const resp = await fetch(`${base}/v2/pipeline`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tursoToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requests: [
              { type: 'execute', stmt: { sql: 'CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, message TEXT, rating INTEGER, created_at TEXT)', args: [] } },
              {
                type: 'execute',
                stmt: {
                  sql: 'INSERT INTO feedback (name, message, rating, created_at) VALUES (?, ?, ?, ?)',
                  args: [
                    { type: 'text', value: entry.name },
                    { type: 'text', value: entry.message },
                    entry.rating === null ? { type: 'null' } : { type: 'integer', value: String(entry.rating) },
                    { type: 'text', value: entry.at },
                  ],
                },
              },
              { type: 'close' },
            ],
          }),
        });
        if (!resp.ok) throw new Error(`Turso HTTP ${resp.status}`);
        return res.json({ ok: true, stored: 'turso' });
      } catch (err) {
        console.error('Feedback Turso save failed, falling back to file:', err.message);
      }
    }

    if (process.env.BLOB_READ_WRITE_TOKEN) {
      try {
        const { put } = await import('@vercel/blob');
        const fname = `feedback/${entry.at.replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 10)}.json`;
        const body = JSON.stringify(entry, null, 2);
        await put(fname, body, { access: 'private', contentType: 'application/json', allowOverwrite: false });
        return res.json({ ok: true, stored: 'blob' });
      } catch (err) {
        console.error('Feedback Blob save failed, falling back:', err.message);
      }
    }

    try {
      const fs = await import('fs');
      const dataDir = path.join(__dirname, 'data');
      await fs.promises.mkdir(dataDir, { recursive: true });
      await fs.promises.appendFile(path.join(dataDir, 'feedback.jsonl'), JSON.stringify(entry) + '\n', 'utf8');
      return res.json({ ok: true, stored: 'local' });
    } catch {
      // Read-only filesystem (e.g. Vercel without Turso) — accept the feedback
      // gracefully instead of erroring; persistence needs Turso in production.
      return res.json({ ok: true, stored: 'ephemeral' });
    }
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ---- Build validation ----
app.get('/api/validate', async (_req, res) => {
  try {
    const botsValidation = await validateAllBots(botsDir);
    const variantsValidation = await validateAllVariants(variantsDir);
    res.json({
      bots: botsValidation,
      variants: variantsValidation,
      allValid: botsValidation.allValid && variantsValidation.allValid,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- Fallback to index.html for client-side routing ----
app.get('*', (_req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

// Listen only outside Vercel serverless (Vercel imports the exported app)
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Unconventional Chess Arena listening on http://localhost:${PORT}`);
  });
}

export default app;
