import fs from 'node:fs';
import path from 'node:path';
import { transcodeSpz, SplatFileType } from '@sparkjsdev/spark';

const WORK =
  'C:\\Users\\zhangzhe\\.gemini\\antigravity\\brain\\b920c9df-d6bc-4706-8626-6c2b965b0c85\\scratch\\sharp_attic_work\\output';
const OUT_DIR =
  'd:\\Users\\zhangzhe\\vsproj\\personal\\chrismastree\\chris\\public\\scenes\\attic\\gaussian';

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const optPly = path.join(WORK, 'attic_desktop_sharp_opt.ply');
  const rawPly = path.join(WORK, 'attic_desktop_sharp.ply');
  const inPly = fs.existsSync(optPly) ? optPly : rawPly;
  const inMeta = path.join(WORK, 'attic_desktop_meta.json');
  const outSpz = path.join(OUT_DIR, 'attic_desktop_sharp.spz');
  const outMeta = path.join(OUT_DIR, 'attic_desktop_meta.json');

  const plyBytes = new Uint8Array(fs.readFileSync(inPly));
  console.log(
    `[SPZ-ATTIC] Loaded ${path.basename(inPly)}: ${(plyBytes.byteLength / 1048576).toFixed(2)} MB`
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
  console.log(`[SPZ-ATTIC] Transcoded in ${ms} ms -> ${path.basename(outSpz)} (${spzMB} MB)`);

  const meta = JSON.parse(fs.readFileSync(inMeta, 'utf8'));
  meta.spzSizeMB = spzMB;
  meta.transcodeSpzMs = ms;
  meta.assetPath = './scenes/attic/gaussian/attic_desktop_sharp.spz';
  fs.writeFileSync(outMeta, JSON.stringify(meta, null, 2));
  console.log(`[SPZ-ATTIC] Wrote ${path.basename(outMeta)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
