// User store for accounts (signup/login + saved progress + admin management).
// Backend priority: Turso (TURSO_DATABASE_URL + TURSO_AUTH_TOKEN)
// -> Vercel Blob (BLOB_READ_WRITE_TOKEN, single index file in the
//    project-connected store) -> local JSON file (dev fallback).

import { promises as fs } from 'fs';
import path from 'path';

// ---------- Turso ----------
async function tursoQuery(sql, args = []) {
  const base = process.env.TURSO_DATABASE_URL.replace(/^libsql:\/\//, 'https://').replace(/\/$/, '');
  const resp = await fetch(`${base}/v2/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.TURSO_AUTH_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [
        { type: 'execute', stmt: { sql, args: args.map((a) => a === null || a === undefined ? { type: 'null' } : { type: 'text', value: String(a) }) } },
        { type: 'close' },
      ],
    }),
  });
  if (!resp.ok) throw new Error(`Turso HTTP ${resp.status}`);
  const data = await resp.json();
  const result = data.results?.[0]?.response?.result;
  if (!result || !result.cols) return [];
  const cols = result.cols.map((c) => c.name);
  return (result.rows || []).map((row) => {
    const obj = {};
    row.forEach((cell, i) => { obj[cols[i]] = cell.type === 'null' ? null : cell.value; });
    return obj;
  });
}

async function tursoEnsure() {
  await tursoQuery('CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE, pass_hash TEXT, salt TEXT, stats TEXT, created_at TEXT, token_version INTEGER DEFAULT 0, email_verified INTEGER DEFAULT 1)');
  // Migrations for tables created before these columns existed (ignored if present)
  try { await tursoQuery('ALTER TABLE users ADD COLUMN token_version INTEGER DEFAULT 0'); } catch {}
  try { await tursoQuery('ALTER TABLE users ADD COLUMN email_verified INTEGER DEFAULT 1'); } catch {}
  await tursoQuery('CREATE TABLE IF NOT EXISTS email_verifications (email TEXT PRIMARY KEY, token_hash TEXT, expires_at TEXT, created_at TEXT)');
}

const tursoStore = {
  async byLogin(login) {
    await tursoEnsure();
    const rows = await tursoQuery('SELECT * FROM users WHERE lower(email) = lower(?) OR lower(name) = lower(?) LIMIT 1', [login, login]);
    return rows[0] || null;
  },
  async byId(id) {
    await tursoEnsure();
    const rows = await tursoQuery('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
    return rows[0] || null;
  },
  async create(user) {
    await tursoEnsure();
    await tursoQuery('INSERT INTO users (id,name,email,pass_hash,salt,stats,created_at,token_version,email_verified) VALUES (?,?,?,?,?,?,?,?,?)',
      [user.id, user.name, user.email, user.passHash, user.salt, JSON.stringify(user.stats), user.createdAt, String(user.tokenVersion ?? 0), user.emailVerified === false ? '0' : '1']);
    return user;
  },
  async saveStats(id, stats) {
    await tursoEnsure();
    await tursoQuery('UPDATE users SET stats = ? WHERE id = ?', [JSON.stringify(stats), id]);
  },
  async listUsers() {
    await tursoEnsure();
    return tursoQuery('SELECT id, name, email, pass_hash, salt, stats, created_at, token_version FROM users ORDER BY created_at DESC', []);
  },
  async listLeaderboard(limit = 50) {
    await tursoEnsure();
    const rows = await tursoQuery('SELECT id, name, stats, created_at FROM users ORDER BY created_at ASC', []);
    return rows.map((r) => ({ id: r.id, name: r.name, stats: r.stats, createdAt: r.created_at })).slice(0, Math.max(1, Math.min(500, Number(limit) || 50)));
  },
  async deleteUser(id) {
    await tursoEnsure();
    const rows = await tursoQuery('SELECT id FROM users WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) return false;
    await tursoQuery('DELETE FROM users WHERE id = ?', [id]);
    return true;
  },
  async updateUser(id, fields) {
    await tursoEnsure();
    if (fields.name !== undefined) await tursoQuery('UPDATE users SET name = ? WHERE id = ?', [fields.name, id]);
    if (fields.passHash !== undefined) await tursoQuery('UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?', [fields.passHash, fields.salt, id]);
    if (fields.tokenVersion !== undefined) await tursoQuery('UPDATE users SET token_version = ? WHERE id = ?', [String(fields.tokenVersion), id]);
    if (fields.emailVerified !== undefined) await tursoQuery('UPDATE users SET email_verified = ? WHERE id = ?', [fields.emailVerified ? '1' : '0', id]);
  },
  async setVerification(email, tokenHash, expiresAt) {
    await tursoEnsure();
    await tursoQuery('INSERT INTO email_verifications (email, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at, created_at = excluded.created_at',
      [String(email).toLowerCase(), tokenHash, expiresAt, new Date().toISOString()]);
  },
  async getVerification(email) {
    await tursoEnsure();
    const rows = await tursoQuery('SELECT email, token_hash, expires_at FROM email_verifications WHERE email = ? LIMIT 1', [String(email).toLowerCase()]);
    return rows[0] || null;
  },
  async deleteVerification(email) {
    await tursoEnsure();
    await tursoQuery('DELETE FROM email_verifications WHERE email = ?', [String(email).toLowerCase()]);
  },
  async verifyEmail(email) {
    await tursoEnsure();
    await tursoQuery('UPDATE users SET email_verified = 1 WHERE lower(email) = lower(?)', [email]);
    await tursoQuery('DELETE FROM email_verifications WHERE email = ?', [String(email).toLowerCase()]);
  },
};

// ---------- Vercel Blob (single index file) ----------
const BLOB_INDEX = 'auth-index.json';

async function blobReadUsers() {
  const { list } = await import('@vercel/blob');
  const { blobs } = await list({ prefix: BLOB_INDEX, limit: 5 });
  const found = blobs.find((b) => b.pathname === BLOB_INDEX);
  if (!found) return [];
  const resp = await fetch(found.url, { headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` } });
  if (!resp.ok) return [];
  try { return JSON.parse(await resp.text()); } catch { return []; }
}

async function blobWriteUsers(users) {
  const { put } = await import('@vercel/blob');
  const body = JSON.stringify(users);
  await put(BLOB_INDEX, body, { access: 'private', contentType: 'application/json', allowOverwrite: true, addRandomSuffix: false });
}

const blobStore = {
  async byLogin(login) {
    const users = await blobReadUsers();
    const l = String(login).toLowerCase();
    return users.find((u) => u.email.toLowerCase() === l || u.name.toLowerCase() === l) || null;
  },
  async byId(id) {
    const users = await blobReadUsers();
    return users.find((u) => u.id === id) || null;
  },
  async create(user) {
    const users = await blobReadUsers();
    users.push(user);
    await blobWriteUsers(users);
    return user;
  },
  async saveStats(id, stats) {
    const users = await blobReadUsers();
    const u = users.find((x) => x.id === id);
    if (!u) throw new Error('User not found');
    u.stats = stats;
    await blobWriteUsers(users);
  },
  async listUsers() { return blobReadUsers(); },
  async listLeaderboard(limit = 50) {
    const users = await blobReadUsers();
    return users.map((u) => ({ id: u.id, name: u.name, stats: u.stats, createdAt: u.createdAt })).slice(0, Math.max(1, Math.min(500, Number(limit) || 50)));
  },
  async deleteUser(id) {
    const users = await blobReadUsers();
    const next = users.filter((u) => u.id !== id);
    if (next.length === users.length) return false;
    await blobWriteUsers(next);
    return true;
  },
  async updateUser(id, fields) {
    const users = await blobReadUsers();
    const u = users.find((x) => x.id === id);
    if (!u) throw new Error('User not found');
    if (fields.name !== undefined) u.name = fields.name;
    if (fields.passHash !== undefined) { u.passHash = fields.passHash; u.salt = fields.salt; }
    if (fields.tokenVersion !== undefined) u.tokenVersion = fields.tokenVersion;
    if (fields.emailVerified !== undefined) u.emailVerified = !!fields.emailVerified;
    await blobWriteUsers(users);
  },
  async setVerification(email, tokenHash, expiresAt) {
    const users = await blobReadUsers();
    const u = users.find((x) => String(x.email).toLowerCase() === String(email).toLowerCase());
    if (!u) throw new Error('User not found');
    u._verification = { tokenHash, expiresAt, createdAt: new Date().toISOString() };
    await blobWriteUsers(users);
  },
  async getVerification(email) {
    const users = await blobReadUsers();
    const u = users.find((x) => String(x.email).toLowerCase() === String(email).toLowerCase());
    if (!u || !u._verification) return null;
    return { email: u.email, token_hash: u._verification.tokenHash, expires_at: u._verification.expiresAt };
  },
  async deleteVerification(email) {
    const users = await blobReadUsers();
    const u = users.find((x) => String(x.email).toLowerCase() === String(email).toLowerCase());
    if (u) { delete u._verification; await blobWriteUsers(users); }
  },
  async verifyEmail(email) {
    const users = await blobReadUsers();
    const u = users.find((x) => String(x.email).toLowerCase() === String(email).toLowerCase());
    if (!u) throw new Error('User not found');
    u.emailVerified = true;
    delete u._verification;
    await blobWriteUsers(users);
  },
};

// ---------- Local file (dev fallback) ----------
const LOCAL_FILE = path.resolve('data', 'users.json');
async function localLoad() {
  try { return JSON.parse(await fs.readFile(LOCAL_FILE, 'utf8')); } catch { return []; }
}
async function localSave(users) {
  await fs.mkdir(path.dirname(LOCAL_FILE), { recursive: true });
  await fs.writeFile(LOCAL_FILE, JSON.stringify(users, null, 2), 'utf8');
}
const localStore = {
  async byLogin(login) {
    const users = await localLoad();
    const l = String(login).toLowerCase();
    return users.find((u) => u.email.toLowerCase() === l || u.name.toLowerCase() === l) || null;
  },
  async byId(id) {
    const users = await localLoad();
    return users.find((u) => u.id === id) || null;
  },
  async create(user) {
    const users = await localLoad();
    users.push(user);
    await localSave(users);
    return user;
  },
  async saveStats(id, stats) {
    const users = await localLoad();
    const u = users.find((x) => x.id === id);
    if (!u) throw new Error('User not found');
    u.stats = stats;
    await localSave(users);
  },
  async listUsers() { return localLoad(); },
  async listLeaderboard(limit = 50) {
    const users = await localLoad();
    return users.map((u) => ({ id: u.id, name: u.name, stats: u.stats, createdAt: u.createdAt })).slice(0, Math.max(1, Math.min(500, Number(limit) || 50)));
  },
  async deleteUser(id) {
    const users = await localLoad();
    const next = users.filter((u) => u.id !== id);
    if (next.length === users.length) return false;
    await localSave(next);
    return true;
  },
  async updateUser(id, fields) {
    const users = await localLoad();
    const u = users.find((x) => x.id === id);
    if (!u) throw new Error('User not found');
    if (fields.name !== undefined) u.name = fields.name;
    if (fields.passHash !== undefined) { u.passHash = fields.passHash; u.salt = fields.salt; }
    if (fields.tokenVersion !== undefined) u.tokenVersion = fields.tokenVersion;
    if (fields.emailVerified !== undefined) u.emailVerified = !!fields.emailVerified;
    await localSave(users);
  },
  async setVerification(email, tokenHash, expiresAt) {
    const users = await localLoad();
    const u = users.find((x) => String(x.email).toLowerCase() === String(email).toLowerCase());
    if (!u) throw new Error('User not found');
    u._verification = { tokenHash, expiresAt, createdAt: new Date().toISOString() };
    await localSave(users);
  },
  async getVerification(email) {
    const users = await localLoad();
    const u = users.find((x) => String(x.email).toLowerCase() === String(email).toLowerCase());
    if (!u || !u._verification) return null;
    return { email: u.email, token_hash: u._verification.tokenHash, expires_at: u._verification.expiresAt };
  },
  async deleteVerification(email) {
    const users = await localLoad();
    const u = users.find((x) => String(x.email).toLowerCase() === String(email).toLowerCase());
    if (u) { delete u._verification; await localSave(users); }
  },
  async verifyEmail(email) {
    const users = await localLoad();
    const u = users.find((x) => String(x.email).toLowerCase() === String(email).toLowerCase());
    if (!u) throw new Error('User not found');
    u.emailVerified = true;
    delete u._verification;
    await localSave(users);
  },
};

export function getStore() {
  if (process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN) return tursoStore;
  if (process.env.BLOB_READ_WRITE_TOKEN) return blobStore;
  return localStore;
}

export function storeKind() {
  if (process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN) return 'turso';
  if (process.env.BLOB_READ_WRITE_TOKEN) return 'blob';
  return 'local';
}

export async function listUsers() { return getStore().listUsers(); }
export async function listLeaderboard(limit = 50) { return getStore().listLeaderboard(limit); }
export async function setVerification(email, tokenHash, expiresAt) { return getStore().setVerification(email, tokenHash, expiresAt); }
export async function getVerification(email) { return getStore().getVerification(email); }
export async function deleteVerification(email) { return getStore().deleteVerification(email); }
export async function verifyEmail(email) { return getStore().verifyEmail(email); }
export async function deleteUser(id) { return getStore().deleteUser(id); }
export async function updateUser(id, fields) { return getStore().updateUser(id, fields); }
