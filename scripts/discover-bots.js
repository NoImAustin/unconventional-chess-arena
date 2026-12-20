import { buildManifest } from '../src/core/bot-system/registry.js';
import path from 'path';

const __dirname = path.resolve();
const botsDir = path.join(__dirname, 'src', 'bots');
const outPath = path.join(__dirname, 'public', 'bots-manifest.json');

(async () => {
  try {
    const manifest = await buildManifest(botsDir, outPath);
    console.log(`[discover:bots] ${manifest.total} bots discovered, ${manifest.invalidCount} invalid`);
    if (manifest.invalid.length) {
      for (const inv of manifest.invalid) {
        console.log(`  ! ${inv.folder}: ${inv.errors.join('; ')}`);
      }
    }
    process.exit(0);
  } catch (err) {
    console.error('[discover:bots] ERROR', err);
    process.exit(1);
  }
})();
