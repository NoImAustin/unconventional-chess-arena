// QA script: plays a few moves in every variant (with a bot) via the HTTP API.
// Run while dev server is up: node scripts/test-all-variants.js
const BASE = process.env.BASE_URL || 'http://localhost:3000';

async function post(path, data) {
  const r = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 300) }; }
  return { status: r.status, ok: r.ok, body };
}

async function playVariant(variantId, botId) {
  let r = await post('/api/game/create', { variantId, botId, playerColor: 'w' });
  if (!r.ok) return { variantId, botId, pass: false, why: `create ${r.status} ${JSON.stringify(r.body).slice(0, 200)}` };
  let g = r.body;
  const seen = [];
  for (let guard = 0; guard < 16 && g.status === 'active'; guard++) {
    if (g.turn === 'w') {
      const moves = g.verboseMoves || [];
      const passOnly = moves.length === 1 && moves[0].pass;
      const san = passOnly ? null : (moves.find((m) => !m.pass)?.san ?? (g.legalMoves || []).find(Boolean) ?? null);
      r = await post(`/api/game/${g.id}/move`, { san });
      if (!r.ok) return { variantId, botId, pass: false, why: `player move san=${san} -> ${r.status} ${JSON.stringify(r.body).slice(0, 200)}` };
      g = r.body;
      seen.push(san === null ? '(pass)' : san);
    } else if (g.turn === 'b' && g.botId) {
      r = await post(`/api/game/${g.id}/bot-move`, {});
      if (!r.ok) return { variantId, botId, pass: false, why: `bot-move ${r.status} ${JSON.stringify(r.body).slice(0, 200)}` };
      g = r.body;
      const last = (g.history || [])[(g.history || []).length - 1];
      if (last) seen.push(last.san);
      // Double Trouble: bot may still be to move (second move) — loop handles it.
      if (seen.length >= 6 && g.turn === 'w') break;
    } else break;
  }
  await post(`/api/game/${g.id}/resign`, {}).catch(() => {});
  const ok = seen.length >= 2;
  return { variantId, botId, pass: ok, why: ok ? '' : `only ${seen.length} half-moves seen`, moves: seen.join(' ') };
}

async function main() {
  const combos = [
    ['standard', 'chaos-engine'],
    ['pawn-alternator', 'opening-addict'],      // history() path inside variant
    ['pawn-alternator', 'defensive-fortress'],  // history() path inside variant
    ['pawn-alternator', 'knightmare'],          // bot restricted vs pawn rule (fallback expected)
    ['reverse-chess', 'chaos-engine'],
    ['circular-chess', 'blunderfish'],          // Stockfish bot on nonstandard engine
    ['circular-chess', 'pacifist'],
    ['double-trouble', 'the-bully'],
    ['infection-chess', 'material-hoarder'],
  ];
  let failed = 0;
  for (const [v, b] of combos) {
    try {
      const res = await playVariant(v, b);
      if (res.pass) console.log(`PASS ${v} + ${b}  moves: ${res.moves}`);
      else { failed++; console.log(`FAIL ${v} + ${b}: ${res.why}`); }
    } catch (e) {
      failed++;
      console.log(`FAIL ${v} + ${b}: exception ${e.message}`);
    }
  }
  console.log(`\n${combos.length - failed}/${combos.length} variant combos passed`);
  process.exit(failed ? 1 : 0);
}
main();
