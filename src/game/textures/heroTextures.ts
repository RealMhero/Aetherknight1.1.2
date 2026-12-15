import * as THREE from 'three';
import { createCanvas, seededRandom, type RegisterTextureFn } from './types';

export interface HeroTextureGroup {
  shortsFabric: THREE.CanvasTexture;
  skinDetail: THREE.CanvasTexture;
  faceMap: THREE.CanvasTexture;
  hairMap: THREE.CanvasTexture;
  sparkSprite: THREE.CanvasTexture;
  softGlowSprite: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  armorSteel: THREE.CanvasTexture;
  armorBump: THREE.CanvasTexture;
  chainmail: THREE.CanvasTexture;
  chainmailBump: THREE.CanvasTexture;
  shieldWood: THREE.CanvasTexture;
  shieldFiligree: THREE.CanvasTexture;
  capeCloth: THREE.CanvasTexture;
  seraphicTabard: THREE.CanvasTexture;
  featherVane: THREE.CanvasTexture;
  magicRuneRing: THREE.CanvasTexture;
}

export function buildHeroTextures(register: RegisterTextureFn): HeroTextureGroup {
  // 4. Athletic Grey Shorts Texture
  const [sC, sCtx] = createCanvas(256, 256);
  sCtx.fillStyle = '#73777e';
  sCtx.fillRect(0, 0, 256, 256);
  const randFab = seededRandom(1212);
  for (let i = 0; i < 2500; i++) {
    const x = randFab() * 256;
    const y = randFab() * 256;
    sCtx.fillStyle = randFab() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    sCtx.fillRect(x, y, 2, 1);
  }
  sCtx.fillStyle = '#53575e';
  sCtx.fillRect(0, 0, 256, 24);
  sCtx.strokeStyle = '#3c4047';
  sCtx.lineWidth = 2;
  sCtx.beginPath();
  sCtx.moveTo(0, 24);
  sCtx.lineTo(256, 24);
  sCtx.stroke();
  const shortsFabric = register(new THREE.CanvasTexture(sC), true, 1);
  shortsFabric.wrapS = THREE.ClampToEdgeWrapping;
  shortsFabric.wrapT = THREE.ClampToEdgeWrapping;

  // 5. Anatomical Skin Shading Texture
  const [skC, skCtx] = createCanvas(256, 256);
  const skGrad = skCtx.createLinearGradient(0, 0, 0, 256);
  skGrad.addColorStop(0, '#efc1a1');
  skGrad.addColorStop(0.5, '#e7b18e');
  skGrad.addColorStop(1, '#dc9f7a');
  skCtx.fillStyle = skGrad;
  skCtx.fillRect(0, 0, 256, 256);
  const randSkin = seededRandom(331);
  for (let i = 0; i < 1400; i++) {
    skCtx.fillStyle = randSkin() > 0.5 ? 'rgba(255,235,215,0.05)' : 'rgba(180,115,75,0.04)';
    skCtx.fillRect(randSkin() * 256, randSkin() * 256, 2, 2);
  }
  const skinDetail = register(new THREE.CanvasTexture(skC), true, 1);
  skinDetail.wrapS = THREE.ClampToEdgeWrapping;
  skinDetail.wrapT = THREE.ClampToEdgeWrapping;

  // 6. Character Face Contour & Skin Shading Map
  const [fC, fCtx] = createCanvas(512, 512);
  fCtx.fillStyle = '#ebba98';
  fCtx.fillRect(0, 0, 512, 512);

  const cheekGrad = fCtx.createRadialGradient(256, 252, 24, 256, 260, 210);
  cheekGrad.addColorStop(0, 'rgba(250, 208, 178, 0.42)');
  cheekGrad.addColorStop(0.55, 'rgba(232, 175, 140, 0.22)');
  cheekGrad.addColorStop(1, 'rgba(182, 118, 84, 0.34)');
  fCtx.fillStyle = cheekGrad;
  fCtx.fillRect(0, 0, 512, 512);

  for (const ex of [218, 294]) {
    const orbGrad = fCtx.createRadialGradient(ex, 238, 4, ex, 238, 32);
    orbGrad.addColorStop(0, 'rgba(148, 88, 64, 0.46)');
    orbGrad.addColorStop(0.6, 'rgba(176, 112, 82, 0.22)');
    orbGrad.addColorStop(1, 'rgba(176, 112, 82, 0)');
    fCtx.fillStyle = orbGrad;
    fCtx.beginPath();
    fCtx.ellipse(ex, 238, 30, 20, 0, 0, Math.PI * 2);
    fCtx.fill();
  }

  for (const cx of [190, 322]) {
    const blush = fCtx.createRadialGradient(cx, 276, 4, cx, 276, 44);
    blush.addColorStop(0, 'rgba(222, 134, 112, 0.24)');
    blush.addColorStop(1, 'rgba(222, 134, 112, 0)');
    fCtx.fillStyle = blush;
    fCtx.beginPath();
    fCtx.arc(cx, 276, 44, 0, Math.PI * 2);
    fCtx.fill();
  }

  const noseHi = fCtx.createLinearGradient(256, 224, 256, 294);
  noseHi.addColorStop(0, 'rgba(255, 224, 198, 0.34)');
  noseHi.addColorStop(1, 'rgba(255, 224, 198, 0.10)');
  fCtx.fillStyle = noseHi;
  fCtx.beginPath();
  fCtx.ellipse(256, 258, 9, 32, 0, 0, Math.PI * 2);
  fCtx.fill();

  fCtx.fillStyle = 'rgba(162, 98, 72, 0.26)';
  fCtx.beginPath();
  fCtx.ellipse(256, 305, 6, 11, 0, 0, Math.PI * 2);
  fCtx.fill();

  const lipGrad = fCtx.createRadialGradient(256, 326, 3, 256, 326, 28);
  lipGrad.addColorStop(0, 'rgba(190, 108, 92, 0.55)');
  lipGrad.addColorStop(1, 'rgba(190, 108, 92, 0)');
  fCtx.fillStyle = lipGrad;
  fCtx.beginPath();
  fCtx.ellipse(256, 326, 26, 11, 0, 0, Math.PI * 2);
  fCtx.fill();

  const faceMap = register(new THREE.CanvasTexture(fC), true, 1);
  faceMap.wrapS = THREE.ClampToEdgeWrapping;
  faceMap.wrapT = THREE.ClampToEdgeWrapping;

  // 7. Hair Texture
  const [hC, hCtx] = createCanvas(256, 256);
  hCtx.fillStyle = '#5b4232';
  hCtx.fillRect(0, 0, 256, 256);
  const randHair = seededRandom(773);
  for (let i = 0; i < 1800; i++) {
    const x = randHair() * 256;
    const y = randHair() * 256;
    hCtx.strokeStyle = randHair() > 0.5 ? 'rgba(115, 86, 65, 0.45)' : 'rgba(52, 36, 26, 0.5)';
    hCtx.lineWidth = 1.5;
    hCtx.beginPath();
    hCtx.moveTo(x, y);
    hCtx.lineTo(x + (randHair() - 0.5) * 6, y + 14 + randHair() * 14);
    hCtx.stroke();
  }
  const hairMap = register(new THREE.CanvasTexture(hC), true, 1);

  // 8. Soft Radial Spark / Firefly Sprite
  const [spC, spCtx] = createCanvas(128, 128);
  const spGrad = spCtx.createRadialGradient(64, 64, 2, 64, 64, 62);
  spGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  spGrad.addColorStop(0.28, 'rgba(220, 255, 245, 0.85)');
  spGrad.addColorStop(0.65, 'rgba(120, 235, 215, 0.25)');
  spGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  spCtx.fillStyle = spGrad;
  spCtx.fillRect(0, 0, 128, 128);
  const sparkSprite = register(new THREE.CanvasTexture(spC), true, 1);
  sparkSprite.wrapS = THREE.ClampToEdgeWrapping;
  sparkSprite.wrapT = THREE.ClampToEdgeWrapping;

  // 8b. Ultra-Soft Diffused Gaussian Glow Bloom (no banded stops, zero hard outer edge)
  const [sgC, sgCtx] = createCanvas(256, 256);
  const sgImg = sgCtx.createImageData(256, 256);
  const sgData = sgImg.data;
  for (let py = 0; py < 256; py++) {
    const dy = (py + 0.5 - 128) / 128;
    for (let px = 0; px < 256; px++) {
      const dx = (px + 0.5 - 128) / 128;
      const r = Math.hypot(dx, dy);
      const off = (py * 256 + px) * 4;
      if (r >= 1.0) {
        sgData[off] = 0;
        sgData[off + 1] = 0;
        sgData[off + 2] = 0;
        sgData[off + 3] = 0;
      } else {
        const edgeFade = Math.pow(1.0 - r, 2.35);
        const gauss = Math.exp(-r * r * 4.2);
        const intensity = edgeFade * gauss;
        sgData[off] = 255;
        sgData[off + 1] = 255;
        sgData[off + 2] = 255;
        sgData[off + 3] = Math.min(255, Math.round(intensity * 255));
      }
    }
  }
  sgCtx.putImageData(sgImg, 0, 0);
  const softGlowSprite = register(new THREE.CanvasTexture(sgC), true, 1);
  softGlowSprite.wrapS = THREE.ClampToEdgeWrapping;
  softGlowSprite.wrapT = THREE.ClampToEdgeWrapping;

  // 9. Contact Shadow Disc
  const [csC, csCtx] = createCanvas(128, 128);
  const csGrad = csCtx.createRadialGradient(64, 64, 8, 64, 64, 60);
  csGrad.addColorStop(0, 'rgba(8, 14, 10, 0.65)');
  csGrad.addColorStop(0.55, 'rgba(8, 14, 10, 0.25)');
  csGrad.addColorStop(1, 'rgba(8, 14, 10, 0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 128, 128);
  const contactShadow = register(new THREE.CanvasTexture(csC), true, 1);
  contactShadow.wrapS = THREE.ClampToEdgeWrapping;
  contactShadow.wrapT = THREE.ClampToEdgeWrapping;

  // 10. Forged Brushed Steel Armor + Micro-Hammered Bump
  const [stC, stCtx] = createCanvas(256, 256);
  const [stBC, stBCtx] = createCanvas(256, 256);
  const randSteel = seededRandom(9102);
  const stGrad = stCtx.createLinearGradient(0, 0, 256, 256);
  stGrad.addColorStop(0, '#969ea8');
  stGrad.addColorStop(0.5, '#7e8690');
  stGrad.addColorStop(1, '#68707a');
  stCtx.fillStyle = stGrad;
  stCtx.fillRect(0, 0, 256, 256);
  stBCtx.fillStyle = '#808080';
  stBCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 900; i++) {
    const x = randSteel() * 256;
    const y = randSteel() * 256;
    const len = 8 + randSteel() * 26;
    const ang = (randSteel() - 0.5) * 0.35;
    stCtx.strokeStyle = randSteel() > 0.5 ? 'rgba(235,242,250,0.12)' : 'rgba(35,40,48,0.14)';
    stCtx.lineWidth = 1;
    stCtx.beginPath();
    stCtx.moveTo(x, y);
    stCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    stCtx.stroke();

    const bv = randSteel() > 0.5 ? 165 : 95;
    stBCtx.strokeStyle = `rgb(${bv},${bv},${bv})`;
    stBCtx.lineWidth = 1;
    stBCtx.beginPath();
    stBCtx.moveTo(x, y);
    stBCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    stBCtx.stroke();
  }
  const armorSteel = register(new THREE.CanvasTexture(stC), true, 1);
  const armorBump = register(new THREE.CanvasTexture(stBC), false, 1);

  // 11. Interlocked Chainmail Texture
  const [cmC, cmCtx] = createCanvas(256, 256);
  const [cmBC, cmBCtx] = createCanvas(256, 256);
  cmCtx.fillStyle = '#252930';
  cmCtx.fillRect(0, 0, 256, 256);
  cmBCtx.fillStyle = '#202020';
  cmBCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 24; row++) {
    const off = (row % 2) * 6;
    for (let col = -1; col < 22; col++) {
      const cx = col * 12 + off;
      const cy = row * 11;
      cmCtx.strokeStyle = '#6c737d';
      cmCtx.lineWidth = 2.2;
      cmCtx.beginPath();
      cmCtx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      cmCtx.stroke();

      cmBCtx.strokeStyle = '#d4d4d4';
      cmBCtx.lineWidth = 2.4;
      cmBCtx.beginPath();
      cmBCtx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      cmBCtx.stroke();
    }
  }
  const chainmail = register(new THREE.CanvasTexture(cmC), true, 3);
  const chainmailBump = register(new THREE.CanvasTexture(cmBC), false, 3);

  // 12. Shield Oak Wood Planks
  const [wdC, wdCtx] = createCanvas(256, 256);
  const randWood = seededRandom(6634);
  wdCtx.fillStyle = '#6b4a31';
  wdCtx.fillRect(0, 0, 256, 256);
  for (let p = 0; p < 5; p++) {
    const px = p * 51.2;
    wdCtx.fillStyle = p % 2 === 0 ? '#6f4c32' : '#5e3f29';
    wdCtx.fillRect(px, 0, 50, 256);
    wdCtx.fillStyle = '#2d1c11';
    wdCtx.fillRect(px + 50, 0, 1.5, 256);
    for (let g = 0; g < 60; g++) {
      const gx = px + randWood() * 48;
      wdCtx.strokeStyle = randWood() > 0.5 ? 'rgba(40,22,12,0.22)' : 'rgba(135,96,65,0.18)';
      wdCtx.lineWidth = 1.2;
      wdCtx.beginPath();
      wdCtx.moveTo(gx, 0);
      wdCtx.lineTo(gx + (randWood() - 0.5) * 4, 256);
      wdCtx.stroke();
    }
  }
  const shieldWood = register(new THREE.CanvasTexture(wdC), true, 1);

  // 13. Shield Engraved Filigree Steel Plate
  const [flC, flCtx] = createCanvas(256, 256);
  flCtx.fillStyle = '#5e656f';
  flCtx.fillRect(0, 0, 256, 256);
  flCtx.strokeStyle = '#8b94a0';
  flCtx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const sx = i < 2 ? 70 : 186;
    const sy = i % 2 === 0 ? 78 : 172;
    flCtx.beginPath();
    flCtx.arc(sx, sy, 26, 0, Math.PI * 1.5);
    flCtx.stroke();
    flCtx.beginPath();
    flCtx.arc(sx + (i < 2 ? 10 : -10), sy + 12, 14, 0, Math.PI * 1.7);
    flCtx.stroke();
  }
  const shieldFiligree = register(new THREE.CanvasTexture(flC), true, 1);
  shieldFiligree.wrapS = THREE.ClampToEdgeWrapping;
  shieldFiligree.wrapT = THREE.ClampToEdgeWrapping;

  // 14. Taupe Woven Cloth for Cape & Tabard
  const [cpC, cpCtx] = createCanvas(256, 256);
  const randCloth = seededRandom(519);
  cpCtx.fillStyle = '#6f6255';
  cpCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    cpCtx.fillStyle = randCloth() > 0.5 ? 'rgba(255,245,230,0.05)' : 'rgba(30,24,18,0.07)';
    cpCtx.fillRect(randCloth() * 256, randCloth() * 256, 3, 1);
  }
  const capeCloth = register(new THREE.CanvasTexture(cpC), true, 2);

  // 18. Royal Ivory-Gold Seraphic Tabard Cloth
  const [tbC, tbCtx] = createCanvas(256, 256);
  const tbGrad = tbCtx.createLinearGradient(0, 0, 0, 256);
  tbGrad.addColorStop(0, '#f7f5ed');
  tbGrad.addColorStop(0.75, '#ece6d8');
  tbGrad.addColorStop(1, '#dfd7c3');
  tbCtx.fillStyle = tbGrad;
  tbCtx.fillRect(0, 0, 256, 256);

  const randTab = seededRandom(3284);
  for (let i = 0; i < 1600; i++) {
    tbCtx.fillStyle = randTab() > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(180,165,140,0.12)';
    tbCtx.fillRect(randTab() * 256, randTab() * 256, 2, 1);
  }
  tbCtx.strokeStyle = '#d4a64a';
  tbCtx.lineWidth = 10;
  tbCtx.strokeRect(10, 8, 236, 236);
  tbCtx.strokeStyle = '#f5d782';
  tbCtx.lineWidth = 2.5;
  tbCtx.strokeRect(18, 16, 220, 220);

  tbCtx.strokeStyle = '#d4a64a';
  tbCtx.lineWidth = 4;
  tbCtx.beginPath();
  tbCtx.moveTo(128, 72);
  tbCtx.lineTo(128, 212);
  tbCtx.moveTo(92, 178);
  tbCtx.quadraticCurveTo(128, 138, 164, 178);
  tbCtx.moveTo(104, 128);
  tbCtx.quadraticCurveTo(128, 152, 152, 128);
  tbCtx.stroke();
  const seraphicTabard = register(new THREE.CanvasTexture(tbC), true, 1);
  seraphicTabard.wrapS = THREE.ClampToEdgeWrapping;
  seraphicTabard.wrapT = THREE.ClampToEdgeWrapping;

  // 19. Soft White-Silver Feather Vane Texture
  const [fvC, fvCtx] = createCanvas(128, 256);
  fvCtx.clearRect(0, 0, 128, 256);
  const fGrad = fvCtx.createLinearGradient(0, 0, 0, 256);
  fGrad.addColorStop(0, '#eef4fb');
  fGrad.addColorStop(0.45, '#f9fbff');
  fGrad.addColorStop(1, '#dce5f2');
  fvCtx.fillStyle = fGrad;
  fvCtx.beginPath();
  fvCtx.moveTo(64, 8);
  fvCtx.bezierCurveTo(104, 34, 114, 150, 82, 248);
  fvCtx.lineTo(64, 236);
  fvCtx.lineTo(46, 248);
  fvCtx.bezierCurveTo(14, 150, 24, 34, 64, 8);
  fvCtx.closePath();
  fvCtx.fill();

  fvCtx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  fvCtx.lineWidth = 3;
  fvCtx.beginPath();
  fvCtx.moveTo(64, 12);
  fvCtx.lineTo(64, 242);
  fvCtx.stroke();

  fvCtx.strokeStyle = 'rgba(165, 184, 210, 0.36)';
  fvCtx.lineWidth = 1.3;
  for (let y = 26; y < 235; y += 6) {
    const w = Math.sin((y / 256) * Math.PI) * 44;
    fvCtx.beginPath();
    fvCtx.moveTo(64, y);
    fvCtx.lineTo(64 - w, y + 12);
    fvCtx.moveTo(64, y);
    fvCtx.lineTo(64 + w, y + 12);
    fvCtx.stroke();
  }
  const featherVane = register(new THREE.CanvasTexture(fvC), true, 1);
  featherVane.wrapS = THREE.ClampToEdgeWrapping;
  featherVane.wrapT = THREE.ClampToEdgeWrapping;

  // 20. Sacred Radiant Gold & Arcane Blue Magic Rune Ring
  const [mrC, mrCtx] = createCanvas(512, 512);
  mrCtx.clearRect(0, 0, 512, 512);
  mrCtx.save();
  mrCtx.translate(256, 256);

  const glowBg = mrCtx.createRadialGradient(0, 0, 70, 0, 0, 246);
  glowBg.addColorStop(0, 'rgba(125, 211, 252, 0.08)');
  glowBg.addColorStop(0.62, 'rgba(56, 189, 248, 0.24)');
  glowBg.addColorStop(0.84, 'rgba(253, 224, 71, 0.32)');
  glowBg.addColorStop(1, 'rgba(56, 189, 248, 0)');
  mrCtx.fillStyle = glowBg;
  mrCtx.beginPath();
  mrCtx.arc(0, 0, 246, 0, Math.PI * 2);
  mrCtx.fill();

  mrCtx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  mrCtx.lineWidth = 3.5;
  mrCtx.beginPath();
  mrCtx.arc(0, 0, 224, 0, Math.PI * 2);
  mrCtx.stroke();

  mrCtx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
  mrCtx.lineWidth = 2.5;
  mrCtx.beginPath();
  mrCtx.arc(0, 0, 206, 0, Math.PI * 2);
  mrCtx.stroke();

  mrCtx.strokeStyle = 'rgba(253, 224, 71, 0.85)';
  mrCtx.lineWidth = 2;
  mrCtx.beginPath();
  mrCtx.arc(0, 0, 152, 0, Math.PI * 2);
  mrCtx.stroke();

  mrCtx.strokeStyle = 'rgba(186, 230, 253, 0.78)';
  mrCtx.lineWidth = 2;
  for (let sq = 0; sq < 2; sq++) {
    mrCtx.save();
    mrCtx.rotate((sq * Math.PI) / 4);
    mrCtx.strokeRect(-144, -144, 288, 288);
    mrCtx.restore();
  }
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    mrCtx.strokeStyle = i % 3 === 0 ? 'rgba(255,255,255,0.92)' : 'rgba(125,211,252,0.65)';
    mrCtx.lineWidth = i % 3 === 0 ? 3 : 1.5;
    mrCtx.beginPath();
    mrCtx.moveTo(Math.cos(a) * 206, Math.sin(a) * 206);
    mrCtx.lineTo(Math.cos(a) * 224, Math.sin(a) * 224);
    mrCtx.stroke();
  }
  mrCtx.restore();
  const magicRuneRing = register(new THREE.CanvasTexture(mrC), true, 1);
  magicRuneRing.wrapS = THREE.ClampToEdgeWrapping;
  magicRuneRing.wrapT = THREE.ClampToEdgeWrapping;

  return {
    shortsFabric,
    skinDetail,
    faceMap,
    hairMap,
    sparkSprite,
    softGlowSprite,
    contactShadow,
    armorSteel,
    armorBump,
    chainmail,
    chainmailBump,
    shieldWood,
    shieldFiligree,
    capeCloth,
    seraphicTabard,
    featherVane,
    magicRuneRing,
  };
}
