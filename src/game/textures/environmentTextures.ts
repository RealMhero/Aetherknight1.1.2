import * as THREE from 'three';
import { createCanvas, seededRandom, type RegisterTextureFn } from './types';

export interface EnvironmentTextureGroup {
  grassColor: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  grassRoughness: THREE.CanvasTexture;
  barkColor: THREE.CanvasTexture;
  barkBump: THREE.CanvasTexture;
  stoneRockColor: THREE.CanvasTexture;
  stoneRockBump: THREE.CanvasTexture;
  stoneRockRoughness: THREE.CanvasTexture;
  treeLeafColor: THREE.CanvasTexture;
  castleStoneColor: THREE.CanvasTexture;
  castleStoneBump: THREE.CanvasTexture;
}

export function buildEnvironmentTextures(register: RegisterTextureFn): EnvironmentTextureGroup {
  // 1. 512x512 High-Detail Meadow Grass Ground + Bump + Roughness
  const [gColC, gColCtx] = createCanvas(512, 512);
  const [gBmpC, gBmpCtx] = createCanvas(512, 512);
  const [gRghC, gRghCtx] = createCanvas(512, 512);
  const randGrass = seededRandom(4091);

  gColCtx.fillStyle = '#244d21';
  gColCtx.fillRect(0, 0, 512, 512);
  gBmpCtx.fillStyle = '#404040';
  gBmpCtx.fillRect(0, 0, 512, 512);
  gRghCtx.fillStyle = '#cfcfcf';
  gRghCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 200; i++) {
    const x = randGrass() * 512;
    const y = randGrass() * 512;
    const r = 8 + randGrass() * 22;
    const isSoil = randGrass() < 0.24;
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        if (x + ox < -r || x + ox > 512 + r || y + oy < -r || y + oy > 512 + r) continue;
        const grad = gColCtx.createRadialGradient(x + ox, y + oy, 1, x + ox, y + oy, r);
        grad.addColorStop(0, isSoil ? 'rgba(58, 46, 30, 0.34)' : 'rgba(54, 118, 44, 0.30)');
        grad.addColorStop(1, 'rgba(36, 77, 33, 0)');
        gColCtx.fillStyle = grad;
        gColCtx.beginPath();
        gColCtx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        gColCtx.fill();
      }
    }
  }

  const grassPalette = ['#2d6126', '#38762d', '#498c38', '#5ba242', '#22491e', '#6cb34b', '#7ec258'];
  for (let i = 0; i < 2400; i++) {
    const x = randGrass() * 512;
    const y = randGrass() * 512;
    const len = 6 + randGrass() * 11;
    const angle = -Math.PI / 2 + (randGrass() - 0.5) * 1.6;
    const dx = Math.cos(angle) * len;
    const dy = Math.sin(angle) * len;
    const col = grassPalette[Math.floor(randGrass() * grassPalette.length)];
    const bmpVal = Math.floor(110 + randGrass() * 140);
    const rghVal = Math.floor(145 + randGrass() * 80);
    const width = 0.8 + randGrass() * 1.1;

    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        const sx = x + ox;
        const sy = y + oy;
        if (sx < -14 || sx > 526 || sy < -14 || sy > 526) continue;

        gColCtx.strokeStyle = col;
        gColCtx.lineWidth = width;
        gColCtx.lineCap = 'round';
        gColCtx.beginPath();
        gColCtx.moveTo(sx, sy);
        gColCtx.quadraticCurveTo(sx + dx * 0.4 + 1, sy + dy * 0.5, sx + dx, sy + dy);
        gColCtx.stroke();

        gBmpCtx.strokeStyle = `rgb(${bmpVal},${bmpVal},${bmpVal})`;
        gBmpCtx.lineWidth = width;
        gBmpCtx.beginPath();
        gBmpCtx.moveTo(sx, sy);
        gBmpCtx.lineTo(sx + dx, sy + dy);
        gBmpCtx.stroke();

        gRghCtx.strokeStyle = `rgb(${rghVal},${rghVal},${rghVal})`;
        gRghCtx.lineWidth = width;
        gRghCtx.beginPath();
        gRghCtx.moveTo(sx, sy);
        gRghCtx.lineTo(sx + dx, sy + dy);
        gRghCtx.stroke();
      }
    }
  }

  for (let i = 0; i < 160; i++) {
    const x = randGrass() * 512;
    const y = randGrass() * 512;
    gColCtx.fillStyle = randGrass() > 0.25 ? 'rgba(130, 198, 92, 0.58)' : 'rgba(225, 245, 200, 0.58)';
    gColCtx.beginPath();
    gColCtx.arc(x, y, 1.0 + randGrass() * 1.1, 0, Math.PI * 2);
    gColCtx.fill();
  }

  const grassColor = register(new THREE.CanvasTexture(gColC), true, 52);
  const grassBump = register(new THREE.CanvasTexture(gBmpC), false, 52);
  const grassRoughness = register(new THREE.CanvasTexture(gRghC), false, 52);

  // 2. Ancient Bark Texture (512x512)
  const [bColC, bColCtx] = createCanvas(512, 512);
  const [bBmpC, bBmpCtx] = createCanvas(512, 512);
  const randBark = seededRandom(8821);

  bColCtx.fillStyle = '#3c2b21';
  bColCtx.fillRect(0, 0, 512, 512);
  bBmpCtx.fillStyle = '#6c6c6c';
  bBmpCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 650; i++) {
    const x = randBark() * 512;
    const y = randBark() * 512;
    const h = 36 + randBark() * 115;
    const w = 1.8 + randBark() * 6.0;
    const dark = randBark() > 0.45;
    bColCtx.fillStyle = dark ? 'rgba(24, 16, 12, 0.68)' : 'rgba(98, 76, 60, 0.48)';
    bColCtx.fillRect(x, y, w, h);
    bBmpCtx.fillStyle = dark ? '#202020' : '#d2d2d2';
    bBmpCtx.fillRect(x, y, w, h);
  }
  for (let i = 0; i < 85; i++) {
    const x = randBark() * 512;
    const y = randBark() * 512;
    bColCtx.fillStyle = 'rgba(72, 152, 86, 0.36)';
    bColCtx.beginPath();
    bColCtx.ellipse(x, y, 6 + randBark() * 10, 18 + randBark() * 28, 0, 0, Math.PI * 2);
    bColCtx.fill();
  }

  const barkColor = register(new THREE.CanvasTexture(bColC), true, 2);
  const barkBump = register(new THREE.CanvasTexture(bBmpC), false, 2);

  // 2b. Realistic Stratified Natural Stone & Moss Texture
  const [srColC, srColCtx] = createCanvas(512, 512);
  const [srBmpC, srBmpCtx] = createCanvas(512, 512);
  const [srRghC, srRghCtx] = createCanvas(512, 512);
  const randNaturalRock = seededRandom(9941);

  srColCtx.fillStyle = '#737b79';
  srColCtx.fillRect(0, 0, 512, 512);
  srBmpCtx.fillStyle = '#848484';
  srBmpCtx.fillRect(0, 0, 512, 512);
  srRghCtx.fillStyle = '#d4d4d4';
  srRghCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 950; i++) {
    const x = randNaturalRock() * 512;
    const y = randNaturalRock() * 512;
    const rx = 8 + randNaturalRock() * 34;
    const ry = 4 + randNaturalRock() * 16;
    const ang = (randNaturalRock() - 0.5) * 0.45;
    const tone = Math.floor(82 + randNaturalRock() * 68);
    const warm = Math.floor((randNaturalRock() - 0.5) * 14);
    srColCtx.fillStyle = `rgba(${tone + warm}, ${tone + 3}, ${tone - warm + 2}, 0.28)`;
    srColCtx.beginPath();
    srColCtx.ellipse(x, y, rx, ry, ang, 0, Math.PI * 2);
    srColCtx.fill();

    const bv = Math.floor(95 + randNaturalRock() * 120);
    srBmpCtx.fillStyle = `rgba(${bv},${bv},${bv}, 0.32)`;
    srBmpCtx.beginPath();
    srBmpCtx.ellipse(x, y, rx, ry, ang, 0, Math.PI * 2);
    srBmpCtx.fill();
  }

  for (let i = 0; i < 65; i++) {
    let cx = randNaturalRock() * 512;
    let cy = randNaturalRock() * 512;
    const steps = 6 + Math.floor(randNaturalRock() * 8);
    const dir = (randNaturalRock() - 0.5) * Math.PI;
    srColCtx.strokeStyle = 'rgba(32, 36, 38, 0.72)';
    srColCtx.lineWidth = 1.2 + randNaturalRock() * 2.2;
    srColCtx.beginPath();
    srColCtx.moveTo(cx, cy);

    srBmpCtx.strokeStyle = '#181818';
    srBmpCtx.lineWidth = srColCtx.lineWidth + 1.0;
    srBmpCtx.beginPath();
    srBmpCtx.moveTo(cx, cy);

    for (let s = 0; s < steps; s++) {
      cx += Math.cos(dir + (randNaturalRock() - 0.5) * 1.1) * (10 + randNaturalRock() * 18);
      cy += Math.sin(dir + (randNaturalRock() - 0.5) * 1.1) * (10 + randNaturalRock() * 18);
      srColCtx.lineTo(cx, cy);
      srBmpCtx.lineTo(cx, cy);
    }
    srColCtx.stroke();
    srBmpCtx.stroke();
  }

  for (let i = 0; i < 3200; i++) {
    const x = randNaturalRock() * 512;
    const y = randNaturalRock() * 512;
    const isLight = randNaturalRock() > 0.48;
    srColCtx.fillStyle = isLight ? 'rgba(218, 224, 222, 0.24)' : 'rgba(38, 42, 44, 0.28)';
    srColCtx.fillRect(x, y, 1.5, 1.5);
    srRghCtx.fillStyle = isLight ? '#aaaaaa' : '#eaeaea';
    srRghCtx.fillRect(x, y, 2, 2);
  }
  for (let i = 0; i < 95; i++) {
    const x = randNaturalRock() * 512;
    const y = randNaturalRock() * 512;
    const r = 6 + randNaturalRock() * 16;
    const mossGrad = srColCtx.createRadialGradient(x, y, 1, x, y, r);
    mossGrad.addColorStop(0, 'rgba(72, 118, 60, 0.52)');
    mossGrad.addColorStop(1, 'rgba(72, 118, 60, 0)');
    srColCtx.fillStyle = mossGrad;
    srColCtx.beginPath();
    srColCtx.arc(x, y, r, 0, Math.PI * 2);
    srColCtx.fill();
  }

  const stoneRockColor = register(new THREE.CanvasTexture(srColC), true, 2);
  const stoneRockBump = register(new THREE.CanvasTexture(srBmpC), false, 2);
  const stoneRockRoughness = register(new THREE.CanvasTexture(srRghC), false, 2);

  // 2c. Alpha-Cutout Botanical Tree Leaf Cluster Texture
  const [lfC, lfCtx] = createCanvas(512, 512);
  const randLeaf = seededRandom(5527);
  lfCtx.clearRect(0, 0, 512, 512);

  lfCtx.strokeStyle = '#433022';
  lfCtx.lineWidth = 6.5;
  lfCtx.lineCap = 'round';
  lfCtx.beginPath();
  lfCtx.moveTo(256, 476);
  lfCtx.quadraticCurveTo(252, 290, 256, 108);
  lfCtx.moveTo(256, 352);
  lfCtx.quadraticCurveTo(162, 268, 92, 195);
  lfCtx.moveTo(256, 336);
  lfCtx.quadraticCurveTo(352, 252, 418, 182);
  lfCtx.moveTo(256, 232);
  lfCtx.quadraticCurveTo(186, 168, 134, 114);
  lfCtx.moveTo(256, 224);
  lfCtx.quadraticCurveTo(328, 160, 378, 112);
  lfCtx.stroke();

  const totalLeaves = 125;
  for (let i = 0; i < totalLeaves; i++) {
    const isInner = i < 48;
    const angle = randLeaf() * Math.PI * 2;
    const maxR = isInner ? 128 : 188;
    const dist = Math.pow(randLeaf(), isInner ? 0.8 : 0.56) * maxR;
    const lx = 256 + Math.cos(angle) * dist * 1.06;
    const ly = 250 + Math.sin(angle) * dist * 0.98;
    const leafRot = angle + (randLeaf() - 0.5) * 0.95;
    const leafLen = (isInner ? 40 : 34) + randLeaf() * 34;
    const leafWid = (isInner ? 18 : 15) + randLeaf() * 14;
    const shade = isInner ? 0.48 + randLeaf() * 0.24 : 0.78 + randLeaf() * 0.34;
    const warmTint = randLeaf() * 20 - 6;
    const r = Math.min(255, Math.max(20, Math.floor((164 + warmTint) * shade)));
    const g = Math.min(255, Math.max(30, Math.floor(234 * shade)));
    const b = Math.min(255, Math.max(20, Math.floor((156 - warmTint * 0.4) * shade)));

    lfCtx.save();
    lfCtx.translate(lx, ly);
    lfCtx.rotate(leafRot);

    const lGrad = lfCtx.createLinearGradient(-leafLen * 0.52, 0, leafLen * 0.56, 0);
    lGrad.addColorStop(0, `rgb(${Math.floor(r * 0.62)}, ${Math.floor(g * 0.68)}, ${Math.floor(b * 0.62)})`);
    lGrad.addColorStop(0.55, `rgb(${r}, ${g}, ${b})`);
    lGrad.addColorStop(
      1,
      `rgb(${Math.min(255, Math.floor(r * 1.18))}, ${Math.min(255, Math.floor(g * 1.1))}, ${Math.min(255, Math.floor(b * 1.12))})`,
    );
    lfCtx.fillStyle = lGrad;
    lfCtx.beginPath();
    lfCtx.moveTo(-leafLen * 0.52, 0);
    lfCtx.quadraticCurveTo(-leafLen * 0.08, -leafWid, leafLen * 0.56, 0);
    lfCtx.quadraticCurveTo(-leafLen * 0.08, leafWid, -leafLen * 0.52, 0);
    lfCtx.closePath();
    lfCtx.fill();

    lfCtx.strokeStyle = isInner ? 'rgba(18, 46, 22, 0.55)' : 'rgba(26, 68, 30, 0.44)';
    lfCtx.lineWidth = 1.35;
    lfCtx.stroke();

    lfCtx.strokeStyle = isInner ? 'rgba(145, 195, 130, 0.25)' : 'rgba(228, 252, 198, 0.46)';
    lfCtx.lineWidth = 1.05;
    lfCtx.beginPath();
    lfCtx.moveTo(-leafLen * 0.44, 0);
    lfCtx.lineTo(leafLen * 0.38, 0);
    lfCtx.moveTo(-leafLen * 0.14, 0);
    lfCtx.lineTo(leafLen * 0.04, -leafWid * 0.55);
    lfCtx.moveTo(-leafLen * 0.14, 0);
    lfCtx.lineTo(leafLen * 0.04, leafWid * 0.55);
    lfCtx.stroke();

    lfCtx.restore();
  }

  const treeLeafColor = register(new THREE.CanvasTexture(lfC), true, 1);
  treeLeafColor.wrapS = THREE.ClampToEdgeWrapping;
  treeLeafColor.wrapT = THREE.ClampToEdgeWrapping;

  // 3. Detailed Castle Ashlar & Weathered Stone Texture
  const [cColC, cColCtx] = createCanvas(512, 512);
  const [cBmpC, cBmpCtx] = createCanvas(512, 512);
  const randStone = seededRandom(5513);

  cColCtx.fillStyle = '#aeb7c0';
  cColCtx.fillRect(0, 0, 512, 512);
  cBmpCtx.fillStyle = '#909090';
  cBmpCtx.fillRect(0, 0, 512, 512);

  const rows = 10;
  const cols = 5;
  const rowH = 512 / rows;
  const colW = 512 / cols;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const bx = c * colW + offset;
      const by = r * rowH;
      const shade = Math.floor(178 + (randStone() - 0.5) * 42);
      cColCtx.fillStyle = `rgb(${shade - 6}, ${shade}, ${shade + 7})`;
      cColCtx.fillRect(bx + 3, by + 3, colW - 6, rowH - 6);
      cColCtx.strokeStyle = 'rgba(54, 62, 74, 0.78)';
      cColCtx.lineWidth = 3;
      cColCtx.strokeRect(bx + 1.5, by + 1.5, colW - 3, rowH - 3);

      const bShade = Math.floor(165 + (randStone() - 0.5) * 48);
      cBmpCtx.fillStyle = `rgb(${bShade},${bShade},${bShade})`;
      cBmpCtx.fillRect(bx + 3, by + 3, colW - 6, rowH - 6);
      cBmpCtx.strokeStyle = '#242424';
      cBmpCtx.lineWidth = 3.5;
      cBmpCtx.strokeRect(bx + 1.5, by + 1.5, colW - 3, rowH - 3);
    }
  }
  for (let i = 0; i < 2400; i++) {
    const x = randStone() * 512;
    const y = randStone() * 512;
    const dark = randStone() > 0.5;
    cColCtx.fillStyle = dark ? 'rgba(42, 48, 56, 0.22)' : 'rgba(240, 244, 248, 0.20)';
    cColCtx.fillRect(x, y, 2, 2);
    cBmpCtx.fillStyle = dark ? 'rgba(55,55,55,0.35)' : 'rgba(220,220,220,0.30)';
    cBmpCtx.fillRect(x, y, 2, 2);
  }

  const castleStoneColor = register(new THREE.CanvasTexture(cColC), true, 3);
  const castleStoneBump = register(new THREE.CanvasTexture(cBmpC), false, 3);

  return {
    grassColor,
    grassBump,
    grassRoughness,
    barkColor,
    barkBump,
    stoneRockColor,
    stoneRockBump,
    stoneRockRoughness,
    treeLeafColor,
    castleStoneColor,
    castleStoneBump,
  };
}
