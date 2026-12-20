// Feedback store: same backend priority as auth (Turso -> Blob -> local file).
// Entries: { id, name, message, rating, at }

import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';

const LOCAL_FILE = path.resolve('data', 'feedback.jsonl');
const BLOB_PREFIX = 'feedback/';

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
  await tursoQuery('CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, message TEXT, rating INTEGER, created_at TEXT)');
}

const tursoStore = {
  async insert(entry) {
    await tursoEnsure();
    await tursoQuery('INSERT INTO feedback (name, message, rating, created_at) VALUES (?, ?, ?, ?)',
      [entry.name, entry.message, entry.rating, entry.at]);
    return 'turso';
  },
  async list(limit = 200) {
    await tursoEnsure();
    const rows = await tursoQuery('SELECT id, name, message, rating, created_at FROM feedback ORDER BY id DESC LIMIT ?', [String(limit)]);
    return rows.map((r) => ({
      id: String(r.id),
      name: r.name,
      message: r.message,
      rating: r.rating === null || r.rating === undefined ? null : Number(r.rating),
      at: r.created_at,
    }));
  },
  async remove(id) {
    await tursoEnsure();
    const rows = await tursoQuery('SELECT id FROM feedback WHERE id = ? LIMIT 1', [String(id)]);
    if (!rows.length) return false;
    await tursoQuery('DELETE FROM feedback WHERE id = ?', [String(id)]);
    return true;
  },
};

const blobStore = {
  async insert(entry) {
    const { put } = await import('@vercel/blob');
    const fname = `${BLOB_PREFIX}${entry.at.replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 10)}.json`;
    const body = JSON.stringify(entry, null, 2);
    await put(fname, body, { access: 'private', contentType: 'application/json', allowOverwrite: false });
    return 'blob';
  },
  async _listRaw(limit = 200) {
    const { list } = await import('@vercel/blob');
    const { blobs } = await list({ prefix: BLOB_PREFIX, limit: Math.min(limit, 1000) });
    const out = [];
    for (const b of blobs) {
      try {
        const resp = await fetch(b.url, { headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` } });
        if (!resp.ok) continue;
        const parsed = JSON.parse(await resp.text());
        out.push({ ...parsed, id: parsed.id || b.pathname, _url: b.url });
      } catch {}
    }
    return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  },
  async list(limit = 200) {
    const rows = await this._listRaw(limit);
    return rows.map(({ _url, ...rest }) => rest);
  },
  async remove(id) {
    const rows = await this._listRaw(1000);
    const found = rows.find((r) => String(r.id) === String(id));
    if (!found) return false;
    const { del } = await import('@vercel/blob');
    await del(found._url);
    return true;
  },
};

async function localLoad() {
  try {
    const raw = await fs.readFile(LOCAL_FILE, 'utf8');
    return raw.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch { return []; }
}
async function localSave(entries) {
  await fs.mkdir(path.dirname(LOCAL_FILE), { recursive: true });
  await fs.writeFile(LOCAL_FILE, entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : ''), 'utf8');
}
const localStore = {
  async insert(entry) {
    const entries = await localLoad();
    entries.push(entry);
    await localSave(entries);
    return 'local';
  },
  async list(limit = 200) {
    const entries = await localLoad();
    return entries
      .map((e, i) => ({ ...e, id: e.id || `legacy-${i}` }))
      .slice(-limit)
      .reverse();
  },
  async remove(id) {
    const entries = await localLoad();
    const next = entries.filter((e, i) => String(e.id || `legacy-${i}`) !== String(id));
    if (next.length === entries.length) return false;
    await localSave(next);
    return true;
  },
};

export function getFeedbackStore() {
  if (process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN) return tursoStore;
  if (process.env.BLOB_READ_WRITE_TOKEN) return blobStore;
  return localStore;
}

export async function insertFeedback(entry) {
  const full = { id: crypto.randomUUID(), ...entry };
  const stored = await getFeedbackStore().insert(full);
  return { stored, entry: full };
}

export async function listFeedback(limit = 200) {
  return getFeedbackStore().list(limit);
}

export async function deleteFeedback(id) {
  return getFeedbackStore().remove(id);
}
