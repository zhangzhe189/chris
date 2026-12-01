import fs from 'node:fs';
import path from 'node:path';
import { transcodeSpz, SplatFileType } from '@sparkjsdev/spark';

const WORK = 'C:\\Users\\zhangzhe\\.gemini\\antigravity\\brain\\d8d84173-2197-4143-b9fd-a66b1f13a250\\scratch\\sharp_work';
const IN_PLY = path.join(WORK, 'output', 'cabin_v4_sharp.ply');
const IN_META = path.join(WORK, 'output', 'sharp_meta.json');
const OUT_DIR = 'd:\\Users\\zhangzhe\\vsproj\\personal\\chrismastree\\chris\\public\\scenes\\vintage25d\\gaussian';
const OUT_SPZ = path.join(OUT_DIR, 'cabin_v4_sharp.spz');
const OUT_META = path.join(OUT_DIR, 'gaussian_meta.json');

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const plyBytes = new Uint8Array(fs.readFileSync(IN_PLY));
  console.log(`[SPZ] Loaded PLY: ${(plyBytes.byteLength / 1048576).toFixed(2)} MB`);

  const t0 = performance.now();
  const res = await transcodeSpz({
    inputs: [{ fileBytes: plyBytes, fileType: SplatFileType.PLY, pathOrUrl: 'cabin_v4_sharp.ply' }],
    maxSh: 0,
    fractionalBits: 12,
    opacityThreshold: 1 / 255,
  });
  const ms = Math.round(performance.now() - t0);
  fs.writeFileSync(OUT_SPZ, Buffer.from(res.fileBytes));

  const spzMB = +(res.fileBytes.byteLength / 1048576).toFixed(2);
  console.log(`[SPZ] Transcoded to SPZ in ${ms} ms -> ${OUT_SPZ} (${spzMB} MB)`);

  const meta = JSON.parse(fs.readFileSync(IN_META, 'utf8'));
  meta.spzSizeMB = spzMB;
  meta.transcodeSpzMs = ms;
  meta.assetPath = './scenes/vintage25d/gaussian/cabin_v4_sharp.spz';
  fs.writeFileSync(OUT_META, JSON.stringify(meta, null, 2));
  console.log('[SPZ] Updated gaussian_meta.json:', JSON.stringify(meta, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
