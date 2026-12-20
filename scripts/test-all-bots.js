// QA script: plays a few moves against every bot via the HTTP API and
// verifies each bot replies with a legal move and the game progresses.
// Run while the dev server is up:  node scripts/test-all-bots.js
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const PER_BOT_TIMEOUT_MS = 35000;

async function fetchJson(url, opts = {}, timeoutMs = PER_BOT_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal });
    const text = await r.text();
    let body;
    try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 200) }; }
    return { status: r.status, ok: r.ok, body };
  } finally { clearTimeout(t); }
}

const post = (path, data) => fetchJson(BASE + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: data ? JSON.stringify(data) : undefined,
});

async function playVsBot(botId) {
  let r = await post('/api/game/create', { variantId: 'standard', botId, playerColor: 'w' });
  if (!r.ok) return { botId, pass: false, why: `create ${r.status} ${JSON.stringify(r.body).slice(0, 160)}` };
  let g = r.body;
  const movesSeen = [];
  for (let round = 0; round < 4; round++) {
    if (g.status !== 'active') break;
    if (g.turn !== 'w') return { botId, pass: false, why: `expected white turn, got ${g.turn}` };
    const san = (g.verboseMoves || []).find((m) => !m.pass)?.san || (g.legalMoves || [])[0];
    if (!san) return { botId, pass: false, why: 'no legal player move offered' };
    r = await post(`/api/game/${g.id}/move`, { san });
    if (!r.ok) return { botId, pass: false, why: `player move ${san} rejected ${r.status}` };
    g = r.body;
    movesSeen.push(san);
    if (g.status !== 'active') break;
    r = await post(`/api/game/${g.id}/bot-move`, {});
    if (!r.ok) return { botId, pass: false, why: `bot-move ${r.status} ${JSON.stringify(r.body).slice(0, 200)}` };
    g = r.body;
    const botSan = g.lastBotMoveSan || (g.history[g.history.length - 1] || {}).san;
    if (!botSan) return { botId, pass: false, why: 'bot returned no move (lastBotMoveSan missing)' };
    movesSeen.push(botSan);
    if (g.status === 'active' && g.turn !== 'w') {
      return { botId, pass: false, why: `turn stuck at ${g.turn} after bot move` };
    }
  }
  // resign to clean up server session
  await post(`/api/game/${g.id}/resign`, {}).catch(() => {});
  return { botId, pass: true, moves: movesSeen.join(' ') };
}

async function main() {
  const r = await fetchJson(BASE + '/api/bots');
  const bots = (r.body.bots || []).map((b) => b.id);
  console.log(`Testing ${bots.length} bots against ${BASE} ...\n`);
  let failed = 0;
  for (const id of bots) {
    const started = Date.now();
    try {
      const res = await playVsBot(id);
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      if (res.pass) console.log(`PASS ${id} (${secs}s)  moves: ${res.moves}`);
      else { failed++; console.log(`FAIL ${id}: ${res.why}`); }
    } catch (e) {
      failed++;
      console.log(`FAIL ${id}: exception ${e.name === 'AbortError' ? 'TIMEOUT' : e.message}`);
    }
  }
  console.log(`\n${bots.length - failed}/${bots.length} bots passed`);
  process.exit(failed ? 1 : 0);
}
main();
