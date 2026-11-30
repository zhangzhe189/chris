/**
 * Fetches selected CC0 Public Domain 1K PBR textures and 3D source models from Poly Haven
 * into `assets-source/polyhaven/` (outside public/ & dist/) for Blender optimization & WebP conversion.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const OUT_ROOT = path.join(REPO_ROOT, 'assets-source', 'polyhaven');
fs.mkdirSync(OUT_ROOT, { recursive: true });

const TEXTURE_IDS = [
  'dark_wooden_planks',
  'old_wood_floor',
  'castle_brick_01',
  'brown_leather',
  'velour_velvet',
  'knitted_fleece',
];

const MODEL_IDS = [
  'ArmChair_01',
  'fancy_picture_frame_01',
  'book_encyclopedia_set_01',
  'brass_candleholders',
  'brass_vase_01',
];

async function downloadFile(url, destPath) {
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 1024) {
    return fs.statSync(destPath).size;
  }
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(destPath, buf);
  return buf.length;
}

const manifest = {
  license: 'CC0 1.0 Universal (Public Domain)',
  provider: 'Poly Haven (https://polyhaven.com)',
  fetchedAt: new Date().toISOString(),
  textures: {},
  models: {},
};

// 1. Download 1K JPG PBR maps (Diffuse, Normal GL, Roughness/ARM)
for (const id of TEXTURE_IDS) {
  console.log(`[PolyHaven] Fetching texture metadata: ${id}`);
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json();
  const entry = {
    sourceUrl: `https://polyhaven.com/a/${id}`,
    license: 'CC0',
    files: {},
    totalOriginalBytes: 0,
  };

  for (const mapKey of ['Diffuse', 'nor_gl', 'Rough', 'arm', 'AO']) {
    const mapObj = files[mapKey]?.['1k'];
    if (!mapObj) continue;
    const fmt = mapObj.jpg ? 'jpg' : mapObj.png ? 'png' : null;
    if (!fmt) continue;
    const url = mapObj[fmt].url;
    const filename = `${id}_${mapKey}_1k.${fmt}`;
    const dest = path.join(OUT_ROOT, 'textures', id, filename);
    const bytes = await downloadFile(url, dest);
    entry.files[mapKey] = { path: dest, bytes, url };
    entry.totalOriginalBytes += bytes;
    console.log(`  -> ${filename} (${(bytes / 1024).toFixed(1)} KB)`);
  }
  manifest.textures[id] = entry;
}

// 2. Download 1K glTF models (+ .bin + included 1K textures)
for (const id of MODEL_IDS) {
  console.log(`[PolyHaven] Fetching model metadata: ${id}`);
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json();
  const gltfInfo = files.gltf?.['1k']?.gltf;
  if (!gltfInfo) {
    console.warn(`  !! No 1k gltf for ${id}`);
    continue;
  }

  const baseDir = path.join(OUT_ROOT, 'models', id);
  const entry = {
    sourceUrl: `https://polyhaven.com/a/${id}`,
    license: 'CC0',
    gltfPath: '',
    totalOriginalBytes: 0,
    fileCount: 0,
  };

  const mainName = path.basename(new URL(gltfInfo.url).pathname);
  const mainDest = path.join(baseDir, mainName);
  const mainBytes = await downloadFile(gltfInfo.url, mainDest);
  entry.gltfPath = mainDest;
  entry.totalOriginalBytes += mainBytes;
  entry.fileCount++;

  if (gltfInfo.include) {
    for (const [relPath, incObj] of Object.entries(gltfInfo.include)) {
      const incDest = path.join(baseDir, relPath);
      const b = await downloadFile(incObj.url, incDest);
      entry.totalOriginalBytes += b;
      entry.fileCount++;
    }
  }
  console.log(`  -> ${id}: ${entry.fileCount} files, ${(entry.totalOriginalBytes / 1024).toFixed(1)} KB total`);
  manifest.models[id] = entry;
}

fs.writeFileSync(path.join(OUT_ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log('[PolyHaven] Done! Wrote manifest.json');
