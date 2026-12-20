// Bot Registry + Automatic Discovery.
// Scans src/bots/*/metadata.json to build the list of available bots.
// No bot is imported or registered by name anywhere in the core app.
// Deleting src/bots/<id>/ removes the bot automatically on the next
// discovery run (or next server restart, since discovery reads the FS).
// Validation:
//   - metadata.json must exist and be valid JSON
//   - metadata must have: id, name, description, difficulty
//   - bot.js must exist
//   - config.json must exist (may be {})

import { promises as fs } from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const REQUIRED_METADATA_FIELDS = ['id', 'name', 'description', 'difficulty'];
const REQUIRED_FILES = ['bot.js', 'metadata.json', 'config.json'];

// Resolve the bots directory. Defaults to src/bots relative to the project root.
export function resolveBotsDir(customDir) {
  if (customDir) return path.resolve(customDir);
  // Allow override via env; fall back to <cwd>/src/bots
  return path.resolve(process.env.BOTS_DIR || path.join(process.cwd(), 'src', 'bots'));
}

// Validate a single bot folder.
export async function validateBot(botDir) {
  const errors = [];
  const metaPath = path.join(botDir, 'metadata.json');
  const configPath = path.join(botDir, 'config.json');
  const botPath = path.join(botDir, 'bot.js');

  let metadata;
  try {
    const raw = await fs.readFile(metaPath, 'utf8');
    metadata = JSON.parse(raw);
  } catch (err) {
    errors.push(`metadata.json missing or invalid JSON: ${err.message}`);
    return { valid: false, errors, metadata: null, id: path.basename(botDir) };
  }

  for (const field of REQUIRED_METADATA_FIELDS) {
    if (!(field in metadata)) {
      errors.push(`metadata.json missing required field: ${field}`);
    }
  }

  // id must match folder name for consistency
  const folderId = path.basename(botDir);
  if (metadata.id && metadata.id !== folderId) {
    errors.push(`metadata.id "${metadata.id}" does not match folder name "${folderId}"`);
  }

  for (const file of REQUIRED_FILES) {
    try {
      await fs.stat(path.join(botDir, file));
    } catch {
      errors.push(`missing required file: ${file}`);
    }
  }

  // config.json must be valid JSON if present
  try {
    const raw = await fs.readFile(configPath, 'utf8');
    JSON.parse(raw);
  } catch (err) {
    errors.push(`config.json invalid JSON: ${err.message}`);
  }

  return {
    valid: errors.length === 0,
    errors,
    metadata,
    id: metadata.id || folderId,
  };
}

// Discover all bots in the bots directory. Returns sorted BotInfo[].
// Invalid bots are reported but not included (so one bad bot doesn't kill the app).
export async function discoverBots(botsDir) {
  botsDir = resolveBotsDir(botsDir);
  let entries;
  try {
    entries = await fs.readdir(botsDir, { withFileTypes: true });
  } catch (err) {
    // No bots directory yet — return empty, don't crash.
    return [];
  }

  const folders = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('_'))
    .map((e) => path.join(botsDir, e.name));

  const bots = [];
  const invalid = [];

  for (const folder of folders) {
    const result = await validateBot(folder);
    if (result.valid) {
      bots.push({
        id: result.metadata.id,
        name: result.metadata.name,
        description: result.metadata.description,
        difficulty: result.metadata.difficulty,
        category: result.metadata.category || 'standard',
        icon: result.metadata.icon || 'bot',
        specialAbilities: result.metadata.specialAbilities || [],
        elo: result.metadata.elo ?? null,
        tags: result.metadata.tags || [],
        version: result.metadata.version || '1.0.0',
        author: result.metadata.author || '',
        path: folder,
        folderName: path.basename(folder),
      });
    } else {
      invalid.push({ folder: path.basename(folder), errors: result.errors });
    }
  }

  // Sort: featured first, then by name
  bots.sort((a, b) => {
    const aFeat = a.tags.includes('featured') ? 0 : 1;
    const bFeat = b.tags.includes('featured') ? 0 : 1;
    if (aFeat !== bFeat) return aFeat - bFeat;
    return a.name.localeCompare(b.name);
  });

  // Attach invalid list for diagnostics (not part of public bot list)
  bots._invalid = invalid;
  return bots;
}

// Build a manifest suitable for serving to the frontend.
// Writes bots-manifest.json next to the bots dir (or to outPath).
export async function buildManifest(botsDir, outPath) {
  botsDir = resolveBotsDir(botsDir);
  const bots = await discoverBots(botsDir);
  const invalid = bots._invalid || [];
  const publicBots = bots.map(({ path, folderName, _invalid, ...rest }) => rest);

  const manifest = {
    generatedAt: new Date().toISOString(),
    total: publicBots.length,
    invalidCount: invalid.length,
    bots: publicBots,
    invalid,
  };

  if (outPath) {
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, JSON.stringify(manifest, null, 2), 'utf8');
  }
  return manifest;
}

// Absolute path to a bot's folder by id.
export function getBotPath(botsDir, id) {
  return path.resolve(resolveBotsDir(botsDir), id);
}

// Dynamically load a bot's bot.js module. Returns the default export class.
// Caller must handle missing module gracefully.
export async function loadBotModule(botsDir, id) {
  const botPath = path.resolve(resolveBotsDir(botsDir), id, 'bot.js');
  try {
    const mod = await import(pathToFileURL(botPath).href);
    return mod.default || mod;
  } catch (err) {
    throw new BotError(`Failed to load bot "${id}": ${err.message}`, 'MODULE_LOAD_FAILED');
  }
}

// Validate ALL bots and report. Used by build validation / tests.
export async function validateAllBots(botsDir) {
  botsDir = resolveBotsDir(botsDir);
  const bots = await discoverBots(botsDir);
  const invalid = bots._invalid || [];
  return {
    total: bots.length,
    valid: bots.length,
    invalid: invalid.length,
    invalidBots: invalid,
    allValid: invalid.length === 0,
  };
}

export class BotError extends Error {
  constructor(message, code = 'BOT_ERROR') {
    super(message);
    this.name = 'BotError';
    this.code = code;
  }
}

export default {
  discoverBots,
  validateBot,
  buildManifest,
  getBotPath,
  loadBotModule,
  validateAllBots,
  resolveBotsDir,
};
