import { validateAllBots } from '../src/core/bot-system/registry.js';
import { validateAllVariants } from '../src/core/variant-system/registry.js';
import path from 'path';

const __dirname = path.resolve();

(async () => {
  let failed = false;

  const bots = await validateAllBots(path.join(__dirname, 'src', 'bots'));
  const variants = await validateAllVariants(path.join(__dirname, 'src', 'variants'));

  console.log(`Bots: ${bots.valid} valid, ${bots.invalid} invalid`);
  for (const inv of bots.invalidBots) {
    failed = true;
    console.log(`  ! BOT ${inv.folder}: ${inv.errors.join('; ')}`);
  }

  console.log(`Variants: ${variants.valid} valid, ${variants.invalid} invalid`);
  for (const inv of variants.invalidVariants) {
    failed = true;
    console.log(`  ! VARIANT ${inv.folder}: ${inv.errors.join('; ')}`);
  }

  const fs = await import('fs');
  const manifestPath = path.join(__dirname, 'public', 'bots-manifest.json');
  try {
    const manifest = JSON.parse(await fs.promises.readFile(manifestPath, 'utf8'));
    for (const bot of manifest.bots) {
      const dir = path.join(__dirname, 'src', 'bots', bot.id);
      try { await fs.promises.stat(dir); }
      catch {
        failed = true;
        console.log(`  ! STALE MANIFEST ENTRY: bot "${bot.id}" folder missing`);
      }
    }
  } catch {
    // manifest may not exist yet — that's OK
  }

  if (failed) {
    console.log('\nVALIDATION FAILED');
    process.exit(1);
  }
  console.log('\nVALIDATION PASSED');
  process.exit(0);
})();
