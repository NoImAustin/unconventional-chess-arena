// Game-session snapshot store.
// Game sessions used to live only in process memory, so on Vercel a cold
// start (or a different serverless instance) lost the game and the frontend
// got "Session not found" mid-game. Snapshots are now persisted with the
// same backend priority as auth/feedback: Turso -> Vercel Blob -> local file.
// Only JSON-safe snapshot data is stored here; engines/bots are rebuilt.

import { promises as fs } from 'fs';
import path from 'path';

const LOCAL_DIR = path.resolve('data', 'sessions');
const BLOB_PREFIX = 'sessions/';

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
  await tursoQuery('CREATE TABLE IF NOT EXISTS game_sessions (id TEXT PRIMARY KEY, data TEXT, updated_at TEXT)');
}

const tursoStore = {
  async save(id, snapshot) {
    await tursoEnsure();
    const now = new Date().toISOString();
    await tursoQuery(
      'INSERT INTO game_sessions (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
      [id, JSON.stringify(snapshot), now],
    );
  },
  async load(id) {
    await tursoEnsure();
    const rows = await tursoQuery('SELECT data FROM game_sessions WHERE id = ? LIMIT 1', [id]);
    if (!rows.length) return null;
    try { return JSON.parse(rows[0].data); } catch { return null; }
  },
  async remove(id) {
    await tursoEnsure();
    await tursoQuery('DELETE FROM game_sessions WHERE id = ?', [id]);
  },
};

function blobPath(id) {
  return `${BLOB_PREFIX}${id}.json`;
}

const blobStore = {
  async save(id, snapshot) {
    const { put } = await import('@vercel/blob');
    await put(blobPath(id), JSON.stringify(snapshot), {
      access: 'private',
      contentType: 'application/json',
      allowOverwrite: true,
      addRandomSuffix: false,
    });
  },
  async load(id) {
    const { list } = await import('@vercel/blob');
    const { blobs } = await list({ prefix: blobPath(id), limit: 5 });
    const found = blobs.find((b) => b.pathname === blobPath(id));
    if (!found) return null;
    const resp = await fetch(found.url, { headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` } });
    if (!resp.ok) return null;
    try { return JSON.parse(await resp.text()); } catch { return null; }
  },
  async remove(id) {
    const { del, list } = await import('@vercel/blob');
    const { blobs } = await list({ prefix: blobPath(id), limit: 5 });
    const found = blobs.find((b) => b.pathname === blobPath(id));
    if (found) await del(found.url);
  },
};

function localFile(id) {
  return path.join(LOCAL_DIR, `${id}.json`);
}

const localStore = {
  async save(id, snapshot) {
    await fs.mkdir(LOCAL_DIR, { recursive: true });
    await fs.writeFile(localFile(id), JSON.stringify(snapshot), 'utf8');
  },
  async load(id) {
    try { return JSON.parse(await fs.readFile(localFile(id), 'utf8')); } catch { return null; }
  },
  async remove(id) {
    try { await fs.unlink(localFile(id)); } catch {}
  },
};

export function getSessionStore() {
  if (process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN) return tursoStore;
  if (process.env.BLOB_READ_WRITE_TOKEN) return blobStore;
  return localStore;
}

export async function saveSessionSnapshot(id, snapshot) {
  try { await getSessionStore().save(id, snapshot); } catch { /* in-memory copy still serves local dev */ }
}

export async function loadSessionSnapshot(id) {
  try { return await getSessionStore().load(id); } catch { return null; }
}

export async function removeSessionSnapshot(id) {
  try { await getSessionStore().remove(id); } catch {}
}
