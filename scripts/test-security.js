// Security regression probe (non-destructive; uses its own throwaway account).
// Run against a locally running server: node scripts/test-security.js [baseUrl]
const BASE = process.argv[2] || 'http://localhost:3000';
let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}
async function req(path, opts = {}) {
  const r = await fetch(BASE + path, opts);
  let body = null;
  try { body = await r.json(); } catch {}
  return { status: r.status, headers: r.headers, body };
}
const json = (o, token) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(o),
});

async function main() {
  // 1. Security headers
  const home = await req('/');
  const csp = home.headers.get('content-security-policy') || '';
  check('CSP header present', csp.includes("default-src 'self'") && csp.includes("frame-ancestors 'none'"), csp.slice(0, 60) + '…');
  check('nosniff header', home.headers.get('x-content-type-options') === 'nosniff');
  check('X-Frame-Options DENY', home.headers.get('x-frame-options') === 'DENY');
  check('HSTS header', (home.headers.get('strict-transport-security') || '').includes('max-age='));

  // 2. CORS scoping
  const evil = await fetch(BASE + '/api/bots', { headers: { Origin: 'https://evil.example.com' } });
  check('CORS rejects foreign origin', !evil.headers.get('access-control-allow-origin'), String(evil.headers.get('access-control-allow-origin')));
  const good = await fetch(BASE + '/api/bots', { headers: { Origin: 'http://localhost:3000' } });
  check('CORS allows own origin', good.headers.get('access-control-allow-origin') === 'http://localhost:3000');

  // 3. Generic login errors (no enumeration)
  const e1 = await req('/api/auth/login', json({ login: 'nosuchuser_xyz@example.com', password: 'whatever1' }));
  const stamp = Date.now();
  const email = `secprobe${stamp}@example.com`;
  const su = await req('/api/auth/signup', json({ name: `Sec${stamp}`, email, password: 'probe-pass-1' }));
  check('signup works', su.status === 200 && !!su.body.token, `status ${su.status}`);
  const login = await req('/api/auth/login', json({ login: email, password: 'probe-pass-1' }));
  const token1 = login.body.token;
  check('login works', login.status === 200 && !!token1);
  const e2 = await req('/api/auth/login', json({ login: email, password: 'wrong-password' }));
  check('generic login error (unknown user)', e1.status === 401 && e1.body.error === 'Invalid email/username or password', e1.body.error);
  check('generic login error (wrong password)', e2.status === 401 && e2.body.error === e1.body.error, e2.body.error);

  // 4. Token revocation on password change
  const me1 = await req('/api/auth/me', { headers: { Authorization: `Bearer ${token1}` } });
  check('/me with fresh token', me1.status === 200);
  const pw = await req('/api/auth/password', json({ currentPassword: 'probe-pass-1', newPassword: 'probe-pass-2' }, token1));
  check('password change returns fresh token', pw.status === 200 && !!pw.body.token);
  const meOld = await req('/api/auth/me', { headers: { Authorization: `Bearer ${token1}` } });
  check('old token revoked after password change', meOld.status === 401, `status ${meOld.status}`);
  const meNew = await req('/api/auth/me', { headers: { Authorization: `Bearer ${pw.body.token}` } });
  check('new token works', meNew.status === 200);
  const token2 = pw.body.token;

  // 5. Stats validation/clamping
  const forged = await req('/api/auth/progress', json({
    stats: { playerName: 'X', gamesPlayed: 999999999, gamesWon: -50, winsByBot: { a: 'notanumber', b: 1e12 }, achievements: { x: { unlocked: 1, at: 'now' } }, evil: '<script>' },
  }, token2));
  check('forged stats accepted-but-sanitized', forged.status === 200);
  const meStats = await req('/api/auth/me', { headers: { Authorization: `Bearer ${token2}` } });
  const s = meStats.body.user.stats;
  check('stats clamped to caps', s.gamesPlayed === 1000000 && s.gamesWon === 0 && s.winsByBot.b === 1000000 && s.winsByBot.a === 0, JSON.stringify(s).slice(0, 120));
  check('unknown stats fields dropped', !('evil' in s));
  const badStats = await req('/api/auth/progress', json({ stats: [1, 2, 3] }, token2));
  check('array stats rejected', badStats.status === 400, `status ${badStats.status}`);

  // 6. Game-session binding
  const g = await req('/api/game/create', json({ variantId: 'standard', botId: 'blunderfish', playerColor: 'w' }, token2));
  check('bound game created', g.status === 200 && !!g.body.id, `status ${g.status}`);
  const gid = g.body.id;
  const mvNoAuth = await req(`/api/game/${gid}/move`, json({ san: 'e4' }));
  check('move without token on bound game -> 403', mvNoAuth.status === 403, `status ${mvNoAuth.status}`);
  const mvAuth = await req(`/api/game/${gid}/move`, json({ san: 'e4' }, token2));
  check('move with owner token ok', mvAuth.status === 200, `status ${mvAuth.status} ${mvAuth.body.error || ''}`);
  const rsNoAuth = await req(`/api/game/${gid}/resign`, json({}, null));
  check('resign without token on bound game -> 403', rsNoAuth.status === 403, `status ${rsNoAuth.status}`);
  const dispNoAuth = await req(`/api/game/${gid}/dispose`, json({}));
  check('dispose without token on bound game -> 403', dispNoAuth.status === 403, `status ${dispNoAuth.status}`);

  // 7. Guest games still work unauthenticated
  const gg = await req('/api/game/create', json({ variantId: 'standard', botId: 'blunderfish', playerColor: 'w' }));
  const gm = await req(`/api/game/${gg.body.id}/move`, json({ san: 'e4' }));
  check('guest game playable without account', gg.status === 200 && gm.status === 200);

  // 8. Rate limiting (login) — must eventually 429
  let got429 = false;
  for (let i = 0; i < 15; i++) {
    const r = await req('/api/auth/login', json({ login: email, password: 'nope-nope' }));
    if (r.status === 429) { got429 = true; break; }
  }
  check('login rate limit kicks in (429)', got429);

  // 9. Oversized JSON body rejected (413 from express.json 1mb cap)
  const big = await fetch(BASE + '/api/auth/progress', { ...json({ stats: { blob: 'x'.repeat(1500000) } }, token2) });
  check('oversized body rejected (413)', big.status === 413, `status ${big.status}`);

  console.log(failures ? `\n${failures} FAILURES` : '\nALL SECURITY CHECKS PASSED');
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error('PROBE ERROR:', e.message); process.exit(2); });
