import * as THREE from 'three';

export type PbrTextureKind =
  | 'grass'
  | 'urban_grass'
  | 'cobble'
  | 'dirt'
  | 'asphalt'
  | 'pavement'
  | 'snow'
  | 'bark'
  | 'stone'
  | 'wood'
  | 'fabric'
  | 'metal'
  | 'skin'
  | 'foliage'
  | 'ice';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface SubsurfaceOptions {
  color: number;
  power?: number;
  scale?: number;
  distortion?: number;
  ambient?: number;
  thickness?: number;
}

/**
 * Shared sun direction uniform vector updated by createLightingRig whenever a biome loads,
 * so every subsurface-scattered material automatically tracks the golden-hour sun angle.
 */
export const SHARED_SSS_SUN_DIR = new THREE.Vector3(-0.12, 0.25, -0.96).normalize();

function getKindSeed(kind: PbrTextureKind): number {
  switch (kind) {
    case 'grass': return 101;
    case 'urban_grass': return 211;
    case 'cobble': return 307;
    case 'dirt': return 409;
    case 'asphalt': return 503;
    case 'pavement': return 607;
    case 'snow': return 709;
    case 'bark': return 823;
    case 'stone': return 941;
    case 'wood': return 1061;
    case 'fabric': return 1187;
    case 'metal': return 1301;
    case 'skin': return 1423;
    case 'foliage': return 1549;
    case 'ice': return 1667;
  }
}

function getKindResolution(kind: PbrTextureKind): number {
  if (kind === 'skin' || kind === 'fabric' || kind === 'metal' || kind === 'foliage') {
    return 256;
  }
  return 512;
}

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createCanvasPair(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  return [canvas, ctx];
}

function grayStyle(v01: number, alpha = 1): string {
  const c = Math.round(Math.min(1, Math.max(0, v01)) * 255);
  return alpha >= 1 ? `rgb(${c},${c},${c})` : `rgba(${c},${c},${c},${alpha})`;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  isAo = false,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  if (isAo) {
    tex.channel = 0;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates synchronized, deterministic, tileable procedural PBR texture sets
 * (albedo map, roughnessMap, aoMap on UV channel 0, bumpMap).
 * Returns null safely in headless Node/Vitest environments.
 */
export function createPbrTextureSet(
  kind: PbrTextureKind,
  repeatX = 1,
  repeatY = 1,
): PbrTextureSet | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const size = getKindResolution(kind);
  const albedoPair = createCanvasPair(size);
  const roughPair = createCanvasPair(size);
  const aoPair = createCanvasPair(size);
  const bumpPair = createCanvasPair(size);
  if (!albedoPair || !roughPair || !aoPair || !bumpPair) {
    return null;
  }

  const [albedoC, aCtx] = albedoPair;
  const [roughC, rCtx] = roughPair;
  const [aoC, oCtx] = aoPair;
  const [bumpC, bCtx] = bumpPair;
  const rand = makeSeededRng(getKindSeed(kind));

  // Neutral defaults
  rCtx.fillStyle = grayStyle(0.75);
  rCtx.fillRect(0, 0, size, size);
  oCtx.fillStyle = grayStyle(1.0);
  oCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = grayStyle(0.5);
  bCtx.fillRect(0, 0, size, size);

  if (kind === 'asphalt') {
    aCtx.fillStyle = '#383c44';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(0.84);
    rCtx.fillRect(0, 0, size, size);

    // Fine mineral aggregate micro-grain
    for (let i = 0; i < 1600; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const w = 1.5 + rand() * 3.5;
      const bright = rand() > 0.45;
      aCtx.fillStyle = bright ? 'rgba(120,124,132,0.22)' : 'rgba(26,28,34,0.28)';
      aCtx.fillRect(x, y, w, w);
      rCtx.fillStyle = grayStyle(bright ? 0.92 : 0.7, 0.35);
      rCtx.fillRect(x, y, w, w);
      bCtx.fillStyle = grayStyle(bright ? 0.68 : 0.34, 0.45);
      bCtx.fillRect(x, y, w, w);
    }

    // Damp golden-hour reflective puddle patches (low roughness 0.18-0.30)
    for (let i = 0; i < 10; i += 1) {
      const cx = rand() * size;
      const cy = rand() * size;
      const rad = 28 + rand() * 64;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          const rGrad = rCtx.createRadialGradient(cx + ox, cy + oy, 4, cx + ox, cy + oy, rad);
          rGrad.addColorStop(0, grayStyle(0.18, 0.9));
          rGrad.addColorStop(0.65, grayStyle(0.32, 0.75));
          rGrad.addColorStop(1, grayStyle(0.84, 0));
          rCtx.fillStyle = rGrad;
          rCtx.beginPath();
          rCtx.arc(cx + ox, cy + oy, rad, 0, Math.PI * 2);
          rCtx.fill();

          const aGrad = aCtx.createRadialGradient(cx + ox, cy + oy, 4, cx + ox, cy + oy, rad);
          aGrad.addColorStop(0, 'rgba(22,25,32,0.34)');
          aGrad.addColorStop(1, 'rgba(22,25,32,0)');
          aCtx.fillStyle = aGrad;
          aCtx.beginPath();
          aCtx.arc(cx + ox, cy + oy, rad, 0, Math.PI * 2);
          aCtx.fill();
        }
      }
    }

    // Subtle hairline cracks (dark AO + recessed bump)
    oCtx.strokeStyle = grayStyle(0.45, 0.65);
    bCtx.strokeStyle = grayStyle(0.12, 0.7);
    aCtx.strokeStyle = 'rgba(18,20,24,0.48)';
    oCtx.lineWidth = 2;
    bCtx.lineWidth = 2;
    aCtx.lineWidth = 1.6;
    for (let c = 0; c < 6; c += 1) {
      let px = rand() * size;
      let py = rand() * size;
      for (const ctx of [aCtx, oCtx, bCtx]) {
        ctx.beginPath();
        ctx.moveTo(px, py);
      }
      for (let s = 0; s < 7; s += 1) {
        px += (rand() - 0.5) * 44;
        py += 16 + rand() * 34;
        for (const ctx of [aCtx, oCtx, bCtx]) {
          ctx.lineTo(px, py);
        }
      }
      for (const ctx of [aCtx, oCtx, bCtx]) {
        ctx.stroke();
      }
    }
  } else if (kind === 'cobble') {
    aCtx.fillStyle = '#5e5346';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(0.95);
    rCtx.fillRect(0, 0, size, size);
    oCtx.fillStyle = grayStyle(0.32);
    oCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = grayStyle(0.1);
    bCtx.fillRect(0, 0, size, size);

    const rows = 8;
    const cols = 6;
    const ch = size / rows;
    const cw = size / cols;
    const tones = ['#c1b29d', '#ccbda8', '#aa9b86', '#b8a891', '#d4c6b0'];
    for (let r = 0; r < rows; r += 1) {
      const off = (r % 2) * cw * 0.5;
      for (let c = -1; c <= cols; c += 1) {
        const bx = c * cw + off + 4;
        const by = r * ch + 4;
        const bw = cw - 8;
        const bh = ch - 8;
        const cr = 7;

        const drawStonePath = (ctx: CanvasRenderingContext2D, inset = 0): void => {
          const x = bx + inset;
          const y = by + inset;
          const w = bw - inset * 2;
          const h = bh - inset * 2;
          ctx.beginPath();
          ctx.roundRect(x, y, w, h, Math.max(2, cr - inset));
          ctx.closePath();
        };

        // Albedo
        aCtx.fillStyle = tones[Math.floor(rand() * tones.length)];
        drawStonePath(aCtx);
        aCtx.fill();
        aCtx.fillStyle = 'rgba(255,244,224,0.16)';
        drawStonePath(aCtx, 3);
        aCtx.fill();

        // Roughness (worn polished stone tops ~0.44-0.62, rough edges)
        const stoneRough = 0.44 + rand() * 0.22;
        rCtx.fillStyle = grayStyle(0.76);
        drawStonePath(rCtx);
        rCtx.fill();
        rCtx.fillStyle = grayStyle(stoneRough);
        drawStonePath(rCtx, 4);
        rCtx.fill();

        // AO (soft cavity transition from mortar to top)
        oCtx.fillStyle = grayStyle(0.7);
        drawStonePath(oCtx);
        oCtx.fill();
        oCtx.fillStyle = grayStyle(0.98);
        drawStonePath(oCtx, 5);
        oCtx.fill();

        // Bump height
        bCtx.fillStyle = grayStyle(0.68);
        drawStonePath(bCtx);
        bCtx.fill();
        bCtx.fillStyle = grayStyle(0.9 + (rand() - 0.5) * 0.12);
        drawStonePath(bCtx, 4);
        bCtx.fill();
      }
    }
  } else if (kind === 'pavement') {
    aCtx.fillStyle = '#c4b8a6';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(0.72);
    rCtx.fillRect(0, 0, size, size);

    const step = size / 4;
    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        const d = Math.floor((rand() - 0.5) * 20);
        aCtx.fillStyle = `rgb(${198 + d},${186 + d},${170 + d})`;
        aCtx.fillRect(x + 3, y + 3, step - 6, step - 6);
        rCtx.fillStyle = grayStyle(0.56 + rand() * 0.26);
        rCtx.fillRect(x + 3, y + 3, step - 6, step - 6);
        bCtx.fillStyle = grayStyle(0.84 + (rand() - 0.5) * 0.1);
        bCtx.fillRect(x + 3, y + 3, step - 6, step - 6);
      }
    }
    // Expansion joints
    for (let p = 0; p <= size; p += step) {
      aCtx.strokeStyle = 'rgba(72,62,52,0.45)';
      aCtx.lineWidth = 4;
      oCtx.strokeStyle = grayStyle(0.35);
      oCtx.lineWidth = 6;
      bCtx.strokeStyle = grayStyle(0.14);
      bCtx.lineWidth = 5;
      for (const ctx of [aCtx, oCtx, bCtx]) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, size);
        ctx.moveTo(0, p);
        ctx.lineTo(size, p);
        ctx.stroke();
      }
    }
  } else if (kind === 'grass' || kind === 'urban_grass') {
    const base = kind === 'grass' ? '#5c933a' : '#587442';
    const hi = kind === 'grass' ? '#79b84a' : '#6f8e52';
    const lo = kind === 'grass' ? '#44722b' : '#435a32';
    aCtx.fillStyle = base;
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(0.86);
    rCtx.fillRect(0, 0, size, size);

    for (let i = 0; i < 90; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 22 + rand() * 44;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          aCtx.fillStyle = i % 2 === 0 ? hi : lo;
          aCtx.globalAlpha = 0.22;
          aCtx.beginPath();
          aCtx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
          aCtx.fill();
          oCtx.fillStyle = grayStyle(i % 2 === 0 ? 0.98 : 0.72, 0.25);
          oCtx.beginPath();
          oCtx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
          oCtx.fill();
        }
      }
    }
    aCtx.globalAlpha = 1;
    // Layered organic grass blades
    for (let i = 0; i < 480; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const h = 8 + rand() * 14;
      const lean = (rand() - 0.5) * 8;
      aCtx.strokeStyle = i % 3 === 0 ? '#90cc58' : i % 3 === 1 ? '#6aa440' : '#48732d';
      aCtx.lineWidth = 2;
      aCtx.beginPath();
      aCtx.moveTo(x, y);
      aCtx.lineTo(x + lean, y - h);
      aCtx.stroke();

      rCtx.strokeStyle = grayStyle(0.58 + rand() * 0.28, 0.55);
      rCtx.lineWidth = 2;
      rCtx.beginPath();
      rCtx.moveTo(x, y);
      rCtx.lineTo(x + lean, y - h);
      rCtx.stroke();

      bCtx.strokeStyle = grayStyle(0.82, 0.45);
      bCtx.beginPath();
      bCtx.moveTo(x, y);
      bCtx.lineTo(x + lean, y - h);
      bCtx.stroke();
    }
  } else if (kind === 'snow') {
    aCtx.fillStyle = '#dde7f2';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(0.82);
    rCtx.fillRect(0, 0, size, size);

    for (let i = 0; i < 45; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const rx = 44 + rand() * 68;
      const ry = 10 + rand() * 18;
      for (const ox of [-size, 0, size]) {
        aCtx.fillStyle = i % 2 === 0 ? 'rgba(244,249,255,0.45)' : 'rgba(190,208,228,0.34)';
        aCtx.beginPath();
        aCtx.ellipse(x + ox, y, rx, ry, -0.14, 0, Math.PI * 2);
        aCtx.fill();
        oCtx.fillStyle = grayStyle(i % 2 === 0 ? 1.0 : 0.82, 0.35);
        oCtx.beginPath();
        oCtx.ellipse(x + ox, y, rx, ry, -0.14, 0, Math.PI * 2);
        oCtx.fill();
        bCtx.fillStyle = grayStyle(i % 2 === 0 ? 0.78 : 0.38, 0.35);
        bCtx.beginPath();
        bCtx.ellipse(x + ox, y, rx, ry, -0.14, 0, Math.PI * 2);
        bCtx.fill();
      }
    }
    // Crisp specular snow crystal glints (low roughness)
    for (let i = 0; i < 240; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const s = 1.5 + rand() * 2.5;
      aCtx.fillStyle = 'rgba(255,255,255,0.85)';
      aCtx.fillRect(x, y, s, s);
      rCtx.fillStyle = grayStyle(0.14);
      rCtx.fillRect(x, y, s + 0.5, s + 0.5);
    }
  } else if (kind === 'ice') {
    aCtx.fillStyle = '#9fd3f0';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(0.14);
    rCtx.fillRect(0, 0, size, size);
    for (let i = 0; i < 24; i += 1) {
      const px = rand() * size;
      const py = rand() * size;
      aCtx.strokeStyle = 'rgba(235,250,255,0.55)';
      aCtx.lineWidth = 1.5 + rand() * 2;
      rCtx.strokeStyle = grayStyle(0.45);
      rCtx.lineWidth = 2;
      bCtx.strokeStyle = grayStyle(0.22);
      bCtx.lineWidth = 2;
      const ex = px + (rand() - 0.5) * 140;
      const ey = py + (rand() - 0.5) * 140;
      for (const ctx of [aCtx, rCtx, bCtx]) {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }
  } else if (kind === 'dirt') {
    aCtx.fillStyle = '#7c644b';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(0.92);
    rCtx.fillRect(0, 0, size, size);
    for (let i = 0; i < 160; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 8 + rand() * 22;
      aCtx.fillStyle = i % 2 === 0 ? 'rgba(146,118,90,0.28)' : 'rgba(94,74,54,0.3)';
      aCtx.beginPath();
      aCtx.arc(x, y, r, 0, Math.PI * 2);
      aCtx.fill();
      bCtx.fillStyle = grayStyle(i % 2 === 0 ? 0.65 : 0.35, 0.25);
      bCtx.beginPath();
      bCtx.arc(x, y, r, 0, Math.PI * 2);
      bCtx.fill();
    }
    for (let i = 0; i < 320; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const s = 2 + rand() * 4;
      aCtx.fillStyle = i % 3 === 0 ? '#ad9476' : '#534130';
      aCtx.fillRect(x, y, s, s * 0.75);
      oCtx.fillStyle = grayStyle(i % 3 === 0 ? 1.0 : 0.62);
      oCtx.fillRect(x, y, s, s);
      rCtx.fillStyle = grayStyle(i % 3 === 0 ? 0.62 : 0.94);
      rCtx.fillRect(x, y, s, s);
    }
  } else if (kind === 'wood' || kind === 'bark') {
    const isBark = kind === 'bark';
    aCtx.fillStyle = isBark ? '#5b3f2b' : '#855836';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(isBark ? 0.9 : 0.7);
    rCtx.fillRect(0, 0, size, size);
    for (let x = 0; x < size; x += isBark ? 8 : 6) {
      const tone = rand();
      aCtx.fillStyle = isBark
        ? tone > 0.5 ? 'rgba(112,78,54,0.35)' : 'rgba(42,27,18,0.45)'
        : tone > 0.5 ? 'rgba(162,114,72,0.28)' : 'rgba(84,52,30,0.32)';
      const w = (isBark ? 4 : 3) + rand() * 5;
      aCtx.fillRect(x, 0, w, size);
      rCtx.fillStyle = grayStyle(tone > 0.5 ? 0.62 : 0.92, 0.45);
      rCtx.fillRect(x, 0, w, size);
      oCtx.fillStyle = grayStyle(tone > 0.5 ? 0.98 : 0.55, 0.45);
      oCtx.fillRect(x, 0, w, size);
      bCtx.fillStyle = grayStyle(tone > 0.5 ? 0.78 : 0.22, 0.55);
      bCtx.fillRect(x, 0, w, size);
    }
  } else if (kind === 'stone') {
    aCtx.fillStyle = '#8b8780';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(0.82);
    rCtx.fillRect(0, 0, size, size);
    for (let i = 0; i < 180; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 10 + rand() * 28;
      const bright = rand() > 0.5;
      aCtx.fillStyle = bright ? 'rgba(176,170,162,0.24)' : 'rgba(84,80,76,0.26)';
      aCtx.beginPath();
      aCtx.arc(x, y, r, 0, Math.PI * 2);
      aCtx.fill();
      rCtx.fillStyle = grayStyle(bright ? 0.64 : 0.92, 0.3);
      rCtx.beginPath();
      rCtx.arc(x, y, r, 0, Math.PI * 2);
      rCtx.fill();
      oCtx.fillStyle = grayStyle(bright ? 0.98 : 0.68, 0.3);
      oCtx.beginPath();
      oCtx.arc(x, y, r, 0, Math.PI * 2);
      oCtx.fill();
      bCtx.fillStyle = grayStyle(bright ? 0.72 : 0.32, 0.35);
      bCtx.beginPath();
      bCtx.arc(x, y, r, 0, Math.PI * 2);
      bCtx.fill();
    }
  } else if (kind === 'fabric') {
    aCtx.fillStyle = '#e8e4dc';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(0.88);
    rCtx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 6) {
      for (let x = 0; x < size; x += 6) {
        const checker = ((x / 6) + (y / 6)) % 2 === 0;
        aCtx.fillStyle = checker ? 'rgba(255,255,255,0.08)' : 'rgba(30,24,18,0.12)';
        aCtx.fillRect(x, y, 5, 5);
        rCtx.fillStyle = grayStyle(checker ? 0.8 : 0.96);
        rCtx.fillRect(x, y, 5, 5);
        oCtx.fillStyle = grayStyle(checker ? 0.98 : 0.78);
        oCtx.fillRect(x, y, 5, 5);
        bCtx.fillStyle = grayStyle(checker ? 0.76 : 0.32);
        bCtx.fillRect(x, y, 5, 5);
      }
    }
  } else if (kind === 'metal') {
    aCtx.fillStyle = '#d4d8de';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(0.28);
    rCtx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 2) {
      const n = 0.2 + rand() * 0.22;
      rCtx.fillStyle = grayStyle(n, 0.5);
      rCtx.fillRect(0, y, size, 1.5);
      bCtx.fillStyle = grayStyle(0.35 + rand() * 0.3, 0.35);
      bCtx.fillRect(0, y, size, 1.5);
      aCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(40,44,52,0.08)';
      aCtx.fillRect(0, y, size, 1.5);
    }
    // Subtle micro-scratches
    for (let i = 0; i < 40; i += 1) {
      const px = rand() * size;
      const py = rand() * size;
      rCtx.strokeStyle = grayStyle(0.55, 0.45);
      rCtx.beginPath();
      rCtx.moveTo(px, py);
      rCtx.lineTo(px + (rand() - 0.5) * 60, py + (rand() - 0.5) * 20);
      rCtx.stroke();
    }
  } else if (kind === 'skin') {
    aCtx.fillStyle = '#ffffff';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(0.58);
    rCtx.fillRect(0, 0, size, size);
    for (let i = 0; i < 240; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 4 + rand() * 14;
      rCtx.fillStyle = grayStyle(0.46 + rand() * 0.24, 0.28);
      rCtx.beginPath();
      rCtx.arc(x, y, r, 0, Math.PI * 2);
      rCtx.fill();
      bCtx.fillStyle = grayStyle(0.42 + rand() * 0.2, 0.3);
      bCtx.beginPath();
      bCtx.arc(x, y, 2 + rand() * 3, 0, Math.PI * 2);
      bCtx.fill();
    }
  } else {
    // foliage
    aCtx.fillStyle = '#ffffff';
    aCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = grayStyle(0.56);
    rCtx.fillRect(0, 0, size, size);
    for (let i = 0; i < 90; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 8 + rand() * 18;
      aCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(20,38,16,0.16)';
      aCtx.beginPath();
      aCtx.ellipse(x, y, r, r * 0.6, rand() * Math.PI, 0, Math.PI * 2);
      aCtx.fill();
      rCtx.fillStyle = grayStyle(0.44 + rand() * 0.28, 0.45);
      rCtx.beginPath();
      rCtx.ellipse(x, y, r, r * 0.6, rand() * Math.PI, 0, Math.PI * 2);
      rCtx.fill();
      oCtx.fillStyle = grayStyle(i % 2 === 0 ? 1.0 : 0.72, 0.4);
      oCtx.beginPath();
      oCtx.ellipse(x, y, r, r * 0.6, rand() * Math.PI, 0, Math.PI * 2);
      oCtx.fill();
    }
  }

  const map = finalizeTexture(albedoC, repeatX, repeatY, true, false);
  const roughnessMap = finalizeTexture(roughC, repeatX, repeatY, false, false);
  const aoMap = finalizeTexture(aoC, repeatX, repeatY, false, true);
  const bumpMap = finalizeTexture(bumpC, repeatX, repeatY, false, false);

  return {
    map,
    roughnessMap,
    aoMap,
    bumpMap,
    dispose: (): void => {
      map.dispose();
      roughnessMap.dispose();
      aoMap.dispose();
      bumpMap.dispose();
    },
  };
}

/**
 * Injects fast Barré-Brisebois GDC backlit translucent subsurface scattering + warm wrap diffuse
 * into a MeshStandardMaterial via onBeforeCompile with a deterministic customProgramCacheKey.
 */
export function applySubsurfaceScattering(
  material: THREE.MeshStandardMaterial,
  options: SubsurfaceOptions,
): THREE.MeshStandardMaterial {
  const sssColor = new THREE.Color(options.color);
  const distortion = options.distortion ?? 0.28;
  const power = options.power ?? 3.0;
  const scale = options.scale ?? 0.65;
  const ambient = options.ambient ?? 0.18;
  const thickness = options.thickness ?? 0.85;
  const cacheKey = `duskblade-sss-v1-${options.color.toString(16)}`;

  material.userData.sssEnabled = true;
  material.userData.sssColor = options.color;
  material.customProgramCacheKey = (): string => cacheKey;
  material.onBeforeCompile = (shader): void => {
    shader.uniforms.uSssColor = { value: sssColor };
    shader.uniforms.uSssParams = {
      value: new THREE.Vector4(distortion, power, scale * thickness, ambient),
    };
    shader.uniforms.uSssSunDir = { value: SHARED_SSS_SUN_DIR };

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uSssColor;
uniform vec4 uSssParams;
uniform vec3 uSssSunDir;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
{
  vec3 sssSunView = normalize((viewMatrix * vec4(uSssSunDir, 0.0)).xyz);
  vec3 sssViewDir = normalize(vViewPosition);
  vec3 sssHalf = normalize(sssSunView + normal * uSssParams.x);
  float sssBack = pow(clamp(dot(sssViewDir, -sssHalf), 0.0, 1.0), uSssParams.y) * uSssParams.z;
  float sssWrap = max(0.0, (dot(normal, sssSunView) + 0.45) / 1.45) * uSssParams.w;
  reflectedLight.directDiffuse += uSssColor * diffuseColor.rgb * (sssBack + sssWrap);
}`,
      );
  };
  material.needsUpdate = true;
  return material;
}

export function applySkinSSS(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  return applySubsurfaceScattering(material, {
    color: 0xff6d4d,
    distortion: 0.35,
    power: 2.8,
    scale: 0.72,
    ambient: 0.24,
    thickness: 0.85,
  });
}

export function applyFoliageSSS(
  material: THREE.MeshStandardMaterial,
  tintHex = 0xa8d45c,
): THREE.MeshStandardMaterial {
  return applySubsurfaceScattering(material, {
    color: tintHex,
    distortion: 0.24,
    power: 3.4,
    scale: 0.85,
    ambient: 0.2,
    thickness: 0.9,
  });
}

export function applySnowIceSSS(
  material: THREE.MeshStandardMaterial,
  tintHex = 0x70c8ff,
): THREE.MeshStandardMaterial {
  return applySubsurfaceScattering(material, {
    color: tintHex,
    distortion: 0.22,
    power: 2.6,
    scale: 0.68,
    ambient: 0.22,
    thickness: 0.95,
  });
}
