// QA/achievement script: plays real games against bots via the HTTP API
// (depth-2 search as White) until each bot is beaten, appending every
// finished game to public/beat-results.jsonl for the frontend stats system.
// Usage:
//   node scripts/beat-all-bots.js                          (all bots)
//   BOTS=blunderfish,chaos-engine node scripts/beat-all-bots.js   (subset)
//   GRIND=1 node scripts/beat-all-bots.js                  (+ fast resign
//        games so total finished games reaches 100 for the Centurion achievement)
import { Chess } from 'chess.js';
import fs from 'fs';
import path from 'path';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const RESULTS = path.resolve('public', 'beat-results.jsonl');
const MAX_ATTEMPTS = Number(process.env.MAX_ATTEMPTS || 8);
const VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

function evaluate(chess) {
  let s = 0;
  for (const row of chess.board()) for (const sq of row) {
    if (!sq) continue;
    s += (sq.color === 'w' ? 1 : -1) * (VALUES[sq.type] || 0);
  }
  return s;
}

function chooseMove(fen) {
  const root = new Chess(fen);
  const moves = root.moves({ verbose: true });
  let best = null, bestScore = -Infinity;
  for (const m of moves) {
    const c1 = new Chess(fen);
    c1.move(m.san);
    let score;
    if (c1.isCheckmate()) score = 999999;
    else if (c1.isGameOver()) score = -50000;
    else {
      const replies = c1.moves({ verbose: true });
      let worst = Infinity;
      for (const r of replies) {
        const c2 = new Chess(c1.fen());
        c2.move(r.san);
        const s = c2.isCheckmate() ? -999999 : evaluate(c2);
        if (s < worst) worst = s;
      }
      score = worst === Infinity ? evaluate(c1) : worst;
    }
    score += Math.random() * 0.5;
    if (score > bestScore) { bestScore = score; best = m.san; }
  }
  return best;
}

async function api(pathname, data) {
  const r = await fetch(BASE + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 200) }; }
  if (!r.ok) throw new Error(`${pathname} -> ${r.status} ${JSON.stringify(body).slice(0, 200)}`);
  return body;
}

function record(botId, result) {
  fs.appendFileSync(RESULTS, JSON.stringify({ botId, variantId: 'standard', result }) + '\n', 'utf8');
}

async function playGame(botId) {
  let g = await api('/api/game/create', { variantId: 'standard', botId, playerColor: 'w' });
  for (let ply = 0; ply < 300 && g.status === 'active'; ply++) {
    if (g.turn === 'w') {
      const san = chooseMove(g.fen);
      g = await api(`/api/game/${g.id}/move`, { san });
    } else {
      g = await api(`/api/game/${g.id}/bot-move`, {});
    }
  }
  if (g.status === 'active') {
    g = await api(`/api/game/${g.id}/resign`, {});
  }
  return g; // {result: win|loss|draw}
}

async function main() {
  const listRes = await (await fetch(BASE + '/api/bots')).json();
  let ids = (listRes.bots || []).map((b) => b.id);
  if (process.env.BOTS) {
    const wanted = process.env.BOTS.split(',').map((s) => s.trim()).filter(Boolean);
    ids = ids.filter((id) => wanted.includes(id));
  }
  const unbeaten = [];
  for (const botId of ids) {
    let won = false;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS && !won; attempt++) {
      const t0 = Date.now();
      const g = await playGame(botId);
      record(botId, g.result);
      console.log(`${g.result.toUpperCase()} vs ${botId} (attempt ${attempt}, ${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      won = g.result === 'win';
    }
    if (!won) unbeaten.push(botId);
    console.log(won ? `  -> BEATEN: ${botId}` : `  -> NOT beaten: ${botId}`);
  }

  if (process.env.GRIND === '1') {
    const existing = fs.existsSync(RESULTS) ? fs.readFileSync(RESULTS, 'utf8').trim().split('\n').filter(Boolean).length : 0;
    const baseline = 3; // games already in the browser profile when this was written
    let needed = Math.max(0, 100 - (existing + baseline));
    console.log(`Grind: ${existing} recorded + ${baseline} baseline, need ${needed} more to reach 100`);
    while (needed-- > 0) {
      const g = await api('/api/game/create', { variantId: 'standard', botId: 'chaos-engine', playerColor: 'w' });
      await api(`/api/game/${g.id}/resign`, {});
      record('chaos-engine', 'loss');
    }
    console.log('Grind done');
  }

  console.log(unbeaten.length ? `UNBEATEN: ${unbeaten.join(', ')}` : 'ALL REQUESTED BOTS BEATEN');
  process.exit(unbeaten.length ? 1 : 0);
}
main().catch((e) => { console.error('FAILED:', e.message); process.exit(2); });
