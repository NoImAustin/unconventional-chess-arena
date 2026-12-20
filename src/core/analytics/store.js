// Lightweight product analytics store (page views, games, signups).
// Backend priority mirrors auth/feedback: Turso -> Vercel Blob -> local file.

import { promises as fs } from 'fs';
import path from 'path';

const LOCAL_FILE = path.resolve('data', 'events.jsonl');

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
  if (!result) return [];
  const cols = (result.cols || []).map((c) => c.name);
  return (result.rows || []).map((row) => {
    const obj = {};
    row.forEach((cell, i) => { obj[cols[i]] = cell.type === 'null' ? null : cell.value; });
    return obj;
  });
}

async function tursoEnsure() {
  await tursoQuery('CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT, meta TEXT, created_at TEXT)');
}

const tursoStore = {
  async insert(event) {
    await tursoEnsure();
    await tursoQuery('INSERT INTO events (type, meta, created_at) VALUES (?, ?, ?)',
      [event.type, JSON.stringify(event.meta || {}), event.at]);
  },
  async list(limit = 1000) {
    await tursoEnsure();
    const rows = await tursoQuery('SELECT type, meta, created_at FROM events ORDER BY id DESC LIMIT ?', [String(limit)]);
    return rows.map((r) => {
      let meta = {};
      try { meta = JSON.parse(r.meta || '{}'); } catch {}
      return { type: r.type, meta, at: r.created_at };
    });
  },
};

const blobStore = {
  async insert(event) {
    const { put } = await import('@vercel/blob');
    const fname = `events/${event.at.replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 10)}.json`;
    const body = JSON.stringify(event);
    await put(fname, body, { access: 'private', contentType: 'application/json', allowOverwrite: false });
  },
  async list(limit = 1000) {
    const { list } = await import('@vercel/blob');
    const { blobs } = await list({ prefix: 'events/', limit: Math.min(limit, 1000) });
    const events = await Promise.all(blobs.map(async (b) => {
      try {
        const resp = await fetch(b.url, { headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` } });
        if (!resp.ok) return null;
        return JSON.parse(await resp.text());
      } catch { return null; }
    }));
    return events.filter(Boolean).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  },
};

const localStore = {
  async insert(event) {
    await fs.mkdir(path.dirname(LOCAL_FILE), { recursive: true });
    await fs.appendFile(LOCAL_FILE, JSON.stringify(event) + '\n', 'utf8');
  },
  async list(limit = 1000) {
    try {
      const raw = await fs.readFile(LOCAL_FILE, 'utf8');
      return raw.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).slice(-limit).reverse();
    } catch { return []; }
  },
};

export function getAnalyticsStore() {
  if (process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN) return tursoStore;
  if (process.env.BLOB_READ_WRITE_TOKEN) return blobStore;
  return localStore;
}

export async function trackEvent(type, meta = {}) {
  const event = { type: String(type).slice(0, 60), meta: meta || {}, at: new Date().toISOString() };
  try { await getAnalyticsStore().insert(event); } catch { /* analytics must never break the app */ }
  return event;
}

export async function listEvents(limit = 1000) {
  try { return await getAnalyticsStore().list(limit); } catch { return []; }
}
