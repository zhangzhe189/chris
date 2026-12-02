import fs from 'node:fs';
import path from 'node:path';
import { transcodeSpz, SplatFileType } from '@sparkjsdev/spark';

const IS_MOBILE = process.argv.includes('--mobile');
const WORK = 'C:\\Users\\zhangzhe\\.gemini\\antigravity\\brain\\d8d84173-2197-4143-b9fd-a66b1f13a250\\scratch\\sharp_work';
const INTEGRATED_PLY = path.join(
  WORK,
  'output',
  IS_MOBILE ? 'cabin_v4_mobile_sharp_integrated.ply' : 'cabin_v4_sharp_integrated.ply'
);
const RAW_PLY = path.join(WORK, 'output', IS_MOBILE ? 'cabin_v4_mobile_sharp.ply' : 'cabin_v4_sharp.ply');
const IN_PLY = fs.existsSync(INTEGRATED_PLY) ? INTEGRATED_PLY : RAW_PLY;
const IN_META = path.join(WORK, 'output', IS_MOBILE ? 'sharp_mobile_meta.json' : 'sharp_meta.json');
const IN_ANCHORS = path.join(
  WORK,
  'output',
  IS_MOBILE ? 'gaussian_mobile_anchors.json' : 'gaussian_anchors.json'
);
const OUT_DIR = 'd:\\Users\\zhangzhe\\vsproj\\personal\\chrismastree\\chris\\public\\scenes\\vintage25d\\gaussian';
const OUT_SPZ = path.join(OUT_DIR, IS_MOBILE ? 'cabin_v4_mobile_sharp.spz' : 'cabin_v4_sharp.spz');
const OUT_META = path.join(OUT_DIR, IS_MOBILE ? 'gaussian_mobile_meta.json' : 'gaussian_meta.json');

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const plyBytes = new Uint8Array(fs.readFileSync(IN_PLY));
  console.log(`[SPZ] Loaded PLY (${path.basename(IN_PLY)}): ${(plyBytes.byteLength / 1048576).toFixed(2)} MB`);

  const t0 = performance.now();
  const res = await transcodeSpz({
    inputs: [{ fileBytes: plyBytes, fileType: SplatFileType.PLY, pathOrUrl: path.basename(IN_PLY) }],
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
  meta.assetPath = IS_MOBILE
    ? './scenes/vintage25d/gaussian/cabin_v4_mobile_sharp.spz'
    : './scenes/vintage25d/gaussian/cabin_v4_sharp.spz';
  if (fs.existsSync(IN_ANCHORS)) {
    meta.anchors = JSON.parse(fs.readFileSync(IN_ANCHORS, 'utf8'));
    meta.numGaussians = meta.anchors.carveStats?.keptGaussians ?? meta.numGaussians;
  }
  fs.writeFileSync(OUT_META, JSON.stringify(meta, null, 2));
  console.log(`[SPZ] Updated ${path.basename(OUT_META)} with integrated 3D anchors!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
