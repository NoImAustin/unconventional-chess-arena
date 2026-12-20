import { describe, it, expect } from 'vitest';
import { promises as fs } from 'fs';
import path from 'path';
import { discoverBots, validateAllBots } from '../src/core/bot-system/registry.js';
import { discoverVariants, validateAllVariants } from '../src/core/variant-system/registry.js';

const ROOT = path.resolve(__dirname, '..');
const BOTS_DIR = path.join(ROOT, 'src', 'bots');
const VARIANTS_DIR = path.join(ROOT, 'src', 'variants');

describe('Build validation', () => {
  it('all bots have valid metadata and required files', async () => {
    const res = await validateAllBots(BOTS_DIR);
    expect(res.allValid).toBe(true);
    expect(res.total).toBeGreaterThan(0);
  });

  it('all variants have valid metadata and required files', async () => {
    const res = await validateAllVariants(VARIANTS_DIR);
    expect(res.allValid).toBe(true);
    expect(res.total).toBeGreaterThan(0);
  });

  it('folder deletion: removing a bot folder removes it from discovery', async () => {
    const tmp = path.join(BOTS_DIR, 'deletion-test-bot-123');
    await fs.mkdir(tmp, { recursive: true });
    await fs.writeFile(path.join(tmp, 'metadata.json'), JSON.stringify({
      id: 'deletion-test-bot-123', name: 'Deletion Test', description: 'x', difficulty: 'easy',
    }), 'utf8');
    await fs.writeFile(path.join(tmp, 'config.json'), '{}', 'utf8');
    await fs.writeFile(path.join(tmp, 'bot.js'), 'export default class { selectMove() { return null; } }', 'utf8');

    let before = await discoverBots(BOTS_DIR);
    expect(before.some((b) => b.id === 'deletion-test-bot-123')).toBe(true);

    await fs.rm(tmp, { recursive: true, force: true });

    let after = await discoverBots(BOTS_DIR);
    expect(after.some((b) => b.id === 'deletion-test-bot-123')).toBe(false);
  });

  it('discovery tolerates a missing bots directory', async () => {
    const empty = await discoverBots(path.join(ROOT, 'src', 'nonexistent-bots'));
    expect(Array.isArray(empty)).toBe(true);
    expect(empty.length).toBe(0);
  });
});
