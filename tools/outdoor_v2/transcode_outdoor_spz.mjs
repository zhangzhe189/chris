import fs from 'node:fs';
import path from 'node:path';
import { transcodeSpz, SplatFileType } from '@sparkjsdev/spark';

const WORK =
  'C:\\Users\\zhangzhe\\.gemini\\antigravity\\brain\\d8d84173-2197-4143-b9fd-a66b1f13a250\\scratch\\sharp_work\\output';
const OUT_DIR =
  'd:\\Users\\zhangzhe\\vsproj\\personal\\chrismastree\\chris\\public\\scenes\\outdoor_v2\\gaussian';

async function transcodeVariant(variant) {
  const optPly = path.join(WORK, `outdoor_v2_${variant}_sharp_opt.ply`);
  const rawPly = path.join(WORK, `outdoor_v2_${variant}_sharp.ply`);
  const inPly = fs.existsSync(optPly) ? optPly : rawPly;
  const inMeta = path.join(WORK, `outdoor_v2_${variant}_meta.json`);
  const outSpz = path.join(OUT_DIR, `outdoor_v2_${variant}_sharp.spz`);
  const outMeta = path.join(OUT_DIR, `outdoor_v2_${variant}_meta.json`);

  const plyBytes = new Uint8Array(fs.readFileSync(inPly));
  console.log(
    `[SPZ:${variant}] Loaded ${path.basename(inPly)}: ${(plyBytes.byteLength / 1048576).toFixed(2)} MB`
  );

  const t0 = performance.now();
  const res = await transcodeSpz({
    inputs: [{ fileBytes: plyBytes, fileType: SplatFileType.PLY, pathOrUrl: path.basename(inPly) }],
    maxSh: 0,
    fractionalBits: 12,
    opacityThreshold: 1 / 255,
  });
  const ms = Math.round(performance.now() - t0);
  fs.writeFileSync(outSpz, Buffer.from(res.fileBytes));

  const spzMB = +(res.fileBytes.byteLength / 1048576).toFixed(2);
  console.log(`[SPZ:${variant}] Transcoded in ${ms} ms -> ${path.basename(outSpz)} (${spzMB} MB)`);

  const meta = JSON.parse(fs.readFileSync(inMeta, 'utf8'));
  meta.spzSizeMB = spzMB;
  meta.transcodeSpzMs = ms;
  meta.assetPath = `./scenes/outdoor_v2/gaussian/outdoor_v2_${variant}_sharp.spz`;
  fs.writeFileSync(outMeta, JSON.stringify(meta, null, 2));
  console.log(`[SPZ:${variant}] Wrote ${path.basename(outMeta)}`);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  await transcodeVariant('desktop');
  await transcodeVariant('mobile');
  console.log('[SPZ] All Outdoor V2 SPZ assets transcoded cleanly!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
