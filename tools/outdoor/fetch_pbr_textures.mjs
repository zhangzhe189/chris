/**
 * Downloads 100% CC0 (Public Domain) 1K PBR textures from Poly Haven
 * into `assets-source/outdoor_pbr/` for Blender 5.3 Outdoor asset building
 * and snow terrain shading.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const OUT_ROOT = path.join(REPO_ROOT, 'assets-source', 'outdoor_pbr');

const ASSETS = [
  { id: 'snow_02', maps: ['Diffuse', 'nor_gl', 'Rough'] },
  { id: 'weathered_brown_planks', maps: ['Diffuse', 'nor_gl', 'Rough'] },
  { id: 'castle_brick_01', maps: ['Diffuse', 'nor_gl', 'Rough'] },
  { id: 'bark_willow_02', maps: ['Diffuse', 'nor_gl', 'Rough'] },
];

const UA = 'christmas-wonderland-outdoor-builder/1.0';

async function downloadFile(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1024) {
    return { skipped: true, bytes: fs.statSync(dest).size };
  }
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return { skipped: false, bytes: buf.length };
}

async function main() {
  fs.mkdirSync(OUT_ROOT, { recursive: true });
  const manifest = {
    source: 'Poly Haven (https://polyhaven.com)',
    license: 'CC0 1.0 Universal (Public Domain)',
    downloadedAt: new Date().toISOString(),
    assets: [],
  };

  for (const item of ASSETS) {
    const apiUrl = `https://api.polyhaven.com/files/${item.id}`;
    const res = await fetch(apiUrl, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`Failed API ${apiUrl}: ${res.status}`);
    const data = await res.json();
    const record = {
      id: item.id,
      page: `https://polyhaven.com/a/${item.id}`,
      license: 'CC0',
      files: {},
    };

    for (const mapKey of item.maps) {
      const slot = data[mapKey]?.['1k'];
      const chosen = slot?.jpg || slot?.png;
      if (!chosen?.url) {
        throw new Error(`Missing 1k jpg/png for ${item.id}/${mapKey}`);
      }
      const ext = slot?.jpg ? 'jpg' : 'png';
      const outPath = path.join(OUT_ROOT, item.id, `${mapKey.toLowerCase()}.${ext}`);
      const info = await downloadFile(chosen.url, outPath);
      record.files[mapKey] = {
        url: chosen.url,
        localPath: path.relative(REPO_ROOT, outPath).replace(/\\/g, '/'),
        bytes: info.bytes,
      };
      console.log(
        `[${item.id}] ${mapKey} -> ${path.basename(outPath)} (${(info.bytes / 1024).toFixed(1)} KB${info.skipped ? ', cached' : ''})`
      );
    }

    manifest.assets.push(record);
  }

  fs.writeFileSync(path.join(OUT_ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('Done! Manifest written to assets-source/outdoor_pbr/manifest.json');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
