import { buildManifest } from '../src/core/variant-system/registry.js';
import path from 'path';

const __dirname = path.resolve();
const variantsDir = path.join(__dirname, 'src', 'variants');
const outPath = path.join(__dirname, 'public', 'variants-manifest.json');

(async () => {
  try {
    const manifest = await buildManifest(variantsDir, outPath);
    console.log(`[discover:variants] ${manifest.total} variants discovered, ${manifest.invalidCount} invalid`);
    if (manifest.invalid.length) {
      for (const inv of manifest.invalid) {
        console.log(`  ! ${inv.folder}: ${inv.errors.join('; ')}`);
      }
    }
    process.exit(0);
  } catch (err) {
    console.error('[discover:variants] ERROR', err);
    process.exit(1);
  }
})();
