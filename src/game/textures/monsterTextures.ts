import * as THREE from 'three';
import { createCanvas, seededRandom, type RegisterTextureFn } from './types';

export interface MonsterTextureGroup {
  demonSkin: THREE.CanvasTexture;
  demonFace: THREE.CanvasTexture;
  demonWing: THREE.CanvasTexture;
  gryphonFur: THREE.CanvasTexture;
  gryphonFace: THREE.CanvasTexture;
  gryphonWing: THREE.CanvasTexture;
  bossSkin: THREE.CanvasTexture;
  bossSkullFace: THREE.CanvasTexture;
  bossArmor: THREE.CanvasTexture;
  bossWing: THREE.CanvasTexture;
  leopardPelt: THREE.CanvasTexture;
  bearFur: THREE.CanvasTexture;
  treantBark: THREE.CanvasTexture;
  chitinShell: THREE.CanvasTexture;
  shamanVestment: THREE.CanvasTexture;
}

export function buildMonsterTextures(register: RegisterTextureFn): MonsterTextureGroup {
  // 15. Demon Crimson-Maroon Muscular Skin Texture
  const [dmC, dmCtx] = createCanvas(256, 256);
  const randDem = seededRandom(3274);
  const dmGrad = dmCtx.createLinearGradient(0, 0, 0, 256);
  dmGrad.addColorStop(0, '#853c40');
  dmGrad.addColorStop(0.5, '#6b2e33');
  dmGrad.addColorStop(1, '#522227');
  dmCtx.fillStyle = dmGrad;
  dmCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) {
    dmCtx.fillStyle = randDem() > 0.5 ? 'rgba(165, 88, 86, 0.14)' : 'rgba(42, 14, 18, 0.18)';
    dmCtx.beginPath();
    dmCtx.arc(randDem() * 256, randDem() * 256, 1 + randDem() * 3, 0, Math.PI * 2);
    dmCtx.fill();
  }
  const demonSkin = register(new THREE.CanvasTexture(dmC), true, 1);

  // 16. Demon Face Map
  const [dfC, dfCtx] = createCanvas(512, 512);
  dfCtx.fillStyle = '#78363a';
  dfCtx.fillRect(0, 0, 512, 512);

  const dfShade = dfCtx.createRadialGradient(256, 250, 20, 256, 250, 220);
  dfShade.addColorStop(0, 'rgba(150, 74, 72, 0.4)');
  dfShade.addColorStop(1, 'rgba(40, 14, 18, 0.55)');
  dfCtx.fillStyle = dfShade;
  dfCtx.fillRect(0, 0, 512, 512);

  dfCtx.strokeStyle = '#2c0f12';
  dfCtx.lineWidth = 10;
  dfCtx.lineCap = 'round';
  dfCtx.beginPath();
  dfCtx.moveTo(175, 205);
  dfCtx.lineTo(242, 232);
  dfCtx.moveTo(337, 205);
  dfCtx.lineTo(270, 232);
  dfCtx.stroke();

  for (const ex of [214, 298]) {
    dfCtx.fillStyle = '#180608';
    dfCtx.beginPath();
    dfCtx.ellipse(ex, 238, 22, 12, ex < 256 ? 0.22 : -0.22, 0, Math.PI * 2);
    dfCtx.fill();

    const eyeGlow = dfCtx.createRadialGradient(ex, 238, 2, ex, 238, 16);
    eyeGlow.addColorStop(0, '#fff7cc');
    eyeGlow.addColorStop(0.45, '#ff9d1c');
    eyeGlow.addColorStop(1, 'rgba(255, 70, 0, 0)');
    dfCtx.fillStyle = eyeGlow;
    dfCtx.beginPath();
    dfCtx.arc(ex, 238, 16, 0, Math.PI * 2);
    dfCtx.fill();
  }

  dfCtx.fillStyle = '#240b0e';
  dfCtx.beginPath();
  dfCtx.moveTo(256, 256);
  dfCtx.lineTo(242, 286);
  dfCtx.lineTo(270, 286);
  dfCtx.closePath();
  dfCtx.fill();

  dfCtx.fillStyle = '#190609';
  dfCtx.beginPath();
  dfCtx.roundRect(204, 306, 104, 46, 14);
  dfCtx.fill();

  dfCtx.fillStyle = '#efe4cf';
  for (let t = 0; t < 7; t++) {
    const tx = 212 + t * 14.5;
    const isCanine = t === 0 || t === 6;
    const th = isCanine ? 19 : 11;
    dfCtx.beginPath();
    dfCtx.moveTo(tx - 5, 306);
    dfCtx.lineTo(tx + 5, 306);
    dfCtx.lineTo(tx, 306 + th);
    dfCtx.closePath();
    dfCtx.fill();
    dfCtx.beginPath();
    dfCtx.moveTo(tx - 4.5, 352);
    dfCtx.lineTo(tx + 4.5, 352);
    dfCtx.lineTo(tx, 352 - th * 0.85);
    dfCtx.closePath();
    dfCtx.fill();
  }
  const demonFace = register(new THREE.CanvasTexture(dfC), true, 1);
  demonFace.wrapS = THREE.ClampToEdgeWrapping;
  demonFace.wrapT = THREE.ClampToEdgeWrapping;

  // 17. Demon Leathery Veined Wing Membrane
  const [dwC, dwCtx] = createCanvas(256, 256);
  const dwGrad = dwCtx.createLinearGradient(0, 0, 256, 256);
  dwGrad.addColorStop(0, '#6b3235');
  dwGrad.addColorStop(0.55, '#995852');
  dwGrad.addColorStop(1, '#753c38');
  dwCtx.fillStyle = dwGrad;
  dwCtx.fillRect(0, 0, 256, 256);
  const randWing = seededRandom(712);
  for (let i = 0; i < 40; i++) {
    dwCtx.strokeStyle = 'rgba(65, 22, 24, 0.35)';
    dwCtx.lineWidth = 1.5;
    dwCtx.beginPath();
    const sx = randWing() * 256;
    const sy = randWing() * 256;
    dwCtx.moveTo(sx, sy);
    dwCtx.quadraticCurveTo(sx + 25, sy + 20, sx + (randWing() - 0.5) * 60, sy + 45);
    dwCtx.stroke();
  }
  const demonWing = register(new THREE.CanvasTexture(dwC), true, 1);

  // 21. Monster Lv.3 Gryphon Golden-Tan Fur & Feathered Pelt Texture
  const [gfC, gfCtx] = createCanvas(256, 256);
  const randGry = seededRandom(3289);
  const gfGrad = gfCtx.createLinearGradient(0, 0, 0, 256);
  gfGrad.addColorStop(0, '#c69862');
  gfGrad.addColorStop(0.55, '#ad7e49');
  gfGrad.addColorStop(1, '#8c6134');
  gfCtx.fillStyle = gfGrad;
  gfCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1900; i++) {
    const x = randGry() * 256;
    const y = randGry() * 256;
    gfCtx.strokeStyle = randGry() > 0.48 ? 'rgba(232, 198, 148, 0.24)' : 'rgba(92, 60, 28, 0.24)';
    gfCtx.lineWidth = 1.4;
    gfCtx.beginPath();
    gfCtx.moveTo(x, y);
    gfCtx.lineTo(x + (randGry() - 0.5) * 5, y + 8 + randGry() * 10);
    gfCtx.stroke();
  }
  const gryphonFur = register(new THREE.CanvasTexture(gfC), true, 1);

  // 22. Monster Lv.3 Gryphon Eagle Face Map
  const [gfaC, gfaCtx] = createCanvas(512, 512);
  gfaCtx.fillStyle = '#ad7e46';
  gfaCtx.fillRect(0, 0, 512, 512);
  const gfaShade = gfaCtx.createRadialGradient(256, 250, 25, 256, 250, 230);
  gfaShade.addColorStop(0, 'rgba(236, 206, 158, 0.52)');
  gfaShade.addColorStop(0.6, 'rgba(176, 128, 72, 0.24)');
  gfaShade.addColorStop(1, 'rgba(96, 64, 32, 0.55)');
  gfaCtx.fillStyle = gfaShade;
  gfaCtx.fillRect(0, 0, 512, 512);

  gfaCtx.fillStyle = '#e7d7b8';
  gfaCtx.beginPath();
  gfaCtx.ellipse(256, 306, 86, 56, 0, 0, Math.PI * 2);
  gfaCtx.fill();

  for (let i = 0; i < 180; i++) {
    const fx = 130 + randGry() * 252;
    const fy = 110 + randGry() * 115;
    gfaCtx.strokeStyle = randGry() > 0.5 ? 'rgba(242, 220, 178, 0.35)' : 'rgba(90, 58, 28, 0.38)';
    gfaCtx.lineWidth = 2.2;
    gfaCtx.beginPath();
    gfaCtx.moveTo(fx, fy);
    gfaCtx.lineTo(fx + (fx - 256) * 0.08, fy + 16);
    gfaCtx.stroke();
  }

  gfaCtx.strokeStyle = '#3b2816';
  gfaCtx.lineWidth = 9;
  gfaCtx.lineCap = 'round';
  gfaCtx.beginPath();
  gfaCtx.moveTo(174, 214);
  gfaCtx.lineTo(238, 236);
  gfaCtx.moveTo(338, 214);
  gfaCtx.lineTo(274, 236);
  gfaCtx.stroke();

  for (const ex of [214, 298]) {
    gfaCtx.fillStyle = '#1b140e';
    gfaCtx.beginPath();
    gfaCtx.ellipse(ex, 240, 21, 11, ex < 256 ? 0.18 : -0.18, 0, Math.PI * 2);
    gfaCtx.fill();

    const eyeGlow = gfaCtx.createRadialGradient(ex, 240, 2, ex, 240, 15);
    eyeGlow.addColorStop(0, '#f0f9ff');
    eyeGlow.addColorStop(0.45, '#38bdf8');
    eyeGlow.addColorStop(1, 'rgba(14, 165, 233, 0)');
    gfaCtx.fillStyle = eyeGlow;
    gfaCtx.beginPath();
    gfaCtx.arc(ex, 240, 15, 0, Math.PI * 2);
    gfaCtx.fill();
  }
  const gryphonFace = register(new THREE.CanvasTexture(gfaC), true, 1);
  gryphonFace.wrapS = THREE.ClampToEdgeWrapping;
  gryphonFace.wrapT = THREE.ClampToEdgeWrapping;

  // 23. Monster Lv.3 Layered Golden-Brown Wing Feathers
  const [gwC, gwCtx] = createCanvas(256, 256);
  const gwGrad = gwCtx.createLinearGradient(0, 0, 256, 256);
  gwGrad.addColorStop(0, '#c89e64');
  gwGrad.addColorStop(0.55, '#9d723f');
  gwGrad.addColorStop(1, '#583e22');
  gwCtx.fillStyle = gwGrad;
  gwCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 10; col++) {
      const fx = col * 26 + (row % 2) * 12;
      const fy = row * 25;
      gwCtx.fillStyle = row > 6 ? 'rgba(62, 42, 22, 0.45)' : 'rgba(218, 180, 122, 0.32)';
      gwCtx.beginPath();
      gwCtx.ellipse(fx, fy, 11, 22, 0.18, 0, Math.PI * 2);
      gwCtx.fill();
      gwCtx.strokeStyle = 'rgba(48, 32, 16, 0.42)';
      gwCtx.lineWidth = 1.2;
      gwCtx.stroke();
    }
  }
  const gryphonWing = register(new THREE.CanvasTexture(gwC), true, 1);

  // 24. Boss Lv.10 Dark Slate-Violet Abyssal Skin
  const [bsC, bsCtx] = createCanvas(256, 256);
  const randBoss = seededRandom(3290);
  const bsGrad = bsCtx.createLinearGradient(0, 0, 0, 256);
  bsGrad.addColorStop(0, '#464152');
  bsGrad.addColorStop(0.5, '#35303f');
  bsGrad.addColorStop(1, '#231f2b');
  bsCtx.fillStyle = bsGrad;
  bsCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1600; i++) {
    bsCtx.fillStyle = randBoss() > 0.5 ? 'rgba(130, 120, 152, 0.14)' : 'rgba(16, 14, 22, 0.24)';
    bsCtx.beginPath();
    bsCtx.arc(randBoss() * 256, randBoss() * 256, 1 + randBoss() * 2.8, 0, Math.PI * 2);
    bsCtx.fill();
  }
  const bossSkin = register(new THREE.CanvasTexture(bsC), true, 1);

  // 25. Boss Lv.10 Ivory Skull Face Map
  const [bfC, bfCtx] = createCanvas(512, 512);
  bfCtx.fillStyle = '#cfc2ad';
  bfCtx.fillRect(0, 0, 512, 512);
  const bfShade = bfCtx.createRadialGradient(256, 240, 24, 256, 240, 235);
  bfShade.addColorStop(0, 'rgba(244, 236, 220, 0.42)');
  bfShade.addColorStop(0.65, 'rgba(176, 162, 140, 0.28)');
  bfShade.addColorStop(1, 'rgba(68, 56, 52, 0.72)');
  bfCtx.fillStyle = bfShade;
  bfCtx.fillRect(0, 0, 512, 512);

  bfCtx.strokeStyle = 'rgba(72, 58, 50, 0.52)';
  bfCtx.lineWidth = 3;
  bfCtx.beginPath();
  bfCtx.moveTo(256, 120);
  bfCtx.lineTo(248, 168);
  bfCtx.moveTo(192, 185);
  bfCtx.lineTo(222, 212);
  bfCtx.moveTo(320, 185);
  bfCtx.lineTo(290, 212);
  bfCtx.stroke();

  bfCtx.fillStyle = '#5f1210';
  bfCtx.beginPath();
  bfCtx.moveTo(256, 152);
  bfCtx.lineTo(272, 178);
  bfCtx.lineTo(256, 204);
  bfCtx.lineTo(240, 178);
  bfCtx.closePath();
  bfCtx.fill();
  const gemGlow = bfCtx.createRadialGradient(256, 178, 2, 256, 178, 22);
  gemGlow.addColorStop(0, '#fff2c2');
  gemGlow.addColorStop(0.45, '#ff3b24');
  gemGlow.addColorStop(1, 'rgba(220, 38, 38, 0)');
  bfCtx.fillStyle = gemGlow;
  bfCtx.beginPath();
  bfCtx.arc(256, 178, 22, 0, Math.PI * 2);
  bfCtx.fill();

  for (const ex of [212, 300]) {
    bfCtx.fillStyle = '#120a0c';
    bfCtx.beginPath();
    bfCtx.ellipse(ex, 238, 26, 17, ex < 256 ? 0.2 : -0.2, 0, Math.PI * 2);
    bfCtx.fill();

    const eyeGlow = bfCtx.createRadialGradient(ex, 238, 2, ex, 238, 17);
    eyeGlow.addColorStop(0, '#fff7cc');
    eyeGlow.addColorStop(0.42, '#ff2e1a');
    eyeGlow.addColorStop(1, 'rgba(220, 20, 10, 0)');
    bfCtx.fillStyle = eyeGlow;
    bfCtx.beginPath();
    bfCtx.arc(ex, 238, 17, 0, Math.PI * 2);
    bfCtx.fill();
  }

  bfCtx.fillStyle = '#181014';
  bfCtx.beginPath();
  bfCtx.moveTo(256, 256);
  bfCtx.lineTo(240, 292);
  bfCtx.lineTo(256, 286);
  bfCtx.lineTo(272, 292);
  bfCtx.closePath();
  bfCtx.fill();

  bfCtx.fillStyle = '#140b0e';
  bfCtx.beginPath();
  bfCtx.roundRect(198, 310, 116, 48, 10);
  bfCtx.fill();
  bfCtx.fillStyle = '#e8dec9';
  for (let t = 0; t < 8; t++) {
    const tx = 208 + t * 13.8;
    const th = t === 0 || t === 7 ? 20 : 14;
    bfCtx.beginPath();
    bfCtx.moveTo(tx - 4.5, 310);
    bfCtx.lineTo(tx + 4.5, 310);
    bfCtx.lineTo(tx, 310 + th);
    bfCtx.closePath();
    bfCtx.fill();

    bfCtx.beginPath();
    bfCtx.moveTo(tx - 4, 358);
    bfCtx.lineTo(tx + 4, 358);
    bfCtx.lineTo(tx, 358 - th * 0.85);
    bfCtx.closePath();
    bfCtx.fill();
  }
  const bossSkullFace = register(new THREE.CanvasTexture(bfC), true, 1);
  bossSkullFace.wrapS = THREE.ClampToEdgeWrapping;
  bossSkullFace.wrapT = THREE.ClampToEdgeWrapping;

  // 26. Boss Lv.10 Obsidian Dark Forged Plate Texture
  const [baC, baCtx] = createCanvas(256, 256);
  const baGrad = baCtx.createLinearGradient(0, 0, 256, 256);
  baGrad.addColorStop(0, '#3a3b47');
  baGrad.addColorStop(0.5, '#252630');
  baGrad.addColorStop(1, '#16171f');
  baCtx.fillStyle = baGrad;
  baCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 850; i++) {
    baCtx.strokeStyle = randBoss() > 0.5 ? 'rgba(170, 180, 200, 0.14)' : 'rgba(8, 8, 12, 0.24)';
    baCtx.lineWidth = 1;
    const sx = randBoss() * 256;
    const sy = randBoss() * 256;
    baCtx.beginPath();
    baCtx.moveTo(sx, sy);
    baCtx.lineTo(sx + 10 + randBoss() * 14, sy + (randBoss() - 0.5) * 6);
    baCtx.stroke();
  }
  const bossArmor = register(new THREE.CanvasTexture(baC), true, 1);

  // 27. Boss Lv.10 Tattered Abyssal Bat Wing Texture
  const [bwC, bwCtx] = createCanvas(256, 256);
  const bwGrad = bwCtx.createLinearGradient(0, 0, 256, 256);
  bwGrad.addColorStop(0, '#3e1a1c');
  bwGrad.addColorStop(0.55, '#7a3533');
  bwGrad.addColorStop(1, '#4c2020');
  bwCtx.fillStyle = bwGrad;
  bwCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 55; i++) {
    bwCtx.strokeStyle = 'rgba(28, 10, 12, 0.45)';
    bwCtx.lineWidth = 1.6;
    const sx = randBoss() * 256;
    const sy = randBoss() * 256;
    bwCtx.beginPath();
    bwCtx.moveTo(sx, sy);
    bwCtx.quadraticCurveTo(sx + 20, sy + 24, sx + (randBoss() - 0.5) * 65, sy + 52);
    bwCtx.stroke();
  }
  const bossWing = register(new THREE.CanvasTexture(bwC), true, 1);

  // 28. Leopard Golden-Amber Rosette Pelt
  const [lpC, lpCtx] = createCanvas(256, 256);
  const randLeo = seededRandom(5103);
  const lpGrad = lpCtx.createLinearGradient(0, 0, 0, 256);
  lpGrad.addColorStop(0, '#e2a84b');
  lpGrad.addColorStop(0.55, '#c98830');
  lpGrad.addColorStop(1, '#f3dfb6');
  lpCtx.fillStyle = lpGrad;
  lpCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    const x = randLeo() * 256;
    const y = randLeo() * 256;
    lpCtx.strokeStyle = randLeo() > 0.5 ? 'rgba(255, 232, 185, 0.2)' : 'rgba(110, 62, 18, 0.2)';
    lpCtx.lineWidth = 1.2;
    lpCtx.beginPath();
    lpCtx.moveTo(x, y);
    lpCtx.lineTo(x + (randLeo() - 0.5) * 3, y + 6 + randLeo() * 6);
    lpCtx.stroke();
  }
  for (let r = 0; r < 68; r++) {
    const cx = randLeo() * 256;
    const cy = randLeo() * 220;
    const rad = 6 + randLeo() * 7;
    lpCtx.fillStyle = 'rgba(138, 78, 24, 0.55)';
    lpCtx.beginPath();
    lpCtx.arc(cx, cy, rad * 0.65, 0, Math.PI * 2);
    lpCtx.fill();
    lpCtx.strokeStyle = 'rgba(34, 18, 8, 0.88)';
    lpCtx.lineWidth = 2.6;
    lpCtx.setLineDash([5, 3]);
    lpCtx.beginPath();
    lpCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    lpCtx.stroke();
    lpCtx.setLineDash([]);
  }
  const leopardPelt = register(new THREE.CanvasTexture(lpC), true, 1);

  // 29. Bear Shaggy Dark Umber Fur
  const [brC, brCtx] = createCanvas(256, 256);
  const randBear = seededRandom(5105);
  const brGrad = brCtx.createLinearGradient(0, 0, 0, 256);
  brGrad.addColorStop(0, '#5a3822');
  brGrad.addColorStop(0.5, '#462a19');
  brGrad.addColorStop(1, '#2f1b10');
  brCtx.fillStyle = brGrad;
  brCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = randBear() * 256;
    const y = randBear() * 256;
    brCtx.strokeStyle = randBear() > 0.45 ? 'rgba(128, 84, 52, 0.28)' : 'rgba(24, 12, 6, 0.34)';
    brCtx.lineWidth = 1.8;
    brCtx.beginPath();
    brCtx.moveTo(x, y);
    brCtx.lineTo(x + (randBear() - 0.5) * 4, y + 7 + randBear() * 10);
    brCtx.stroke();
  }
  const bearFur = register(new THREE.CanvasTexture(brC), true, 1);

  // 30. Treant Ancient Gnarled Bark with Glowing Emerald Sap Veins
  const [tbC, tbCtx] = createCanvas(256, 256);
  const randTreant = seededRandom(5115);
  tbCtx.fillStyle = '#3b2b20';
  tbCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 95; i++) {
    const x = randTreant() * 256;
    tbCtx.strokeStyle = randTreant() > 0.35 ? 'rgba(24, 16, 12, 0.72)' : 'rgba(92, 68, 48, 0.48)';
    tbCtx.lineWidth = 2 + randTreant() * 4;
    tbCtx.beginPath();
    tbCtx.moveTo(x, 0);
    tbCtx.bezierCurveTo(x + (randTreant() - 0.5) * 26, 85, x + (randTreant() - 0.5) * 26, 170, x + (randTreant() - 0.5) * 16, 256);
    tbCtx.stroke();
  }
  for (let v = 0; v < 12; v++) {
    const vx = 18 + randTreant() * 220;
    tbCtx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
    tbCtx.lineWidth = 2.2;
    tbCtx.beginPath();
    tbCtx.moveTo(vx, 20 + randTreant() * 40);
    tbCtx.lineTo(vx + (randTreant() - 0.5) * 18, 130 + randTreant() * 90);
    tbCtx.stroke();
  }
  const treantBark = register(new THREE.CanvasTexture(tbC), true, 1);

  // 31. Glossy Corrugated Chitin Carapace (Spider & Worm)
  const [chC, chCtx] = createCanvas(256, 256);
  const randChitin = seededRandom(5123);
  const chGrad = chCtx.createLinearGradient(0, 0, 0, 256);
  chGrad.addColorStop(0, '#322245');
  chGrad.addColorStop(0.5, '#1d1429');
  chGrad.addColorStop(1, '#120c1a');
  chCtx.fillStyle = chGrad;
  chCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 12; row++) {
    const y = row * 22;
    chCtx.fillStyle = row % 2 === 0 ? 'rgba(168, 85, 247, 0.16)' : 'rgba(10, 6, 16, 0.45)';
    chCtx.fillRect(0, y, 256, 8);
    chCtx.strokeStyle = 'rgba(216, 180, 254, 0.18)';
    chCtx.lineWidth = 1.5;
    chCtx.beginPath();
    chCtx.moveTo(0, y);
    chCtx.lineTo(256, y);
    chCtx.stroke();
  }
  for (let i = 0; i < 400; i++) {
    chCtx.fillStyle = 'rgba(192, 132, 252, 0.12)';
    chCtx.fillRect(randChitin() * 256, randChitin() * 256, 2, 2);
  }
  const chitinShell = register(new THREE.CanvasTexture(chC), true, 1);

  // 32. Demonic Shaman Ritual Vestment
  const [svC, svCtx] = createCanvas(256, 256);
  const svGrad = svCtx.createLinearGradient(0, 0, 0, 256);
  svGrad.addColorStop(0, '#4a1d5c');
  svGrad.addColorStop(0.55, '#2e103b');
  svGrad.addColorStop(1, '#1b0924');
  svCtx.fillStyle = svGrad;
  svCtx.fillRect(0, 0, 256, 256);
  svCtx.strokeStyle = 'rgba(232, 121, 249, 0.42)';
  svCtx.lineWidth = 3;
  svCtx.strokeRect(10, 180, 236, 56);
  for (let g = 0; g < 6; g++) {
    const gx = 30 + g * 38;
    svCtx.beginPath();
    svCtx.moveTo(gx, 192);
    svCtx.lineTo(gx + 10, 208);
    svCtx.lineTo(gx, 224);
    svCtx.lineTo(gx - 10, 208);
    svCtx.closePath();
    svCtx.stroke();
  }
  const shamanVestment = register(new THREE.CanvasTexture(svC), true, 1);

  return {
    demonSkin,
    demonFace,
    demonWing,
    gryphonFur,
    gryphonFace,
    gryphonWing,
    bossSkin,
    bossSkullFace,
    bossArmor,
    bossWing,
    leopardPelt,
    bearFur,
    treantBark,
    chitinShell,
    shamanVestment,
  };
}
