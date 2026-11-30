import * as THREE from 'three';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for procedural cabin textures');
  }
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  options: {
    srgb?: boolean;
    repeat?: [number, number];
    wrap?: boolean;
    anisotropy?: number;
  } = {}
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = options.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (options.wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  if (options.repeat) {
    tex.repeat.set(options.repeat[0], options.repeat[1]);
  }
  tex.anisotropy = options.anisotropy ?? 4;
  tex.needsUpdate = true;
  return tex;
}

export interface PbrMapSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface CabinTextureBundle {
  walnutWall: PbrMapSet;
  hardwoodFloor: PbrMapSet;
  furnitureWood: PbrMapSet;
  stoneHearth: PbrMapSet;
  persianRugMap: THREE.CanvasTexture;
  persianRugBump: THREE.CanvasTexture;
  oilPaintingMap: THREE.CanvasTexture;
  vintageFamilyPhotoMap: THREE.CanvasTexture;
  smallTreePrintMap: THREE.CanvasTexture;
  pineNeedleMap: THREE.CanvasTexture;
  stockingMaps: [
    THREE.CanvasTexture,
    THREE.CanvasTexture,
    THREE.CanvasTexture,
    THREE.CanvasTexture,
  ];
  tartanMap: THREE.CanvasTexture;
  tartanBump: THREE.CanvasTexture;
  cableKnitMap: THREE.CanvasTexture;
  cableKnitBump: THREE.CanvasTexture;
  leatherBump: THREE.CanvasTexture;
  velvetBump: THREE.CanvasTexture;
  giftWrapKraftGold: THREE.CanvasTexture;
  giftWrapForestBotanical: THREE.CanvasTexture;
  giftWrapBurgundyDamask: THREE.CanvasTexture;
  winterNightBackdrop: THREE.CanvasTexture;
  frostGlassAlpha: THREE.CanvasTexture;
  vintageLetterMap: THREE.CanvasTexture;
  lampShadeMap: THREE.CanvasTexture;
  softGlowMap: THREE.CanvasTexture;
  flameSpriteMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates wood plank diffuse + bump + roughness maps (vertical planks for walls or planks for floor).
 */
function buildWoodPlanks(params: {
  size: number;
  planks: number;
  baseHex: [number, number, number];
  darkHex: [number, number, number];
  grainContrast: number;
  roughnessBase: number;
  seed: number;
  horizontal?: boolean;
  repeat: [number, number];
  anisotropy: number;
}): PbrMapSet {
  const { size, planks, baseHex, darkHex, grainContrast, roughnessBase, seed, horizontal } = params;
  const rand = mulberry32(seed);
  const [cMap, ctxMap] = makeCanvas(size, size);
  const [cBump, ctxBump] = makeCanvas(size, size);
  const [cRough, ctxRough] = makeCanvas(size, size);

  const plankSpan = size / planks;

  // Base fill
  ctxMap.fillStyle = `rgb(${baseHex[0]}, ${baseHex[1]}, ${baseHex[2]})`;
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = 'rgb(148,148,148)';
  ctxBump.fillRect(0, 0, size, size);
  const rBase = Math.round(roughnessBase * 255);
  ctxRough.fillStyle = `rgb(${rBase},${rBase},${rBase})`;
  ctxRough.fillRect(0, 0, size, size);

  for (let p = 0; p < planks; p++) {
    const offset = p * plankSpan;
    const toneShift = (rand() - 0.5) * 26;
    const pr = Math.max(12, Math.min(240, Math.round(baseHex[0] + toneShift)));
    const pg = Math.max(8, Math.min(230, Math.round(baseHex[1] + toneShift * 0.72)));
    const pb = Math.max(6, Math.min(220, Math.round(baseHex[2] + toneShift * 0.55)));

    ctxMap.fillStyle = `rgb(${pr},${pg},${pb})`;
    if (horizontal) {
      ctxMap.fillRect(0, offset, size, plankSpan);
    } else {
      ctxMap.fillRect(offset, 0, plankSpan, size);
    }

    // Fine wood fiber streaks along plank length
    const streaks = 38;
    for (let s = 0; s < streaks; s++) {
      const across = offset + 3 + rand() * (plankSpan - 6);
      const isDark = rand() > 0.36;
      const alpha = (0.08 + rand() * 0.16) * grainContrast;
      ctxMap.strokeStyle = isDark
        ? `rgba(${darkHex[0]}, ${darkHex[1]}, ${darkHex[2]}, ${alpha})`
        : `rgba(${Math.min(255, pr + 34)}, ${Math.min(255, pg + 26)}, ${Math.min(255, pb + 18)}, ${alpha * 0.7})`;
      ctxMap.lineWidth = 0.8 + rand() * 2.4;

      ctxBump.strokeStyle = isDark
        ? `rgba(92,92,92,${alpha * 0.9})`
        : `rgba(182,182,182,${alpha * 0.55})`;
      ctxBump.lineWidth = ctxMap.lineWidth;

      ctxRough.strokeStyle = isDark
        ? `rgba(225,225,225,${alpha * 0.85})`
        : `rgba(120,120,120,${alpha * 0.65})`;
      ctxRough.lineWidth = ctxMap.lineWidth * 1.2;

      const waveAmp = 1.5 + rand() * 3.8;
      const waveFreq = 0.008 + rand() * 0.015;
      const wavePhase = rand() * Math.PI * 2;

      for (const targetCtx of [ctxMap, ctxBump, ctxRough]) {
        targetCtx.beginPath();
        for (let step = 0; step <= size; step += 16) {
          const wobble = Math.sin(step * waveFreq + wavePhase) * waveAmp;
          const x = horizontal ? step : across + wobble;
          const y = horizontal ? across + wobble : step;
          if (step === 0) targetCtx.moveTo(x, y);
          else targetCtx.lineTo(x, y);
        }
        targetCtx.stroke();
      }
    }

    // Occasional organic wood knot
    if (rand() > 0.45) {
      const kx = horizontal ? 40 + rand() * (size - 80) : offset + plankSpan * (0.28 + rand() * 0.44);
      const ky = horizontal ? offset + plankSpan * (0.28 + rand() * 0.44) : 40 + rand() * (size - 80);
      const kr = 5 + rand() * 9;
      const knotGrad = ctxMap.createRadialGradient(kx, ky, 1, kx, ky, kr * 2.2);
      knotGrad.addColorStop(0, `rgba(${darkHex[0]}, ${darkHex[1]}, ${darkHex[2]}, 0.72)`);
      knotGrad.addColorStop(0.55, `rgba(${darkHex[0]}, ${darkHex[1]}, ${darkHex[2]}, 0.25)`);
      knotGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctxMap.fillStyle = knotGrad;
      ctxMap.beginPath();
      ctxMap.ellipse(
        kx,
        ky,
        horizontal ? kr * 2.2 : kr * 0.95,
        horizontal ? kr * 0.95 : kr * 2.2,
        0,
        0,
        Math.PI * 2
      );
      ctxMap.fill();
    }

    // Dark recessed plank groove seam
    ctxMap.fillStyle = 'rgba(12, 7, 5, 0.78)';
    ctxBump.fillStyle = 'rgb(28, 28, 28)';
    ctxRough.fillStyle = 'rgb(245, 245, 245)';
    if (horizontal) {
      ctxMap.fillRect(0, offset, size, 2.5);
      ctxBump.fillRect(0, offset, size, 3.2);
      ctxRough.fillRect(0, offset, size, 3.5);
      // Subtle bevel edge highlight
      ctxMap.fillStyle = 'rgba(215, 175, 130, 0.08)';
      ctxMap.fillRect(0, offset + 2.5, size, 1.5);
    } else {
      ctxMap.fillRect(offset, 0, 2.6, size);
      ctxBump.fillRect(offset, 0, 3.2, size);
      ctxRough.fillRect(offset, 0, 3.5, size);
      ctxMap.fillStyle = 'rgba(215, 175, 130, 0.08)';
      ctxMap.fillRect(offset + 2.6, 0, 1.5, size);
    }
  }

  return {
    map: finalizeTexture(cMap, { srgb: true, wrap: true, repeat: params.repeat, anisotropy: params.anisotropy }),
    bumpMap: finalizeTexture(cBump, { wrap: true, repeat: params.repeat, anisotropy: params.anisotropy }),
    roughnessMap: finalizeTexture(cRough, { wrap: true, repeat: params.repeat, anisotropy: params.anisotropy }),
  };
}

/**
 * Organic rough-hewn rustic fieldstone masonry with irregular stone sizes, warm hearth patina & deep mortar.
 */
function buildStoneHearth(size: number, anisotropy: number): PbrMapSet {
  const rand = mulberry32(4129);
  const [cMap, ctxMap] = makeCanvas(size, size);
  const [cBump, ctxBump] = makeCanvas(size, size);
  const [cRough, ctxRough] = makeCanvas(size, size);

  ctxMap.fillStyle = '#231914';
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = 'rgb(28,28,28)';
  ctxBump.fillRect(0, 0, size, size);
  ctxRough.fillStyle = 'rgb(248,248,248)';
  ctxRough.fillRect(0, 0, size, size);

  const rows = 7;
  const rowH = size / rows;
  const stonePalette: [number, number, number][] = [
    [98, 83, 69],
    [82, 70, 59],
    [114, 96, 78],
    [74, 64, 56],
    [92, 76, 62],
    [108, 88, 72],
    [68, 58, 52],
  ];

  for (let row = 0; row < rows; row++) {
    const y = row * rowH;
    let x = row % 2 === 0 ? -(rand() * 24) : -(45 + rand() * 38);
    while (x < size) {
      const w = 64 + rand() * 94;
      const h = rowH * (0.86 + rand() * 0.22);
      const yJitter = (rand() - 0.5) * 8;
      const pad = 4.5 + rand() * 2.5;
      const col = stonePalette[Math.floor(rand() * stonePalette.length)];
      const shift = (rand() - 0.5) * 24;
      const r = Math.max(30, Math.min(165, Math.round(col[0] + shift)));
      const g = Math.max(25, Math.min(150, Math.round(col[1] + shift)));
      const b = Math.max(20, Math.min(138, Math.round(col[2] + shift)));

      const bx = x + pad;
      const by = y + yJitter + pad * 0.6;
      const bw = Math.max(22, w - pad * 2);
      const bh = Math.max(20, h - pad * 1.4);

      // Irregular chiseled polygon stone silhouette
      const drawStonePoly = (ctx: CanvasRenderingContext2D, inset = 0) => {
        const x0 = bx + inset;
        const y0 = by + inset;
        const x1 = bx + bw - inset;
        const y1 = by + bh - inset;
        const rad = 8 + (row % 3) * 3;
        ctx.beginPath();
        ctx.roundRect(x0, y0, Math.max(6, x1 - x0), Math.max(6, y1 - y0), rad);
      };

      const grad = ctxMap.createLinearGradient(bx, by, bx + bw * 0.25, by + bh);
      grad.addColorStop(0, `rgb(${Math.min(180, r + 16)}, ${Math.min(165, g + 14)}, ${Math.min(150, b + 11)})`);
      grad.addColorStop(0.55, `rgb(${r}, ${g}, ${b})`);
      grad.addColorStop(1, `rgb(${Math.max(18, r - 26)}, ${Math.max(15, g - 24)}, ${Math.max(12, b - 22)})`);
      drawStonePoly(ctxMap, 0);
      ctxMap.fillStyle = grad;
      ctxMap.fill();

      // Coarse mineral fissures & weathered pitting
      for (let sp = 0; sp < 34; sp++) {
        const sx = bx + rand() * bw;
        const sy = by + rand() * bh;
        const sr = 1.5 + rand() * 6.5;
        ctxMap.fillStyle =
          rand() > 0.45 ? 'rgba(22, 15, 11, 0.28)' : 'rgba(182, 162, 136, 0.14)';
        ctxMap.beginPath();
        ctxMap.ellipse(sx, sy, sr, sr * 0.55, rand() * Math.PI, 0, Math.PI * 2);
        ctxMap.fill();
      }

      drawStonePoly(ctxBump, 0);
      const bumpVal = Math.round(150 + rand() * 65);
      ctxBump.fillStyle = `rgb(${bumpVal},${bumpVal},${bumpVal})`;
      ctxBump.fill();
      drawStonePoly(ctxBump, 7);
      const innerBump = Math.min(248, bumpVal + 28);
      ctxBump.fillStyle = `rgb(${innerBump},${innerBump},${innerBump})`;
      ctxBump.fill();

      drawStonePoly(ctxRough, 0);
      const roughVal = Math.round(212 + rand() * 34);
      ctxRough.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      ctxRough.fill();

      x += w;
    }
  }

  return {
    map: finalizeTexture(cMap, { srgb: true, wrap: true, repeat: [1.3, 1.3], anisotropy }),
    bumpMap: finalizeTexture(cBump, { wrap: true, repeat: [1.3, 1.3], anisotropy }),
    roughnessMap: finalizeTexture(cRough, { wrap: true, repeat: [1.3, 1.3], anisotropy }),
  };
}

/**
 * Vintage European / Persian crimson, forest-navy & antique-gold patterned hearth rug.
 */
function buildPersianRug(anisotropy: number, isLite: boolean): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const w = isLite ? 512 : 1024;
  const h = isLite ? 384 : 768;
  const rand = mulberry32(9901);
  const [cMap, ctx] = makeCanvas(w, h);
  const [cBump, bCtx] = makeCanvas(w, h);

  // Outer burgundy field
  ctx.fillStyle = '#5c1b24';
  ctx.fillRect(0, 0, w, h);

  // Deep navy-emerald outer frame band
  const b1 = w * 0.045;
  ctx.strokeStyle = '#182b27';
  ctx.lineWidth = w * 0.055;
  ctx.strokeRect(b1 + w * 0.028, b1 + w * 0.028, w - (b1 + w * 0.028) * 2, h - (b1 + w * 0.028) * 2);

  // Subtle antique gold guard lines
  const drawBorder = (inset: number, color: string, lineW: number, dashed = false) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineW;
    if (dashed) ctx.setLineDash([lineW * 2.2, lineW * 1.4]);
    ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
    ctx.restore();
  };

  // Softened antique border guard stripes & fine woven floral motifs
  drawBorder(w * 0.024, 'rgba(176, 142, 86, 0.72)', w * 0.004);
  drawBorder(w * 0.042, 'rgba(198, 168, 114, 0.45)', w * 0.0022, true);
  drawBorder(w * 0.098, 'rgba(176, 142, 86, 0.75)', w * 0.0045);
  drawBorder(w * 0.114, 'rgba(212, 188, 142, 0.42)', w * 0.002, true);
  drawBorder(w * 0.132, '#1c3027', w * 0.011);
  drawBorder(w * 0.146, 'rgba(176, 142, 86, 0.65)', w * 0.003);

  // Delicate muted floral arabesques along the wide navy-emerald border
  const step = w * 0.046;
  const borderYTop = w * 0.072;
  const borderYBot = h - w * 0.072;
  const borderXLeft = w * 0.072;
  const borderXRight = w - w * 0.072;
  const drawRosette = (cx: number, cy: number, r: number, primary: string, secondary: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = i % 2 === 0 ? primary : secondary;
      ctx.beginPath();
      ctx.ellipse(r * 0.56, 0, r * 0.4, r * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(218, 198, 162, 0.72)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  for (let x = borderXLeft + step; x <= borderXRight - step; x += step) {
    drawRosette(x, borderYTop, w * 0.014, 'rgba(178, 144, 86, 0.72)', 'rgba(128, 42, 54, 0.78)');
    drawRosette(x, borderYBot, w * 0.014, 'rgba(178, 144, 86, 0.72)', 'rgba(128, 42, 54, 0.78)');
  }
  for (let y = borderYTop + step; y <= borderYBot - step; y += step) {
    drawRosette(borderXLeft, y, w * 0.014, 'rgba(178, 144, 86, 0.72)', 'rgba(128, 42, 54, 0.78)');
    drawRosette(borderXRight, y, w * 0.014, 'rgba(178, 144, 86, 0.72)', 'rgba(128, 42, 54, 0.78)');
  }

  // Inner rich crimson field with subtle aged vignette
  const fx = w * 0.155;
  const fy = w * 0.155;
  const fw = w - fx * 2;
  const fh = h - fy * 2;
  const fieldGrad = ctx.createRadialGradient(w / 2, h / 2, w * 0.05, w / 2, h / 2, w * 0.44);
  fieldGrad.addColorStop(0, '#782230');
  fieldGrad.addColorStop(0.65, '#611a26');
  fieldGrad.addColorStop(1, '#46121b');
  ctx.fillStyle = fieldGrad;
  ctx.fillRect(fx, fy, fw, fh);

  // Corner spandrels (forest emerald & gold)
  const spandrelCorners: [number, number, number, number][] = [
    [fx, fy, 1, 1],
    [fx + fw, fy, -1, 1],
    [fx, fy + fh, 1, -1],
    [fx + fw, fy + fh, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of spandrelCorners) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);
    ctx.fillStyle = '#1d362d';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w * 0.14, 0);
    ctx.quadraticCurveTo(w * 0.08, w * 0.08, 0, w * 0.14);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#c5a263';
    ctx.lineWidth = w * 0.004;
    ctx.stroke();
    drawRosette(w * 0.042, w * 0.042, w * 0.02, '#d4b374', '#8e2d3a');
    ctx.restore();
  }

  // Ornate central diamond medallion
  const cx = w / 2;
  const cy = h / 2;
  const drawMedallion = (rx: number, ry: number, fill: string, stroke: string) => {
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry);
    ctx.quadraticCurveTo(cx + rx * 0.55, cy - ry * 0.62, cx + rx, cy);
    ctx.quadraticCurveTo(cx + rx * 0.55, cy + ry * 0.62, cx, cy + ry);
    ctx.quadraticCurveTo(cx - rx * 0.55, cy + ry * 0.62, cx - rx, cy);
    ctx.quadraticCurveTo(cx - rx * 0.55, cy - ry * 0.62, cx, cy - ry);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = w * 0.0045;
    ctx.stroke();
  };
  drawMedallion(w * 0.21, h * 0.24, '#1b312a', '#c8a668');
  drawMedallion(w * 0.15, h * 0.17, '#752532', '#e4d2b0');
  drawMedallion(w * 0.085, h * 0.095, '#b9975b', '#4d151f');
  drawRosette(cx, cy, w * 0.045, '#5c1b24', '#e8dcc4');

  // Dense repeating Persian ornamental vine & medallion lattice across the crimson field
  const tile = w * 0.042;
  for (let y = fy + tile * 0.7; y < fy + fh - tile * 0.5; y += tile) {
    for (let x = fx + tile * 0.7; x < fx + fw - tile * 0.5; x += tile) {
      const distCenter = Math.hypot((x - cx) / (w * 0.22), (y - cy) / (h * 0.25));
      if (distCenter < 0.92) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.strokeStyle = 'rgba(202, 168, 108, 0.28)';
      ctx.lineWidth = w * 0.0018;
      ctx.beginPath();
      ctx.moveTo(0, -tile * 0.34);
      ctx.lineTo(tile * 0.34, 0);
      ctx.lineTo(0, tile * 0.34);
      ctx.lineTo(-tile * 0.34, 0);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = (Math.floor(x / tile) + Math.floor(y / tile)) % 2 === 0
        ? 'rgba(24, 48, 38, 0.52)'
        : 'rgba(185, 148, 86, 0.38)';
      ctx.beginPath();
      ctx.arc(0, 0, tile * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Symmetrical field floral arabesques
  const fieldPoints: [number, number][] = [
    [0.27, 0.34],
    [0.73, 0.34],
    [0.27, 0.66],
    [0.73, 0.66],
    [0.5, 0.23],
    [0.5, 0.77],
    [0.23, 0.5],
    [0.77, 0.5],
  ];
  for (const [px, py] of fieldPoints) {
    drawRosette(w * px, h * py, w * 0.024, '#c8a566', '#213a31');
  }

  // Rich antique wool pile weave, fine cross-hatch knots & aged distressed patina
  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 2) {
    const v = Math.round(112 + rand() * 32);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(0, y, w, 1.4);
    ctx.fillStyle = rand() > 0.5 ? 'rgba(232,216,186,0.045)' : 'rgba(18,9,7,0.065)';
    ctx.fillRect(0, y, w, 1.4);
  }
  for (let x = 0; x < w; x += 3) {
    ctx.fillStyle = rand() > 0.45 ? 'rgba(12,6,4,0.055)' : 'rgba(218,195,152,0.028)';
    ctx.fillRect(x, 0, 1.2, h);
  }
  // Subtle heirloom wear patches & warm edge darkening so rug blends seamlessly into hardwood floor
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(220, 198, 162, 0.035)' : 'rgba(28, 14, 10, 0.05)';
    ctx.beginPath();
    ctx.ellipse(rand() * w, rand() * h, 6 + rand() * 24, 4 + rand() * 14, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const rugVig = ctx.createRadialGradient(cx, cy, w * 0.16, cx, cy, w * 0.62);
  rugVig.addColorStop(0, 'rgba(0,0,0,0)');
  rugVig.addColorStop(1, 'rgba(18, 9, 6, 0.42)');
  ctx.fillStyle = rugVig;
  ctx.fillRect(0, 0, w, h);

  return {
    map: finalizeTexture(cMap, { srgb: true, anisotropy }),
    bump: finalizeTexture(cBump, { anisotropy }),
  };
}

/**
 * Vintage winter cabin in snowy pines oil painting for the gilded frame above the fireplace.
 */
function buildWinterOilPainting(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 384;
  const rand = mulberry32(2025);
  const [canvas, ctx] = makeCanvas(w, h);

  // Twilight wintry ochre-slate sky
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.62);
  sky.addColorStop(0, '#1e2733');
  sky.addColorStop(0.45, '#464f5a');
  sky.addColorStop(0.85, '#9d8c76');
  sky.addColorStop(1, '#c7b08e');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Soft distant misty mountain ridge
  ctx.fillStyle = '#4c5259';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.52);
  ctx.quadraticCurveTo(w * 0.25, h * 0.36, w * 0.52, h * 0.48);
  ctx.quadraticCurveTo(w * 0.78, h * 0.34, w, h * 0.5);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  // Snow meadow foreground
  const snowGrad = ctx.createLinearGradient(0, h * 0.54, 0, h);
  snowGrad.addColorStop(0, '#c8bca7');
  snowGrad.addColorStop(0.5, '#b6a893');
  snowGrad.addColorStop(1, '#776a5c');
  ctx.fillStyle = snowGrad;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.58);
  ctx.quadraticCurveTo(w * 0.45, h * 0.52, w, h * 0.61);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  // Painterly snow-laden pine forest flanking the cabin
  const drawPine = (px: number, baseY: number, height: number, width: number, dark: string) => {
    const tiers = 6;
    for (let t = 0; t < tiers; t++) {
      const f = t / tiers;
      const ty = baseY - height * (0.2 + f * 0.8);
      const tw = width * (1 - f * 0.72);
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.moveTo(px, ty - height * 0.22);
      ctx.lineTo(px + tw, ty + height * 0.08);
      ctx.lineTo(px - tw, ty + height * 0.08);
      ctx.closePath();
      ctx.fill();

      // Snow crust on upper boughs
      ctx.fillStyle = 'rgba(232, 224, 208, 0.72)';
      ctx.beginPath();
      ctx.moveTo(px, ty - height * 0.22);
      ctx.lineTo(px + tw * 0.72, ty - height * 0.03);
      ctx.lineTo(px - tw * 0.65, ty - height * 0.02);
      ctx.closePath();
      ctx.fill();
    }
  };

  for (let i = 0; i < 11; i++) {
    const px = (i / 10) * w + (rand() - 0.5) * 26;
    if (Math.abs(px - w * 0.54) < 62) continue;
    drawPine(px, h * 0.63 + (rand() - 0.5) * 22, 85 + rand() * 75, 22 + rand() * 18, '#1b2622');
  }

  // Cozy snowy wooden cabin at center-right
  const cx = w * 0.53;
  const cy = h * 0.61;
  // Cabin wall
  ctx.fillStyle = '#473021';
  ctx.fillRect(cx - 46, cy - 30, 92, 42);
  ctx.fillStyle = '#332116';
  ctx.fillRect(cx + 12, cy - 30, 34, 42);
  // Chimney + curl of smoke
  ctx.fillStyle = '#534338';
  ctx.fillRect(cx + 18, cy - 62, 12, 28);
  ctx.strokeStyle = 'rgba(225, 220, 210, 0.35)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + 24, cy - 64);
  ctx.bezierCurveTo(cx + 28, cy - 88, cx + 44, cy - 102, cx + 52, cy - 130);
  ctx.stroke();

  // Pitched snowy roof
  ctx.fillStyle = '#dfd5c3';
  ctx.beginPath();
  ctx.moveTo(cx - 58, cy - 26);
  ctx.lineTo(cx - 10, cy - 60);
  ctx.lineTo(cx + 56, cy - 28);
  ctx.lineTo(cx + 46, cy - 22);
  ctx.lineTo(cx - 10, cy - 49);
  ctx.lineTo(cx - 50, cy - 21);
  ctx.closePath();
  ctx.fill();

  // Warm glowing cabin windows & warm spill onto snow
  const glow = ctx.createRadialGradient(cx - 10, cy - 4, 2, cx - 10, cy + 6, 70);
  glow.addColorStop(0, 'rgba(255, 198, 105, 0.55)');
  glow.addColorStop(1, 'rgba(255, 160, 65, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - 85, cy - 40, 160, 100);

  ctx.fillStyle = '#ffd584';
  ctx.fillRect(cx - 32, cy - 16, 16, 14);
  ctx.fillRect(cx - 6, cy - 16, 16, 14);
  ctx.fillRect(cx + 24, cy - 15, 11, 13);

  // Foreground framing pines on left/right edges
  drawPine(34, h * 0.78, 175, 48, '#131d19');
  drawPine(w - 30, h * 0.76, 160, 44, '#141e1a');

  // Subtle oil varnish & brushstroke texture
  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(245,232,205,0.03)' : 'rgba(20,12,8,0.04)';
    ctx.fillRect(rand() * w, rand() * h, 4 + rand() * 14, 1.5);
  }
  // Vintage golden sepia vignette
  const vig = ctx.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, w * 0.62);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(24,14,8,0.55)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/**
 * Warm vintage sepia holiday family portrait for the bookshelf brass photo frame (default when no custom user photo is uploaded).
 */
function buildVintageFamilyPhoto(anisotropy: number): THREE.CanvasTexture {
  const w = 384;
  const h = 288;
  const rand = mulberry32(1924);
  const [canvas, ctx] = makeCanvas(w, h);

  // Aged sepia silver-gelatin photo tone
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#a68f70');
  bg.addColorStop(0.55, '#c4b193');
  bg.addColorStop(1, '#7a644b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Soft snowy pines backdrop
  ctx.fillStyle = '#5d4c39';
  for (let i = 0; i < 9; i++) {
    const px = 22 + i * 44;
    ctx.beginPath();
    ctx.moveTo(px, 28 + (i % 3) * 14);
    ctx.lineTo(px + 34, 175);
    ctx.lineTo(px - 34, 175);
    ctx.closePath();
    ctx.fill();
  }
  // Snow foreground
  ctx.fillStyle = '#d6c7ae';
  ctx.fillRect(0, 172, w, 116);

  // Warm silhouettes of a vintage winter family gathered outdoors in coats & hats
  const figures: [number, number, number, number][] = [
    [136, 168, 22, 82],
    [176, 172, 20, 74],
    [214, 184, 16, 56],
    [248, 170, 21, 78],
  ];
  for (const [fx, fy, fw, fh] of figures) {
    ctx.fillStyle = '#3f3023';
    ctx.beginPath();
    ctx.roundRect(fx - fw * 0.5, fy - fh + 18, fw, fh - 16, 6);
    ctx.fill();
    // Head
    ctx.fillStyle = '#d9c5a7';
    ctx.beginPath();
    ctx.arc(fx, fy - fh + 10, fw * 0.34, 0, Math.PI * 2);
    ctx.fill();
    // Winter hat
    ctx.fillStyle = '#33251a';
    ctx.beginPath();
    ctx.arc(fx, fy - fh + 6, fw * 0.36, Math.PI, 0);
    ctx.fill();
  }

  // Soft photographic film grain & warm oval sepia vignette
  for (let i = 0; i < 800; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(245,234,210,0.06)' : 'rgba(38,26,16,0.08)';
    ctx.fillRect(rand() * w, rand() * h, 2, 2);
  }
  const vig = ctx.createRadialGradient(w / 2, h / 2, 65, w / 2, h / 2, 225);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(42, 29, 18, 0.58)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Cream archival inner mat
  ctx.strokeStyle = '#dfd0b4';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, w - 14, h - 14);

  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/**
 * Small sepia botanical evergreen print on the back-left wall behind the tree.
 */
function buildSmallTreePrint(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 320);
  ctx.fillStyle = '#c8b694';
  ctx.fillRect(0, 0, 256, 320);
  const grad = ctx.createRadialGradient(128, 160, 20, 128, 160, 170);
  grad.addColorStop(0, 'rgba(232,220,196,0.35)');
  grad.addColorStop(1, 'rgba(65,45,30,0.45)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 320);

  // Inner mat border
  ctx.strokeStyle = 'rgba(72,54,38,0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, 220, 284);

  // Illustrated antique pine etching
  ctx.strokeStyle = '#33281e';
  ctx.fillStyle = '#2d3a2c';
  for (let t = 0; t < 8; t++) {
    const y = 76 + t * 23;
    const hw = 14 + t * 9.5;
    ctx.beginPath();
    ctx.moveTo(128, y - 24);
    ctx.lineTo(128 + hw, y + 10);
    ctx.lineTo(128 - hw, y + 10);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#4a3222';
  ctx.fillRect(122, 244, 12, 26);

  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/**
 * High-detail feathered spruce/pine needle sprig texture (alpha cutout) for the realistic tree.
 * Designed so layered InstancedMesh fronds create soft, natural evergreen volume rather than flat cones.
 */
function buildPineNeedleSprig(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const rand = mulberry32(7731);
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const drawTwig = (
    x0: number,
    y0: number,
    angle: number,
    length: number,
    needleLen: number,
    density: number
  ) => {
    const x1 = x0 + Math.cos(angle) * length;
    const y1 = y0 + Math.sin(angle) * length;

    // Woody dark brown twig core
    ctx.strokeStyle = '#3a2518';
    ctx.lineWidth = Math.max(2, length * 0.022);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // Dense radiating pine needles along both sides + center of twig
    for (let i = 0; i < density; i++) {
      const t = i / Math.max(1, density - 1);
      const bx = x0 + (x1 - x0) * t;
      const by = y0 + (y1 - y0) * t;
      const taper = 0.45 + 0.55 * Math.sin(t * Math.PI * 0.85 + 0.15);

      for (const side of [-1, 1]) {
        const spread = side * (0.42 + rand() * 0.62);
        const nAngle = angle + spread;
        const len = needleLen * taper * (0.72 + rand() * 0.52);
        const nx = bx + Math.cos(nAngle) * len;
        const ny = by + Math.sin(nAngle) * len;

        // Multi-tone natural vintage spruce palette: deep forest shadow -> rich pine -> warm olive-spruce tips
        const tipMix = t * 0.52 + rand() * 0.42;
        const r = Math.round(16 + tipMix * 34);
        const g = Math.round(36 + tipMix * 48);
        const b = Math.round(20 + tipMix * 20);

        const grad = ctx.createLinearGradient(bx, by, nx, ny);
        grad.addColorStop(0, `rgb(${Math.max(10, r - 10)}, ${Math.max(22, g - 16)}, ${Math.max(12, b - 8)})`);
        grad.addColorStop(0.68, `rgb(${r}, ${g}, ${b})`);
        grad.addColorStop(1, `rgb(${Math.min(96, r + 24)}, ${Math.min(118, g + 26)}, ${Math.min(64, b + 12)})`);

        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.8 + rand() * 2.0;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(nx, ny);
        ctx.stroke();
      }
    }
  };

  // Central main frond stem pointing upwards (-PI/2)
  const cx = size * 0.5;
  const baseY = size * 0.94;
  drawTwig(cx, baseY, -Math.PI / 2, size * 0.82, 54, 48);

  // Branching lateral pine shoots forming a lush fan-shaped natural evergreen bough
  const laterals: [number, number, number, number][] = [
    [0.14, -Math.PI / 2 - 0.74, size * 0.44, 44],
    [0.16, -Math.PI / 2 + 0.72, size * 0.43, 44],
    [0.32, -Math.PI / 2 - 0.62, size * 0.42, 42],
    [0.34, -Math.PI / 2 + 0.64, size * 0.41, 42],
    [0.50, -Math.PI / 2 - 0.52, size * 0.36, 38],
    [0.52, -Math.PI / 2 + 0.50, size * 0.35, 38],
    [0.68, -Math.PI / 2 - 0.42, size * 0.27, 32],
    [0.70, -Math.PI / 2 + 0.42, size * 0.27, 32],
    [0.82, -Math.PI / 2 - 0.28, size * 0.16, 25],
    [0.83, -Math.PI / 2 + 0.28, size * 0.16, 25],
  ];

  for (const [stemT, ang, len, nLen] of laterals) {
    const sx = cx + (rand() - 0.5) * 6;
    const sy = baseY - stemT * size * 0.78;
    drawTwig(sx, sy, ang, len, nLen, 26);
  }

  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/**
 * 4 distinct vintage knit/embroidered/plaid textures for the fireplace Christmas stockings.
 */
function buildStockingTextures(
  anisotropy: number
): [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture] {
  const drawKnitWeave = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.strokeStyle = 'rgba(0,0,0,0.09)';
    ctx.lineWidth = 1;
    for (let y = 0; y < h; y += 6) {
      for (let x = 0; x < w; x += 6) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 3, y + 4);
        ctx.lineTo(x + 6, y);
        ctx.stroke();
      }
    }
  };

  // Stocking 1: Warm cream knit with embroidered forest pine tree & burgundy cuff
  const [c1, ctx1] = makeCanvas(256, 384);
  ctx1.fillStyle = '#d7c3a1';
  ctx1.fillRect(0, 0, 256, 384);
  ctx1.fillStyle = '#681e2b';
  ctx1.fillRect(0, 0, 256, 78);
  ctx1.fillStyle = '#b9975b';
  ctx1.fillRect(0, 74, 256, 6);
  // Pine tree motif
  ctx1.fillStyle = '#1d402c';
  for (let i = 0; i < 6; i++) {
    const ty = 135 + i * 24;
    const tw = 16 + i * 11;
    ctx1.beginPath();
    ctx1.moveTo(128, ty - 26);
    ctx1.lineTo(128 + tw, ty + 8);
    ctx1.lineTo(128 - tw, ty + 8);
    ctx1.closePath();
    ctx1.fill();
  }
  ctx1.fillStyle = '#4e3222';
  ctx1.fillRect(120, 260, 16, 22);
  ctx1.fillStyle = '#b9975b';
  ctx1.beginPath();
  ctx1.arc(128, 108, 7, 0, Math.PI * 2);
  ctx1.fill();
  drawKnitWeave(ctx1, 256, 384);

  // Stocking 2: Deep burgundy knit with cream Nordic snowflake & oatmeal cuff
  const [c2, ctx2] = makeCanvas(256, 384);
  ctx2.fillStyle = '#621c28';
  ctx2.fillRect(0, 0, 256, 384);
  ctx2.fillStyle = '#cbb796';
  ctx2.fillRect(0, 0, 256, 78);
  ctx2.strokeStyle = '#e5d4b6';
  ctx2.lineWidth = 4;
  ctx2.save();
  ctx2.translate(128, 198);
  for (let i = 0; i < 8; i++) {
    ctx2.rotate(Math.PI / 4);
    ctx2.beginPath();
    ctx2.moveTo(0, 0);
    ctx2.lineTo(0, -56);
    ctx2.moveTo(0, -28);
    ctx2.lineTo(-14, -40);
    ctx2.moveTo(0, -28);
    ctx2.lineTo(14, -40);
    ctx2.stroke();
  }
  ctx2.restore();
  // Nordic band dots
  ctx2.fillStyle = '#d9c49d';
  for (let x = 14; x < 256; x += 24) {
    ctx2.fillRect(x, 96, 8, 8);
    ctx2.fillRect(x, 290, 8, 8);
  }
  drawKnitWeave(ctx2, 256, 384);

  // Stocking 3: Warm parchment knit with holly leaves & burgundy berries
  const [c3, ctx3] = makeCanvas(256, 384);
  ctx3.fillStyle = '#d8c5a3';
  ctx3.fillRect(0, 0, 256, 384);
  ctx3.fillStyle = '#bfa682';
  ctx3.fillRect(0, 0, 256, 78);
  ctx3.strokeStyle = '#254330';
  ctx3.lineWidth = 4;
  ctx3.beginPath();
  ctx3.moveTo(128, 118);
  ctx3.bezierCurveTo(100, 175, 155, 225, 128, 286);
  ctx3.stroke();
  for (let i = 0; i < 6; i++) {
    const ly = 132 + i * 26;
    const side = i % 2 === 0 ? 1 : -1;
    ctx3.fillStyle = '#1e3e2c';
    ctx3.beginPath();
    ctx3.ellipse(128 + side * 26, ly, 22, 9, side * 0.45, 0, Math.PI * 2);
    ctx3.fill();
    ctx3.fillStyle = '#80202e';
    ctx3.beginPath();
    ctx3.arc(128 - side * 14, ly + 8, 6.5, 0, Math.PI * 2);
    ctx3.fill();
  }
  drawKnitWeave(ctx3, 256, 384);

  // Stocking 4: Deep forest & burgundy heritage tartan plaid with tan cuff
  const [c4, ctx4] = makeCanvas(256, 384);
  ctx4.fillStyle = '#183629';
  ctx4.fillRect(0, 0, 256, 384);
  for (let i = 0; i < 384; i += 44) {
    ctx4.fillStyle = 'rgba(110, 28, 42, 0.72)';
    ctx4.fillRect(0, i, 256, 18);
    ctx4.fillRect(i, 0, 18, 384);
    ctx4.fillStyle = 'rgba(185, 151, 91, 0.65)';
    ctx4.fillRect(0, i + 8, 256, 2.5);
    ctx4.fillRect(i + 8, 0, 2.5, 384);
  }
  ctx4.fillStyle = '#c4ab85';
  ctx4.fillRect(0, 0, 256, 78);
  drawKnitWeave(ctx4, 256, 384);

  return [
    finalizeTexture(c1, { srgb: true, anisotropy }),
    finalizeTexture(c2, { srgb: true, anisotropy }),
    finalizeTexture(c3, { srgb: true, anisotropy }),
    finalizeTexture(c4, { srgb: true, anisotropy }),
  ];
}

/**
 * Heritage burgundy & forest-green tartan plaid fabric for cushion & desk chair throw.
 */
function buildTartanFabric(anisotropy: number): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 512;
  const [cMap, ctx] = makeCanvas(size, size);
  const [cBump, bCtx] = makeCanvas(size, size);

  ctx.fillStyle = '#5c1824';
  ctx.fillRect(0, 0, size, size);

  const cell = 128;
  for (let o = 0; o < size; o += cell) {
    // Deep forest emerald bands
    ctx.fillStyle = 'rgba(20, 56, 40, 0.76)';
    ctx.fillRect(o, 0, 46, size);
    ctx.fillRect(0, o, size, 46);

    // Charcoal-navy crossing bands
    ctx.fillStyle = 'rgba(16, 24, 34, 0.42)';
    ctx.fillRect(o + 58, 0, 14, size);
    ctx.fillRect(0, o + 58, size, 14);

    // Antique gold thin overcheck lines
    ctx.fillStyle = 'rgba(196, 162, 98, 0.65)';
    ctx.fillRect(o + 21, 0, 3, size);
    ctx.fillRect(0, o + 21, size, 3);
    ctx.fillRect(o + 94, 0, 2, size);
    ctx.fillRect(0, o + 94, size, 2);
  }

  // Diagonal wool twill weave
  bCtx.fillStyle = 'rgb(128,128,128)';
  bCtx.fillRect(0, 0, size, size);
  for (let i = -size; i < size * 2; i += 4) {
    ctx.strokeStyle = 'rgba(0,0,0,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();

    bCtx.strokeStyle = 'rgba(180,180,180,0.22)';
    bCtx.beginPath();
    bCtx.moveTo(i, 0);
    bCtx.lineTo(i + size, size);
    bCtx.stroke();
  }

  return {
    map: finalizeTexture(cMap, { srgb: true, wrap: true, repeat: [2, 2], anisotropy }),
    bump: finalizeTexture(cBump, { wrap: true, repeat: [2, 2], anisotropy }),
  };
}

/**
 * Chunky cream cable-knit wool blanket texture for the armchair throw.
 */
function buildCableKnit(anisotropy: number): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 512;
  const [cMap, ctx] = makeCanvas(size, size);
  const [cBump, bCtx] = makeCanvas(size, size);

  ctx.fillStyle = '#ddd0b6';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(96,96,96)';
  bCtx.fillRect(0, 0, size, size);

  const cols = 8;
  const colW = size / cols;
  for (let c = 0; c < cols; c++) {
    const cx = c * colW + colW * 0.5;
    // Recessed channel between braids
    ctx.fillStyle = 'rgba(110, 88, 62, 0.25)';
    ctx.fillRect(c * colW, 0, 6, size);
    bCtx.fillStyle = 'rgb(42,42,42)';
    bCtx.fillRect(c * colW, 0, 7, size);

    // Repeating braided cable loops
    for (let y = 0; y < size + 36; y += 34) {
      const grad = ctx.createLinearGradient(cx - 18, y, cx + 18, y + 26);
      grad.addColorStop(0, '#c2b294');
      grad.addColorStop(0.5, '#efe4ce');
      grad.addColorStop(1, '#baa889');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(cx - 6, y + 10, 12, 18, 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + 6, y + 22, 12, 18, -0.42, 0, Math.PI * 2);
      ctx.fill();

      bCtx.fillStyle = 'rgb(225,225,225)';
      bCtx.beginPath();
      bCtx.ellipse(cx - 6, y + 10, 11, 16, 0.42, 0, Math.PI * 2);
      bCtx.fill();
      bCtx.beginPath();
      bCtx.ellipse(cx + 6, y + 22, 11, 16, -0.42, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  return {
    map: finalizeTexture(cMap, { srgb: true, wrap: true, repeat: [2, 2.5], anisotropy }),
    bump: finalizeTexture(cBump, { wrap: true, repeat: [2, 2.5], anisotropy }),
  };
}

/**
 * Fine leather grain & subtle velvet nap bump textures.
 */
function buildMicroBump(seed: number, scale: number, contrast: number, anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const rand = mulberry32(seed);
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = 'rgb(128,128,128)';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 3200; i++) {
    const v = Math.round(128 + (rand() - 0.5) * 255 * contrast);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, scale * (0.5 + rand()), 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTexture(canvas, { wrap: true, repeat: [4, 4], anisotropy });
}

/**
 * Three rich vintage gift-wrap textures: kraft botanical gold, forest botanical, and burgundy velvet damask.
 */
function buildGiftWraps(anisotropy: number): {
  kraftGold: THREE.CanvasTexture;
  forestBotanical: THREE.CanvasTexture;
  burgundyDamask: THREE.CanvasTexture;
} {
  const makeWrap = (
    bg: string,
    motifColor: string,
    accentColor: string,
    style: 'kraft' | 'forest' | 'burgundy'
  ) => {
    const size = 384;
    const rand = mulberry32(style === 'kraft' ? 31 : style === 'forest' ? 67 : 91);
    const [canvas, ctx] = makeCanvas(size, size);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Paper/fabric fiber noise
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,244,220,0.045)' : 'rgba(18,10,6,0.06)';
      ctx.fillRect(rand() * size, rand() * size, 2 + rand() * 5, 1.5);
    }

    const step = 64;
    for (let y = step / 2; y < size; y += step) {
      for (let x = step / 2; x < size; x += step) {
        const ox = (Math.floor(y / step) % 2) * (step / 2);
        const cx = (x + ox) % size;
        ctx.save();
        ctx.translate(cx, y);

        if (style === 'burgundy') {
          // Subtle tone-on-tone damask diamond motif
          ctx.strokeStyle = motifColor;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(0, -16);
          ctx.lineTo(13, 0);
          ctx.lineTo(0, 16);
          ctx.lineTo(-13, 0);
          ctx.closePath();
          ctx.stroke();
          ctx.fillStyle = accentColor;
          ctx.beginPath();
          ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Botanical pine sprig & antique star motif
          ctx.strokeStyle = motifColor;
          ctx.lineWidth = 1.5;
          for (let a = 0; a < 6; a++) {
            const ang = (a / 6) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(ang) * 14, Math.sin(ang) * 14);
            ctx.stroke();
          }
          ctx.fillStyle = accentColor;
          ctx.beginPath();
          ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(20, 14, 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    return finalizeTexture(canvas, { srgb: true, wrap: true, repeat: [1.5, 1.5], anisotropy });
  };

  return {
    kraftGold: makeWrap('#b69264', 'rgba(85, 58, 34, 0.55)', 'rgba(234, 206, 152, 0.72)', 'kraft'),
    forestBotanical: makeWrap('#1b3c2c', 'rgba(195, 161, 98, 0.62)', 'rgba(225, 201, 148, 0.8)', 'forest'),
    burgundyDamask: makeWrap('#631c28', 'rgba(185, 145, 92, 0.28)', 'rgba(185, 145, 92, 0.36)', 'burgundy'),
  };
}

/**
 * High-detail deep winter blue outdoor night scene seen through the right window:
 * luminous full moon upper-right, sapphire twilight sky (#14243C -> #2b4d78),
 * richly painted feathery snow-covered pine forest, snowy hills, and a warm glowing distant wooden cabin!
 */
function buildWinterNightBackdrop(anisotropy: number, isLite: boolean): THREE.CanvasTexture {
  const w = isLite ? 512 : 1024;
  const h = isLite ? 512 : 1024;
  const rand = mulberry32(1228);
  const [canvas, ctx] = makeCanvas(w, h);

  // Rich luminous winter night sapphire gradient (#0e1d36 -> #1c365c -> #385e8c)
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.72);
  sky.addColorStop(0, '#0c1b33');
  sky.addColorStop(0.35, '#162d50');
  sky.addColorStop(0.75, '#274872');
  sky.addColorStop(1, '#466e99');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Crisp stars & gentle winter atmospheric haze
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = `rgba(225, 240, 255, ${0.25 + rand() * 0.6})`;
    ctx.beginPath();
    ctx.arc(rand() * w, rand() * h * 0.48, 0.8 + rand() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Luminous full moon framed clearly in the upper-right window pane!
  const mx = w * 0.64;
  const my = h * 0.23;
  const moonHalo = ctx.createRadialGradient(mx, my, w * 0.022, mx, my, w * 0.28);
  moonHalo.addColorStop(0, 'rgba(246, 251, 255, 0.98)');
  moonHalo.addColorStop(0.18, 'rgba(186, 222, 255, 0.56)');
  moonHalo.addColorStop(0.5, 'rgba(98, 152, 218, 0.2)');
  moonHalo.addColorStop(1, 'rgba(20, 36, 60, 0)');
  ctx.fillStyle = moonHalo;
  ctx.fillRect(0, 0, w, h * 0.65);

  ctx.fillStyle = '#f4f9ff';
  ctx.beginPath();
  ctx.arc(mx, my, w * 0.036, 0, Math.PI * 2);
  ctx.fill();

  // Distant moonlit snowy rolling hills
  const hillGrad = ctx.createLinearGradient(0, h * 0.62, 0, h);
  hillGrad.addColorStop(0, '#7ea0c4');
  hillGrad.addColorStop(0.4, '#a6c2df');
  hillGrad.addColorStop(1, '#58789e');
  ctx.fillStyle = hillGrad;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.68);
  ctx.quadraticCurveTo(w * 0.28, h * 0.61, w * 0.56, h * 0.69);
  ctx.quadraticCurveTo(w * 0.82, h * 0.72, w, h * 0.64);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  // Painterly feathered snow-laden pine trees (with branching jagged bough silhouettes, never crude triangles!)
  const drawFeatheredSnowPine = (px: number, by: number, ht: number, wd: number, shade: string, snowAlpha: number) => {
    // Trunk
    ctx.fillStyle = '#0d1a2c';
    ctx.fillRect(px - wd * 0.06, by - ht * 0.22, wd * 0.12, ht * 0.22);

    const boughs = 11;
    for (let t = 0; t < boughs; t++) {
      const f = t / (boughs - 1);
      const ty = by - ht * (0.14 + f * 0.84);
      const bw = wd * (1 - f * 0.76) * (0.88 + rand() * 0.24);
      const bh = ht * 0.16;

      // Dark spruce boughs with irregular drooping needles
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.moveTo(px, ty - bh * 0.9);
      ctx.quadraticCurveTo(px + bw * 0.55, ty - bh * 0.15, px + bw, ty + bh * 0.45);
      ctx.quadraticCurveTo(px + bw * 0.42, ty + bh * 0.22, px, ty + bh * 0.55);
      ctx.quadraticCurveTo(px - bw * 0.42, ty + bh * 0.22, px - bw, ty + bh * 0.45);
      ctx.quadraticCurveTo(px - bw * 0.55, ty - bh * 0.15, px, ty - bh * 0.9);
      ctx.closePath();
      ctx.fill();

      // Thick cool-blue moonlit snow pillow on upper boughs
      ctx.fillStyle = `rgba(210, 230, 250, ${snowAlpha})`;
      ctx.beginPath();
      ctx.moveTo(px, ty - bh * 0.92);
      ctx.quadraticCurveTo(px + bw * 0.48, ty - bh * 0.25, px + bw * 0.84, ty + bh * 0.12);
      ctx.quadraticCurveTo(px + bw * 0.35, ty - bh * 0.08, px, ty + bh * 0.08);
      ctx.quadraticCurveTo(px - bw * 0.35, ty - bh * 0.08, px - bw * 0.84, ty + bh * 0.12);
      ctx.quadraticCurveTo(px - bw * 0.48, ty - bh * 0.25, px, ty - bh * 0.92);
      ctx.closePath();
      ctx.fill();
    }
  };

  // Back ridge treeline (leave clear snowy valley opening around the glowing cottage at x=0.62)
  for (let i = 0; i < 18; i++) {
    const px = (i / 17) * w + (rand() - 0.5) * 38;
    if (Math.abs(px - w * 0.62) < w * 0.11) continue;
    drawFeatheredSnowPine(px, h * 0.72 + (rand() - 0.5) * 32, h * (0.16 + rand() * 0.14), w * (0.045 + rand() * 0.025), '#142844', 0.62);
  }

  // Cozy distant warm-lit wooden cabin in the snowy clearing (framed right inside lower-mid window pane!)
  const cx = w * 0.62;
  const cy = h * 0.72;
  ctx.fillStyle = '#222b3a';
  ctx.fillRect(cx - w * 0.056, cy - h * 0.036, w * 0.112, h * 0.052);
  ctx.fillStyle = '#d6e7f8';
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.072, cy - h * 0.032);
  ctx.lineTo(cx, cy - h * 0.078);
  ctx.lineTo(cx + w * 0.072, cy - h * 0.032);
  ctx.closePath();
  ctx.fill();

  const cGlow = ctx.createRadialGradient(cx, cy - h * 0.008, 4, cx, cy, w * 0.12);
  cGlow.addColorStop(0, 'rgba(255, 208, 120, 0.94)');
  cGlow.addColorStop(0.45, 'rgba(255, 175, 76, 0.35)');
  cGlow.addColorStop(1, 'rgba(255, 168, 72, 0)');
  ctx.fillStyle = cGlow;
  ctx.fillRect(cx - w * 0.14, cy - h * 0.11, w * 0.28, h * 0.22);

  ctx.fillStyle = '#ffe296';
  ctx.fillRect(cx - w * 0.036, cy - h * 0.02, w * 0.024, h * 0.022);
  ctx.fillRect(cx + w * 0.01, cy - h * 0.02, w * 0.024, h * 0.022);

  // Foreground snow-laden pines framing left & far-right sides of the window view
  drawFeatheredSnowPine(w * 0.14, h * 0.86, h * 0.42, w * 0.11, '#0e1e34', 0.76);
  drawFeatheredSnowPine(w * 0.32, h * 0.82, h * 0.34, w * 0.085, '#132640', 0.74);
  drawFeatheredSnowPine(w * 0.88, h * 0.86, h * 0.36, w * 0.095, '#10223a', 0.74);

  // Soft painted falling snow flecks across the moonlit winter vista
  for (let i = 0; i < 240; i++) {
    const sx = rand() * w;
    const sy = rand() * h * 0.88;
    const sr = 1.0 + rand() * 2.4;
    ctx.fillStyle = `rgba(225, 240, 255, ${0.28 + rand() * 0.48})`;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/**
 * Delicate frosty crystal rime alpha map hugging ONLY the very outer edges of window glass (no center blotches!).
 */
function buildFrostGlassAlpha(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = 'rgb(0,0,0)';
  ctx.fillRect(0, 0, size, size);

  // Crisp subtle icy border along edges only
  const edge = ctx.createRadialGradient(size / 2, size / 2, size * 0.38, size / 2, size / 2, size * 0.68);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(0.82, 'rgba(90,90,90,0.18)');
  edge.addColorStop(1, 'rgba(220,220,220,0.62)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, size, size);

  return finalizeTexture(canvas, { anisotropy });
}

/**
 * Aged cream parchment letter with vintage script & embossed crimson wax seal.
 */
function buildVintageLetter(anisotropy: number): THREE.CanvasTexture {
  const w = 384;
  const h = 288;
  const [canvas, ctx] = makeCanvas(w, h);

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#efe1c2');
  grad.addColorStop(0.5, '#e6d3ad');
  grad.addColorStop(1, '#d3ba8d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle folded crease & antique border
  ctx.strokeStyle = 'rgba(115, 84, 52, 0.25)';
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, w - 32, h - 32);

  // Script calligraphy lines
  ctx.strokeStyle = 'rgba(72, 46, 28, 0.62)';
  ctx.lineWidth = 2;
  for (let row = 0; row < 7; row++) {
    const y = 52 + row * 24;
    const endX = row === 0 ? 175 : row === 6 ? 210 : w - 42;
    ctx.beginPath();
    ctx.moveTo(38, y);
    for (let x = 44; x < endX; x += 14) {
      ctx.quadraticCurveTo(x - 4, y + (Math.sin(x * 0.2 + row) * 4.5), x + 6, y);
    }
    ctx.stroke();
  }

  // Embossed red wax seal
  const sx = w * 0.52;
  const sy = h * 0.72;
  ctx.fillStyle = '#7e1a24';
  ctx.beginPath();
  ctx.arc(sx, sy, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#a92c38';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(sx, sy, 18, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#c89b5a';
  ctx.beginPath();
  ctx.arc(sx, sy, 4, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(canvas, { srgb: true, anisotropy });
}

/**
 * Cream vintage floral parchment lamp shade texture.
 */
function buildLampShade(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#f8e6bd');
  grad.addColorStop(0.55, '#fff1cf');
  grad.addColorStop(1, '#efd39d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Top & bottom antique brass trim lines
  ctx.fillStyle = '#8d6a3c';
  ctx.fillRect(0, 0, w, 12);
  ctx.fillRect(0, h - 14, w, 14);

  // Delicate Victorian botanical garland motif around shade
  for (let x = 32; x < w; x += 64) {
    ctx.fillStyle = 'rgba(72, 88, 56, 0.58)';
    ctx.beginPath();
    ctx.ellipse(x - 10, h * 0.56, 12, 5, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x + 10, h * 0.56, 12, 5, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(138, 42, 48, 0.68)';
    ctx.beginPath();
    ctx.arc(x, h * 0.5, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(canvas, { srgb: true, wrap: true, anisotropy });
}

/**
 * Smooth radial Gaussian glow texture for dreamy fairy-light bokeh halos & soft star radiance (ZERO hard edges).
 */
function buildSoftGlow(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(255, 248, 224, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 222, 148, 0.72)');
  grad.addColorStop(0.45, 'rgba(245, 178, 86, 0.24)');
  grad.addColorStop(0.76, 'rgba(220, 130, 48, 0.05)');
  grad.addColorStop(1, 'rgba(200, 100, 30, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return finalizeTexture(canvas, { srgb: true, anisotropy: 1 });
}

/**
 * Painterly multi-tongue organic flickering wood-fire texture with feathered swirling flame tips
 * (replaces sharp geometric cones in the hearth for true cinema fireplace warmth!).
 */
function buildFlameSprite(): THREE.CanvasTexture {
  const w = 256;
  const h = 384;
  const [canvas, ctx] = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  const drawLick = (
    baseX: number,
    baseY: number,
    tipX: number,
    tipY: number,
    bellyW: number,
    cInner: string,
    cMid: string,
    cOuter: string
  ) => {
    const grad = ctx.createLinearGradient(baseX, baseY, tipX, tipY);
    grad.addColorStop(0, cInner);
    grad.addColorStop(0.45, cMid);
    grad.addColorStop(0.85, cOuter);
    grad.addColorStop(1, 'rgba(255, 95, 20, 0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(baseX - bellyW * 0.65, baseY);
    ctx.bezierCurveTo(
      baseX - bellyW * 1.15,
      baseY - (baseY - tipY) * 0.36,
      tipX - bellyW * 0.45,
      tipY + (baseY - tipY) * 0.32,
      tipX,
      tipY
    );
    ctx.bezierCurveTo(
      tipX + bellyW * 0.38,
      tipY + (baseY - tipY) * 0.34,
      baseX + bellyW * 1.1,
      baseY - (baseY - tipY) * 0.36,
      baseX + bellyW * 0.65,
      baseY
    );
    ctx.quadraticCurveTo(baseX, baseY + 18, baseX - bellyW * 0.65, baseY);
    ctx.closePath();
    ctx.fill();
  };

  // Soft outer warm ember aura
  const aura = ctx.createRadialGradient(w * 0.5, h * 0.72, 12, w * 0.5, h * 0.62, 130);
  aura.addColorStop(0, 'rgba(255, 165, 62, 0.75)');
  aura.addColorStop(0.5, 'rgba(235, 95, 24, 0.3)');
  aura.addColorStop(1, 'rgba(200, 60, 12, 0)');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, w, h);

  // Swirling multi-tongue flame ribbons
  drawLick(w * 0.34, h * 0.9, w * 0.24, h * 0.24, 42, 'rgba(255,155,48,0.8)', 'rgba(240,92,22,0.55)', 'rgba(195,52,14,0.12)');
  drawLick(w * 0.66, h * 0.9, w * 0.76, h * 0.28, 40, 'rgba(255,165,54,0.8)', 'rgba(242,102,24,0.55)', 'rgba(195,52,14,0.12)');
  drawLick(w * 0.5, h * 0.92, w * 0.54, h * 0.06, 56, 'rgba(255,215,112,0.92)', 'rgba(255,134,34,0.72)', 'rgba(225,68,16,0.14)');
  drawLick(w * 0.44, h * 0.9, w * 0.38, h * 0.16, 36, 'rgba(255,232,148,0.88)', 'rgba(255,158,46,0.65)', 'rgba(235,88,20,0.08)');
  // Bright incandescent heart
  drawLick(w * 0.5, h * 0.92, w * 0.49, h * 0.38, 32, 'rgba(255,252,226,0.98)', 'rgba(255,232,158,0.82)', 'rgba(255,172,64,0)');

  return finalizeTexture(canvas, { srgb: true, anisotropy: 2 });
}

export function createCabinTextureBundle(isLite: boolean): CabinTextureBundle {
  const anisotropy = isLite ? 1 : 4;
  const woodSize = isLite ? 384 : 512;

  const walnutWall = buildWoodPlanks({
    size: woodSize,
    planks: 6,
    baseHex: [66, 42, 29],
    darkHex: [26, 15, 10],
    grainContrast: 1.15,
    roughnessBase: 0.78,
    seed: 101,
    horizontal: false,
    repeat: [2.8, 1.5],
    anisotropy,
  });

  const hardwoodFloor = buildWoodPlanks({
    size: woodSize,
    planks: 7,
    baseHex: [104, 68, 44],
    darkHex: [42, 24, 15],
    grainContrast: 1.05,
    roughnessBase: 0.58,
    seed: 202,
    horizontal: true,
    repeat: [3.2, 3.6],
    anisotropy,
  });

  const furnitureWood = buildWoodPlanks({
    size: woodSize,
    planks: 4,
    baseHex: [78, 48, 31],
    darkHex: [32, 18, 11],
    grainContrast: 0.95,
    roughnessBase: 0.46,
    seed: 303,
    horizontal: true,
    repeat: [1.2, 1.2],
    anisotropy,
  });

  const stoneHearth = buildStoneHearth(woodSize, anisotropy);
  const rug = buildPersianRug(anisotropy, isLite);
  const oilPaintingMap = buildWinterOilPainting(anisotropy);
  const vintageFamilyPhotoMap = buildVintageFamilyPhoto(anisotropy);
  const smallTreePrintMap = buildSmallTreePrint(anisotropy);
  const pineNeedleMap = buildPineNeedleSprig(anisotropy);
  const stockingMaps = buildStockingTextures(anisotropy);
  const tartan = buildTartanFabric(anisotropy);
  const cableKnit = buildCableKnit(anisotropy);
  const leatherBump = buildMicroBump(551, 2.0, 0.25, anisotropy);
  const velvetBump = buildMicroBump(552, 1.1, 0.16, anisotropy);
  const giftWraps = buildGiftWraps(anisotropy);
  const winterNightBackdrop = buildWinterNightBackdrop(anisotropy, isLite);
  const frostGlassAlpha = buildFrostGlassAlpha(anisotropy);
  const vintageLetterMap = buildVintageLetter(anisotropy);
  const lampShadeMap = buildLampShade(anisotropy);
  const softGlowMap = buildSoftGlow();
  const flameSpriteMap = buildFlameSprite();

  const allTextures: THREE.Texture[] = [
    walnutWall.map,
    walnutWall.bumpMap,
    walnutWall.roughnessMap,
    hardwoodFloor.map,
    hardwoodFloor.bumpMap,
    hardwoodFloor.roughnessMap,
    furnitureWood.map,
    furnitureWood.bumpMap,
    furnitureWood.roughnessMap,
    stoneHearth.map,
    stoneHearth.bumpMap,
    stoneHearth.roughnessMap,
    rug.map,
    rug.bump,
    oilPaintingMap,
    vintageFamilyPhotoMap,
    smallTreePrintMap,
    pineNeedleMap,
    ...stockingMaps,
    tartan.map,
    tartan.bump,
    cableKnit.map,
    cableKnit.bump,
    leatherBump,
    velvetBump,
    giftWraps.kraftGold,
    giftWraps.forestBotanical,
    giftWraps.burgundyDamask,
    winterNightBackdrop,
    frostGlassAlpha,
    vintageLetterMap,
    lampShadeMap,
    softGlowMap,
    flameSpriteMap,
  ];

  return {
    walnutWall,
    hardwoodFloor,
    furnitureWood,
    stoneHearth,
    persianRugMap: rug.map,
    persianRugBump: rug.bump,
    oilPaintingMap,
    vintageFamilyPhotoMap,
    smallTreePrintMap,
    pineNeedleMap,
    stockingMaps,
    tartanMap: tartan.map,
    tartanBump: tartan.bump,
    cableKnitMap: cableKnit.map,
    cableKnitBump: cableKnit.bump,
    leatherBump,
    velvetBump,
    giftWrapKraftGold: giftWraps.kraftGold,
    giftWrapForestBotanical: giftWraps.forestBotanical,
    giftWrapBurgundyDamask: giftWraps.burgundyDamask,
    winterNightBackdrop,
    frostGlassAlpha,
    vintageLetterMap,
    lampShadeMap,
    softGlowMap,
    flameSpriteMap,
    dispose: () => {
      for (const tex of allTextures) {
        tex.dispose();
      }
    },
  };
}
