// Variant Registry + Automatic Discovery.
// Mirrors the bot registry. Scans src/variants/*/metadata.json.

import { promises as fs } from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const REQUIRED_METADATA_FIELDS = ['id', 'name', 'description'];
const REQUIRED_FILES = ['engine.js', 'metadata.json', 'config.json'];

export function resolveVariantsDir(customDir) {
  if (customDir) return path.resolve(customDir);
  return path.resolve(process.env.VARIANTS_DIR || path.join(process.cwd(), 'src', 'variants'));
}

export async function validateVariant(variantDir) {
  const errors = [];
  const metaPath = path.join(variantDir, 'metadata.json');
  const configPath = path.join(variantDir, 'config.json');
  const enginePath = path.join(variantDir, 'engine.js');

  let metadata;
  try {
    const raw = await fs.readFile(metaPath, 'utf8');
    metadata = JSON.parse(raw);
  } catch (err) {
    errors.push(`metadata.json missing or invalid JSON: ${err.message}`);
    return { valid: false, errors, metadata: null, id: path.basename(variantDir) };
  }

  for (const field of REQUIRED_METADATA_FIELDS) {
    if (!(field in metadata)) errors.push(`metadata.json missing required field: ${field}`);
  }

  const folderId = path.basename(variantDir);
  if (metadata.id && metadata.id !== folderId) {
    errors.push(`metadata.id "${metadata.id}" does not match folder name "${folderId}"`);
  }

  for (const file of REQUIRED_FILES) {
    try { await fs.stat(path.join(variantDir, file)); }
    catch { errors.push(`missing required file: ${file}`); }
  }

  try {
    const raw = await fs.readFile(configPath, 'utf8');
    JSON.parse(raw);
  } catch (err) {
    errors.push(`config.json invalid JSON: ${err.message}`);
  }

  return { valid: errors.length === 0, errors, metadata, id: metadata.id || folderId };
}

export async function discoverVariants(variantsDir) {
  variantsDir = resolveVariantsDir(variantsDir);
  let entries;
  try {
    entries = await fs.readdir(variantsDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const folders = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('_'))
    .map((e) => path.join(variantsDir, e.name));

  const variants = [];
  const invalid = [];

  for (const folder of folders) {
    const result = await validateVariant(folder);
    if (result.valid) {
      variants.push({
        id: result.metadata.id,
        name: result.metadata.name,
        description: result.metadata.description,
        category: result.metadata.category || 'variant',
        icon: result.metadata.icon || 'variant',
        difficulty: result.metadata.difficulty || 'n/a',
        rulesSummary: result.metadata.rulesSummary || '',
        tags: result.metadata.tags || [],
        version: result.metadata.version || '1.0.0',
        path: folder,
        folderName: path.basename(folder),
      });
    } else {
      invalid.push({ folder: path.basename(folder), errors: result.errors });
    }
  }

  variants.sort((a, b) => {
    const aFeat = a.tags.includes('featured') ? 0 : 1;
    const bFeat = b.tags.includes('featured') ? 0 : 1;
    if (aFeat !== bFeat) return aFeat - bFeat;
    return a.name.localeCompare(b.name);
  });

  variants._invalid = invalid;
  return variants;
}

export async function buildManifest(variantsDir, outPath) {
  variantsDir = resolveVariantsDir(variantsDir);
  const variants = await discoverVariants(variantsDir);
  const invalid = variants._invalid || [];
  const publicVariants = variants.map(({ path, folderName, _invalid, ...rest }) => rest);
  const manifest = {
    generatedAt: new Date().toISOString(),
    total: publicVariants.length,
    invalidCount: invalid.length,
    variants: publicVariants,
    invalid,
  };
  if (outPath) {
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, JSON.stringify(manifest, null, 2), 'utf8');
  }
  return manifest;
}

export function getVariantPath(variantsDir, id) {
  return path.resolve(resolveVariantsDir(variantsDir), id);
}

export async function loadVariantModule(variantsDir, id) {
  const enginePath = path.resolve(resolveVariantsDir(variantsDir), id, 'engine.js');
  try {
    const mod = await import(pathToFileURL(enginePath).href);
    return mod.default || mod;
  } catch (err) {
    throw new VariantError(`Failed to load variant "${id}": ${err.message}`, 'MODULE_LOAD_FAILED');
  }
}

export async function validateAllVariants(variantsDir) {
  variantsDir = resolveVariantsDir(variantsDir);
  const variants = await discoverVariants(variantsDir);
  const invalid = variants._invalid || [];
  return {
    total: variants.length,
    valid: variants.length,
    invalid: invalid.length,
    invalidVariants: invalid,
    allValid: invalid.length === 0,
  };
}

export class VariantError extends Error {
  constructor(message, code = 'VARIANT_ERROR') {
    super(message);
    this.name = 'VariantError';
    this.code = code;
  }
}

export default {
  discoverVariants,
  validateVariant,
  buildManifest,
  getVariantPath,
  loadVariantModule,
  validateAllVariants,
  resolveVariantsDir,
};
