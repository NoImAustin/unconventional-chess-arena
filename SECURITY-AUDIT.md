# Security Audit — Unconventional Chess Arena

Date: 2026-12-19 · Scope: `server.js`, `src/core/**`, `public/**`, `db/schema.sql`, `package.json`, Vercel project `unconventional-chess-arena` (TempoLab team), production deployment at https://unconventional-chess-arena.vercel.app
Method: code inspection + non-destructive probes (production API checks with test accounts/feedback). No destructive testing. No code was modified during this audit.

**Overall estimated score: 58 / 100** (estimate based only on verified findings below; strong password hashing, parameterized SQL, and secret hygiene are offset by missing rate limiting, security headers, token revocation, and latent public-storage fallbacks.)

---

## 1. Authentication Security — NEEDS REVIEW · Severity: Medium
- **Finding:** Passwords are hashed with scrypt + per-user salt (good), but there is **no password reset, no email verification, no MFA**, and login errors leak account existence.
- **Evidence:** `server.js` `/api/auth/login` returns distinct `No account found` vs `Wrong password`; `/api/auth/signup` returns 409 for duplicates. Login only runs scrypt when the user exists (timing oracle). No reset/verify endpoints exist in `server.js`.
- **Impact:** Email/user enumeration; forgot-password users permanently lose accounts; credential stuffing has no lockout (see §9).
- **Fix:** Generic login errors (`Invalid email/username or password`) + dummy scrypt comparison when user is missing; add password-reset via emailed token (needs an email provider); email verification before activating accounts when signups open publicly.
- **Verification:** Probe login with known/unknown emails — responses must be identical in body and roughly in timing.

## 2. Authorization & Access Control — FAIL (game sessions) / PASS (accounts) · Severity: Medium
- **Finding:** Account-scoped routes (`/me`, `progress`, `profile`, `password`, `delete`) correctly derive the user from the verified token only — no IDOR found there. **Game sessions have no authorization at all**: anyone who obtains a session UUID can read the game, make the player's moves, and resign it.
- **Evidence:** `server.js` game routes (`/api/game/*`) never call `requireAuth`; `GameController` sessions are keyed by UUID in a Map (`src/core/game-controller.js`). Session IDs are `uuidv4` (unguessable) but bearer-by-knowledge.
- **Impact:** Leaked/shared game links allow impersonating either side; unauthenticated game creation enables spam (see §9).
- **Fix:** Bind game sessions to the account token when logged in (store `userId` on session; require matching token for move/resign/state when bound). Keep guest games allowed but short-lived.
- **Verification:** Create a bound game, attempt moves with no/wrong token from a second client — must be rejected.

## 3. Database Security — FAIL (latent) · Severity: High
- **Finding:** Turso is the primary store (good), but the Blob fallback path can write **public** objects: feedback, analytics, and — critically — the auth user index containing password hashes — if a private `put` ever fails.
- **Evidence:** `access: 'public'` fallbacks in `src/core/feedback/store.js:74`, `src/core/auth/store.js:96`, `src/core/analytics/store.js:62`. Auth index pathname is predictable (`auth-index.json`).
- **Impact:** If private Blob writes fail (SDK/permission change), password hash+salt databases and user emails become world-readable at predictable URLs → offline cracking.
- **Fix:** Remove all `public` fallbacks; fail closed (return ephemeral/500) instead. Private-only puts.
- **Verification:** Force a private-put failure in staging; confirm no public object is created and endpoint does not silently downgrade.

## 4. API Security — FAIL · Severity: High
- **Finding:** No rate limiting anywhere; permissive CORS (`app.use(cors())`); client-supplied `stats` objects are stored **unvalidated** (up to the 4MB JSON body limit) via `/api/auth/progress` and signup.
- **Evidence:** `server.js:53` (`cors()`), `:54` (`express.json({ limit: '4mb' })`); no limiter middleware in `package.json`. `progress` route stores `req.body.stats` as-is.
- **Impact:** Password brute force, signup/feedback/analytics spam, CPU-cost abuse (e.g. repeated Luke games at depth-18 Stockfish), storage abuse, and fabricated stats/achievements (leaderboard integrity) by any logged-in user with a crafted request.
- **Fix:** Rate-limit auth + creation endpoints (e.g. per-IP token bucket; Vercel WAF rate-limit rules also possible); restrict CORS origins to your domains; validate/coerce stats against a strict schema with size caps server-side.
- **Verification:** Scripted burst of login/game-create requests must start returning 429; oversized/forged stats payloads must be rejected or clamped.

## 5. API Keys & Secret Exposure — PASS · Severity: Low
- **Finding:** No real secrets found in the repo. `.env.local` (Vercel OIDC token) exists locally but is gitignored (`.env*` in `.gitignore`, `!.env.example` exception) and Vercel CLI respects ignore rules on deploy. `.env.example` contains placeholders only. Production env vars verified present: `BLOB_READ_WRITE_TOKEN`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` (values not inspected/printed).
- **Evidence:** Repo-wide scan for JWT/token patterns — only the gitignored `.env.local` and placeholder example file matched.
- **Impact:** None currently.
- **Fix:** Keep it that way; rotate the Turso/Blob tokens if they were ever pasted anywhere; consider scoped Turso tokens per subsystem.
- **Verification:** Re-run secret scan on the git index before first push (`git ls-files` + scan staged content).

## 6. Session & Token Security — FAIL · Severity: High
- **Finding:** Auth tokens are HMAC-signed, 30-day expiry (good), but **password changes do not revoke existing tokens**, and tokens are stored in `localStorage` (stealable by any future XSS).
- **Evidence:** `server.js` `signToken` (30-day `exp`, HMAC-SHA256), `verifyToken`; `public/app.js` stores `uca_auth_token` in `localStorage` (multiple sites). Password-change route does not bump any token version.
- **Impact:** A stolen token remains valid after the victim changes their password — account recovery doesn't recover the account. 30-day window is long for an account credential.
- **Fix:** Add a `tokenVersion` (or password-change timestamp) claim checked on every request; reduce expiry (e.g. 7 days) with refresh-on-activity; consider httpOnly cookies + CSRF token instead of localStorage when the backend is same-origin.
- **Verification:** Login → capture token → change password → old token must be rejected by `/api/auth/me`.

## 7. Injection Vulnerabilities — PASS · Severity: Low
- **Finding:** All Turso SQL uses bound parameters; no `child_process`/`exec`/`eval` in `src/`; bot config values are coerced with `Number(...)` before use.
- **Evidence:** Parameterized queries throughout `src/core/auth/store.js`, `src/core/feedback/store.js`, `src/core/analytics/store.js`; grep for `child_process|exec(|spawn(|eval(` in `src/` returned no matches.
- **Impact:** None identified.
- **Fix:** Keep parameterized-only policy; add a lint rule banning string-built SQL.
- **Verification:** Code review + grep in CI.

## 8. Cross-Site Attacks (XSS/CSRF/headers) — FAIL · Severity: Medium
- **Finding:** No security headers are set (no CSP, `X-Content-Type-Options`, `Strict-Transport-Security`, or frame protection). Frontend renders dynamic content via many `innerHTML` sinks (mitigated by consistent `escapeHtml` on user/server data — verified in current code). Auth uses Bearer headers (not cookies), so classic CSRF risk is low, but CORS is wildcard.
- **Evidence:** `server.js` has no `helmet`/header middleware (grep: no `Content-Security|X-Frame|Strict-Transport`); `public/app.js` uses `escapeHtml` for bot names/descriptions/moves (good), but there is no CSP defense-in-depth if a future sink misses escaping.
- **Impact:** Clickjacking (site can be framed), MIME sniffing, and any future unescaped sink becomes instant XSS → token theft from localStorage.
- **Fix:** Add headers in `server.js` (or `vercel.json`): CSP (`default-src 'self'; img-src 'self' data:; script-src 'self'` — adjust for your inline handlers), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Strict-Transport-Security`, and frame-ancestors via CSP. Scope CORS to your origins.
- **Verification:** `curl -I https://unconventional-chess-arena.vercel.app/` shows the headers; check DevTools console for CSP violations on all pages.

## 9. Rate Limiting & Abuse Prevention — FAIL · Severity: High
- **Finding:** No rate limiting, lockout, CAPTCHA, or cost controls on **any** endpoint.
- **Evidence:** No limiter dependency in `package.json`; no throttling code in `server.js`. Expensive operations reachable unauthenticated: game creation, bot moves (depth-18 Stockfish for Luke), analytics/feedback writes.
- **Impact:** Credential stuffing against login; serverless CPU cost amplification (Luke games); spam filling Turso/Blob storage.
- **Fix:** Per-IP rate limits (auth: strict; game create/move: moderate), Vercel WAF rate-limit rules as backstop, and bot-move concurrency caps in serverless.
- **Verification:** Burst scripts against staging must receive 429s; login attempts get progressively delayed/locked.

## 10. Data Protection & Encryption — PASS (with notes) · Severity: Low
- **Finding:** HTTPS enforced by Vercel; passwords stored as scrypt hashes with random salts; emails/names/stats in Turso (encrypted at rest by platform). Tokens are not logged (only generic failure messages).
- **Evidence:** `hashPassword` uses `crypto.scryptSync` + 16-byte random salt (`server.js`); Turso tables store `pass_hash`/`salt` only (`db/schema.sql`, auth store).
- **Impact:** None identified beyond §3 fallback risk.
- **Fix:** Keep; document data retention (delete account removes the Turso row — implemented via `/api/auth/delete`).
- **Verification:** Inspect Turso rows for test accounts — confirm no plaintext passwords anywhere.

## 11. File Upload Security — PASS · Severity: Low
- **Finding:** There are no file-upload endpoints at all (no avatar/image upload surface in `server.js` or the frontend).
- **Evidence:** Route inventory in `server.js` contains no multipart/upload handlers; no upload inputs in `public/index.html`.
- **Impact:** N/A.
- **Fix:** If uploads are added later: validate MIME by content, size-cap, store outside webroot/public, serve with safe content-disposition.
- **Verification:** Re-audit when upload features ship.

## 12. Third-Party Dependencies — NEEDS REVIEW · Severity: Medium
- **Finding:** `npm audit` (production deps) reports **5 vulnerabilities (1 moderate, 4 high)** — chain: `@vercel/blob` 2.x → `@vercel/oidc`/`@vercel/cli-config` → vulnerable `zod` (<4.6.6, memory exhaustion); plus `uuid <11.1.1` moderate (buffer bounds check in v3/v5/v6 `buf` path — your usage is `uuidv4` without `buf`, so practical exposure is low). `stockfish@10.0.2` is old (Stockfish 10, 2019) though pure-JS in-process.
- **Evidence:** `npm audit --omit=dev` output captured during audit; `package.json` dependency list.
- **Impact:** Low practical exploitability for the zod chain given your usage (no untrusted collection validation through those paths), but the tree is flagged and will keep flagging.
- **Fix:** Upgrade `@vercel/blob` to 3.x (breaking-change review) and `uuid` to ^11+, then re-audit; pin and re-test feedback/auth Blob paths after upgrade.
- **Verification:** `npm audit` clean (or only accepted-risk notes) + feedback/auth smoke tests against Blob store.

## 13. Server & Infrastructure Configuration — NEEDS REVIEW · Severity: Medium
- **Finding:** Wildcard CORS; no security headers (see §8); `app.listen` correctly skipped on Vercel; function `maxDuration: 60` set in `vercel.json`; no WAF/firewall rules reviewed. Production deployment protection is intentionally off (public site).
- **Evidence:** `server.js` (`cors()`, listen guard on `process.env.VERCEL`), `vercel.json` rewrites + function config.
- **Impact:** Cross-origin API access is open by design for a public game API, but combined with §4/§9 it enables abuse from anywhere. Framing/sniffing gaps per §8.
- **Fix:** Scope CORS to your domains; add headers; consider Vercel Firewall rate-limit rules for `/api/auth/*` and `/api/game/*` (free tier limits apply — verify).
- **Verification:** Preflight + simple-request checks from a foreign origin; header inspection.

## 14. Logging, Monitoring & Recovery — NEEDS REVIEW · Severity: Medium
- **Finding:** Almost no security logging: failed logins, signups, password changes, feedback writes, and admin actions are not recorded (analytics events exist for product metrics but not auth/security events). No alerting. Turso point-in-time recovery is a platform feature — not verified/configured by this codebase.
- **Evidence:** `server.js` auth routes have no audit logging (only `console.error` on feedback storage failures); analytics types are limited to product events (`src/core/analytics/store.js`).
- **Impact:** Brute-force or account-abuse activity would be invisible; incident reconstruction would rely on Vercel runtime logs (short retention).
- **Fix:** Log auth success/failure, password changes, deletions, and admin actions (no secrets/PII beyond user id + timestamp) to Turso `events` or a dedicated audit table; review weekly; confirm Turso PITR/backup settings in dashboard.
- **Verification:** Perform failed logins in staging and confirm audit rows appear; test a Turso restore point exists.

## 15. AI & LLM Security — PASS (N/A) · Severity: Low
- **Finding:** The application uses **no external LLM/AI APIs** — bots are local engines (built-in search + in-process Stockfish.js). No system prompts, no user-controlled prompt surface, no third-party AI keys.
- **Evidence:** `package.json` contains no `openai`/`anthropic`/`@ai-sdk` dependencies (grep: no matches); all bot logic is local (`src/bots/**`, `src/core/bot-system/engine.js`).
- **Impact:** Prompt-injection/jailbreak surface does not exist. Residual risk is compute abuse (see §9), not AI manipulation.
- **Fix:** If an LLM feature is added later, re-audit: server-side authorization for tool calls, output filtering, key isolation, usage caps.
- **Verification:** Dependency list + network egress review (only Turso/Blob/Vercel endpoints).

---

## Overall score: 58/100 (estimate, verified findings only)

Strong foundations: scrypt password hashing, HMAC tokens with expiry, parameterized SQL everywhere, clean secret hygiene (.env gitignored, scans clean), public OAuth-free guest play with real account option, Turso/Blob storage with fallbacks. Dragged down by: missing rate limiting, missing browser security headers, latent public-Blob fallbacks, non-revocable tokens + localStorage storage, unauthenticated game sessions, and unvalidated client-reported stats.

## Five most urgent fixes
1. **Remove all `access: 'public'` Blob fallbacks** (feedback, analytics, auth stores) — fail closed instead. *(§3)*
2. **Rate limiting** on auth + game creation/move endpoints (brute force + serverless CPU cost). *(§4/§9)*
3. **Token revocation**: token-version claim bumped on password change; shorten expiry. *(§6)*
4. **Security headers + scoped CORS** (CSP, nosniff, HSTS, frame-ancestors; replace `cors()` wildcard). *(§8/§13)*
5. **Server-side stats validation** (strict schema + size caps) before any public leaderboard/significance attaches to stored stats. *(§4)*

## Prioritized remediation checklist
- [ ] P0: Remove public Blob fallbacks in `src/core/feedback/store.js`, `src/core/auth/store.js`, `src/core/analytics/store.js`; add regression test asserting no public puts.
- [ ] P0: Rate limits (IP-based) on `/api/auth/*`, `/api/game/create`, `/api/game/:id/bot-move`; generic login errors + dummy-hash timing equalization.
- [ ] P0: Token versioning (revoke on password change/delete) + shorter token TTL; plan httpOnly-cookie migration.
- [ ] P1: Security headers via `vercel.json`/Express; scope CORS origins.
- [ ] P1: Stats payload schema validation + size caps on all auth/progress/feedback/analytics writes.
- [ ] P1: Bind game sessions to account token when logged in; expire guest sessions faster.
- [ ] P1: Upgrade `@vercel/blob` to 3.x and `uuid` to ^11+; re-run `npm audit`; regression-test Blob paths.
- [ ] P2: Auth audit logging (login success/fail, password change, deletion) to Turso; weekly review habit.
- [ ] P2: Password reset + email verification flows (needs an email provider decision); consider MFA for creator/admin.
- [ ] P2: Confirm Turso backup/PITR settings; document restore procedure; rotate tokens if any were ever pasted into chat/logs.

## Remediation applied (2026-12-19, same day)

Implemented and verified with `scripts/test-security.js` (26/26 checks pass against a local server):

- [x] **P0 public Blob fallbacks removed** — auth, feedback, analytics, and the inline feedback route now use `access: 'private'` only and fail closed (no public downgrade). Grep confirms zero `access: 'public'` in `src/` or `server.js`.
- [x] **P0 rate limiting** — per-IP token buckets in `server.js`: login 10/min, signup 5/min, feedback 20/min, analytics 240/min, game-create 60/min, move/bot-move 300/min. Verified: login burst returns 429.
- [x] **P0 generic login errors + timing equalization** — unknown user and wrong password both return `Invalid email/username or password`; a dummy scrypt runs for missing users.
- [x] **P0 token revocation** — tokens carry a `tv` (token_version) claim (7-day expiry, was 30); password change bumps `token_version` in Turso/Blob/local stores and returns a fresh token; old tokens get 401. Verified live in the probe.
- [x] **P1 security headers + scoped CORS** — CSP (`default-src 'self'` … `frame-ancestors 'none'`), `nosniff`, `X-Frame-Options: DENY`, HSTS, `Referrer-Policy`, `Permissions-Policy`. CORS allows only this site's Vercel/localhost origins. Verified via probe (foreign origin gets no ACAO header).
- [x] **P1 stats validation** — `validateStats()` enforces a strict schema: integer caps (0–1,000,000), ≤200 keys per map, ≤32KB serialized, unknown fields dropped, arrays rejected (400). JSON body limit lowered 4MB → 1MB (413 verified).
- [x] **P1 game-session binding** — games created while logged in are bound to the account; state/move/bot-move/resign/configure/dispose all enforce ownership (403 verified for no-token and wrong-token attempts). Guest games remain playable unauthenticated; the frontend sends the Bearer token on all game calls (`authHeaders()` in `public/app.js`).
- [x] **P1 dependency upgrades** — `@vercel/blob` ^3.0.0, `uuid` ^11.1.1; `npm audit --omit=dev` reports **0 vulnerabilities**.
- [x] **P2 auth audit logging** — `signup`, `login`, `login_failed`, `password_changed` events written via the analytics store (Turso/Blob/local), no passwords/tokens logged.
- [x] Schema hygiene — `db/schema.sql` now documents the `users` table incl. `token_version`.

**Still open (honest residuals):**
- Password reset / email verification / MFA: **not implemented** — needs an email provider decision (e.g. Resend) before public signups. Accounts created now have no recovery path.
- Signup still returns 409 for duplicate email/name (mild enumeration); login no longer enumerates.
- Stats are still client-reported (now schema-bounded/clamped). Client-side cheating within caps remains possible — server-side game-result recording would be needed before any competitive leaderboard.
- Tokens still live in `localStorage` (httpOnly-cookie migration deferred; CSP + escaping reduce but don't eliminate XSS token-theft risk).
- Rate limiter is per-serverless-instance in-memory; a Vercel WAF rate-limit rule is the recommended outer backstop at launch.
- Turso token scopes/backup (PITR) settings: dashboard-side, not code-verifiable here.

Revised estimate after remediation: **~82/100** (same basis: verified findings only; residuals above keep it from going higher).

## Needs manual/professional testing
- Full penetration test of auth/session flows (including serverless instance-hop session behavior).
- Load/abuse testing of rate limits under production-like traffic.
- Turso dashboard review: token scopes (consider least-privilege tokens per subsystem), PITR/backup configuration, IP allowlists if available.
- Accessibility/privacy review (data retention, GDPR-style account deletion is implemented — verify Turso row removal in prod with a test account).
- Dependency upgrade regression for `@vercel/blob` 3.x (private-access semantics changed across versions).
