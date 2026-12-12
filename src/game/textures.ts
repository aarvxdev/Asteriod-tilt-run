import * as THREE from 'three';

export interface ProceduralTextureSet {
  nebula: THREE.CanvasTexture;
  planetAlbedo: THREE.CanvasTexture;
  planetBump: THREE.CanvasTexture;
  planetRing: THREE.CanvasTexture;
  rockBump: THREE.CanvasTexture;
  rockRoughness: THREE.CanvasTexture;
  magmaEmissive: THREE.CanvasTexture;
  hullAlbedo: THREE.CanvasTexture;
  hullBump: THREE.CanvasTexture;
  starSprite: THREE.CanvasTexture;
  dispose: () => void;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function buildNebulaTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 512);
  const rand = makeRng(4207);

  // Deep obsidian-indigo base with subtle vertical richness.
  const base = ctx.createLinearGradient(0, 0, 0, 512);
  base.addColorStop(0, '#040712');
  base.addColorStop(0.35, '#070d1e');
  base.addColorStop(0.55, '#0c1224');
  base.addColorStop(0.8, '#080a17');
  base.addColorStop(1, '#03050d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 1024, 512);

  // Broad diagonal cosmic dust bands: deep slate blue & quiet teal wisps.
  const paintCloud = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    angle: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.scale(1, ry / rx);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    grad.addColorStop(0, `rgba(${r},${g},${b},${alpha})`);
    grad.addColorStop(0.45, `rgba(${r},${g},${b},${alpha * 0.42})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  for (let i = 0; i < 42; i++) {
    const t = i / 42;
    const cx = t * 1024 + (rand() - 0.5) * 110;
    const cy = 248 + Math.sin(t * Math.PI * 2 + 0.5) * 76 + (rand() - 0.5) * 85;
    const rx = 95 + rand() * 190;
    const ry = 36 + rand() * 88;
    const angle = -0.35 + (rand() - 0.5) * 0.55;
    if (i % 3 === 0) {
      paintCloud(cx, cy, rx, ry, angle, 28, 72, 118, 0.14 + rand() * 0.1);
    } else if (i % 3 === 1) {
      paintCloud(cx, cy, rx, ry, angle, 22, 92, 112, 0.09 + rand() * 0.08);
    } else {
      paintCloud(cx, cy, rx, ry, angle, 152, 74, 38, 0.11 + rand() * 0.1);
    }
  }

  // Focal warm amber-rust nebula lane aligned toward forward flight azimuth (-Z sits near u=0.25/0.75 on SphereGeometry).
  const warmAnchors = [
    [256, 226, 215, 78, -0.26, 188, 92, 42, 0.2],
    [296, 206, 140, 52, -0.2, 232, 134, 68, 0.16],
    [768, 228, 225, 80, -0.24, 178, 86, 40, 0.19],
    [806, 204, 145, 54, -0.18, 228, 128, 62, 0.15],
    [512, 240, 240, 90, 0.18, 26, 82, 116, 0.16],
    [680, 265, 190, 72, 0.25, 24, 96, 122, 0.14],
    [185, 272, 185, 72, 0.22, 24, 90, 120, 0.14],
  ] as const;
  for (const [cx, cy, rx, ry, ang, r, g, b, a] of warmAnchors) {
    paintCloud(cx, cy, rx, ry, ang, r, g, b, a);
    paintCloud(cx - 1024, cy, rx, ry, ang, r, g, b, a);
    paintCloud(cx + 1024, cy, rx, ry, ang, r, g, b, a);
  }

  // Dark absorbing dust rifts for authentic photographic depth contrast.
  for (let i = 0; i < 26; i++) {
    const cx = rand() * 1024;
    const cy = 190 + rand() * 145;
    paintCloud(cx, cy, 45 + rand() * 120, 14 + rand() * 34, -0.25 + (rand() - 0.5) * 0.4, 4, 6, 14, 0.36);
  }

  // Rich anti-banding micro-grain across the dark nebula field.
  const img = ctx.getImageData(0, 0, 1024, 512);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const jitter = (rand() - 0.5) * 5;
    px[i] = Math.max(0, Math.min(255, px[i] + jitter));
    px[i + 1] = Math.max(0, Math.min(255, px[i + 1] + jitter));
    px[i + 2] = Math.max(0, Math.min(255, px[i + 2] + jitter));
  }
  ctx.putImageData(img, 0, 0);

  // Soft crisp background micro-stars concentrated closer to galactic equator to avoid polar stretch.
  for (let i = 0; i < 650; i++) {
    const x = rand() * 1024;
    const y = 72 + rand() * 368;
    const rad = rand() < 0.86 ? 0.65 : 1.15;
    const tint = rand();
    ctx.fillStyle =
      tint < 0.65
        ? `rgba(226,236,255,${0.22 + rand() * 0.42})`
        : tint < 0.88
          ? `rgba(255,222,184,${0.22 + rand() * 0.4})`
          : `rgba(170,228,255,${0.22 + rand() * 0.4})`;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function buildPlanetTextures(maxAnisotropy: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  ring: THREE.CanvasTexture;
} {
  const [canvas, ctx] = makeCanvas(512, 256);
  const [bCanvas, bCtx] = makeCanvas(512, 256);
  const rand = makeRng(9012);

  // Warm ochre-umber banded gas giant / arid exoplanet palette complementing amber ship & cyan cells.
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#1e2230');
  grad.addColorStop(0.14, '#3d333c');
  grad.addColorStop(0.28, '#774c3b');
  grad.addColorStop(0.41, '#a96e4c');
  grad.addColorStop(0.52, '#5a3a35');
  grad.addColorStop(0.64, '#c2875e');
  grad.addColorStop(0.76, '#7c4c3a');
  grad.addColorStop(0.89, '#39313d');
  grad.addColorStop(1.0, '#181c28');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 512, 256);

  for (let i = 0; i < 88; i++) {
    const y = rand() * 256;
    const h = 2 + rand() * 11;
    const bright = rand();
    ctx.fillStyle =
      bright > 0.55
        ? `rgba(240,182,130,${0.06 + rand() * 0.14})`
        : bright > 0.25
          ? `rgba(62,38,38,${0.08 + rand() * 0.16})`
          : `rgba(98,128,158,${0.05 + rand() * 0.08})`;
    ctx.fillRect(0, y, 512, h);

    const gray = Math.floor(96 + bright * 90);
    bCtx.fillStyle = `rgba(${gray},${gray},${gray},0.22)`;
    bCtx.fillRect(0, y, 512, h);
  }

  // Soft swirling jet-stream ovals.
  for (let i = 0; i < 22; i++) {
    const cx = rand() * 512;
    const cy = 36 + rand() * 184;
    const rx = 18 + rand() * 58;
    const ry = 4 + rand() * 11;
    const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, rx);
    const warm = rand() > 0.4;
    g.addColorStop(0, warm ? 'rgba(246,196,144,0.22)' : 'rgba(54,34,36,0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.translate(-cx, -cy);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Radial ring alpha texture mapped along U.
  const [rCanvas, rCtx] = makeCanvas(256, 8);
  for (let x = 0; x < 256; x++) {
    const t = x / 255;
    const edgeFade = Math.sin(t * Math.PI);
    const fineBands =
      0.55 +
      0.28 * Math.sin(t * 54) +
      0.17 * Math.cos(t * 127 + 0.8);
    const cassiniGap = t > 0.56 && t < 0.64 ? 0.12 : 1.0;
    const alpha = Math.max(0, Math.min(0.62, edgeFade * fineBands * cassiniGap * 0.68));
    const r = Math.round(188 + 42 * Math.sin(t * 22));
    const g = Math.round(154 + 34 * Math.sin(t * 22));
    const b = Math.round(126 + 26 * Math.cos(t * 17));
    rCtx.fillStyle = `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
    rCtx.fillRect(x, 0, 1, 8);
  }

  const albedo = new THREE.CanvasTexture(canvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.anisotropy = maxAnisotropy;

  const bump = new THREE.CanvasTexture(bCanvas);
  bump.wrapS = THREE.RepeatWrapping;

  const ring = new THREE.CanvasTexture(rCanvas);
  ring.colorSpace = THREE.SRGBColorSpace;

  return { albedo, bump, ring };
}

function buildRockTextures(maxAnisotropy: number): {
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  magma: THREE.CanvasTexture;
} {
  const [bCanvas, bCtx] = makeCanvas(256, 256);
  const [rCanvas, rCtx] = makeCanvas(256, 256);
  const [mCanvas, mCtx] = makeCanvas(256, 256);
  const rand = makeRng(1337);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, 256, 256);
  mCtx.fillStyle = '#000000';
  mCtx.fillRect(0, 0, 256, 256);

  // Tileable mineral grain and rock strata speckles.
  for (let i = 0; i < 1400; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const sz = 1 + rand() * 4;
    const v = Math.floor(85 + rand() * 110);
    bCtx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    bCtx.fillRect(x, y, sz, sz);

    const rv = Math.floor(165 + rand() * 82);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.35)`;
    rCtx.fillRect(x, y, sz, sz);
  }

  // Impact micro-craters wrapped across edges.
  for (let i = 0; i < 42; i++) {
    const cx = rand() * 256;
    const cy = rand() * 256;
    const rad = 5 + rand() * 19;
    for (const ox of [-256, 0, 256]) {
      for (const oy of [-256, 0, 256]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px + rad < 0 || px - rad > 256 || py + rad < 0 || py - rad > 256) continue;
        const g = bCtx.createRadialGradient(px, py, rad * 0.15, px, py, rad);
        g.addColorStop(0, 'rgba(32,32,32,0.55)');
        g.addColorStop(0.72, 'rgba(60,60,60,0.42)');
        g.addColorStop(0.88, 'rgba(218,218,218,0.45)');
        g.addColorStop(1, 'rgba(128,128,128,0)');
        bCtx.fillStyle = g;
        bCtx.beginPath();
        bCtx.arc(px, py, rad, 0, Math.PI * 2);
        bCtx.fill();
      }
    }
  }

  // Incandescent fissure veins for explosive volatile magma cores.
  for (let i = 0; i < 18; i++) {
    let x = rand() * 256;
    let y = rand() * 256;
    mCtx.strokeStyle = i % 2 === 0 ? 'rgba(255,96,28,0.92)' : 'rgba(255,196,76,0.95)';
    mCtx.lineWidth = i % 2 === 0 ? 5.2 : 2.1;
    mCtx.lineCap = 'round';
    mCtx.lineJoin = 'round';
    mCtx.beginPath();
    mCtx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rand() - 0.5) * 68;
      y += (rand() - 0.5) * 68;
      mCtx.lineTo(x, y);
    }
    mCtx.stroke();
  }

  const setupWrap = (tex: THREE.CanvasTexture, isColor = false) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = maxAnisotropy;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  return {
    bump: setupWrap(new THREE.CanvasTexture(bCanvas), false),
    roughness: setupWrap(new THREE.CanvasTexture(rCanvas), false),
    magma: setupWrap(new THREE.CanvasTexture(mCanvas), true),
  };
}

function buildHullTextures(maxAnisotropy: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const [canvas, ctx] = makeCanvas(256, 256);
  const [bCanvas, bCtx] = makeCanvas(256, 256);
  const rand = makeRng(771);

  ctx.fillStyle = '#e2d7c6';
  ctx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, 256, 256);

  // Subtle brushed metal longitudinal streaks.
  for (let i = 0; i < 340; i++) {
    const x = rand() * 256;
    const v = 206 + Math.floor(rand() * 34);
    ctx.fillStyle = `rgba(${v},${v - 9},${v - 22},0.16)`;
    ctx.fillRect(x, 0, 1 + rand() * 2, 256);
  }

  // Crisp aerospace panel seam grid.
  const lines = [32, 96, 160, 224];
  ctx.strokeStyle = 'rgba(42, 46, 56, 0.32)';
  ctx.lineWidth = 2;
  bCtx.strokeStyle = 'rgba(28, 28, 28, 0.85)';
  bCtx.lineWidth = 2;
  for (const pos of lines) {
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(256, pos);
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, 256);
    ctx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(0, pos);
    bCtx.lineTo(256, pos);
    bCtx.moveTo(pos, 0);
    bCtx.lineTo(pos, 256);
    bCtx.stroke();
  }

  // Subtle rivet accents near panel corners.
  bCtx.fillStyle = '#d8d8d8';
  for (const y of lines) {
    for (const x of lines) {
      bCtx.fillRect(x + 5, y + 5, 2, 2);
      bCtx.fillRect(x - 7, y + 5, 2, 2);
    }
  }

  const albedo = new THREE.CanvasTexture(canvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = maxAnisotropy;

  const bump = new THREE.CanvasTexture(bCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = maxAnisotropy;

  return { albedo, bump };
}

function buildStarSpriteTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,250,242,0.88)');
  g.addColorStop(0.62, 'rgba(215,232,255,0.22)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));
  const nebula = buildNebulaTexture();
  const planet = buildPlanetTextures(aniso);
  const rock = buildRockTextures(aniso);
  const hull = buildHullTextures(aniso);
  const starSprite = buildStarSpriteTexture();

  const all = [
    nebula,
    planet.albedo,
    planet.bump,
    planet.ring,
    rock.bump,
    rock.roughness,
    rock.magma,
    hull.albedo,
    hull.bump,
    starSprite,
  ];

  return {
    nebula,
    planetAlbedo: planet.albedo,
    planetBump: planet.bump,
    planetRing: planet.ring,
    rockBump: rock.bump,
    rockRoughness: rock.roughness,
    magmaEmissive: rock.magma,
    hullAlbedo: hull.albedo,
    hullBump: hull.bump,
    starSprite,
    dispose: () => {
      for (const tex of all) tex.dispose();
    },
  };
}
