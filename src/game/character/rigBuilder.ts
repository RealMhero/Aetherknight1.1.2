import * as THREE from 'three';
import type { ProceduralTexturePack } from '../textures';
import {
  buildBodyElectricRibbon,
  buildCircleLightningRibbon,
  buildCrescentRibbonGeo,
  buildLightningRibbon,
  createAuraVeilShaderMaterial,
  createBladeAuraShaderMaterial,
  createButterflyAuraShaderMaterial,
  createGripLightningRingMaterial,
  createHeaterShieldShape,
  createSlashShaderMaterial,
  createThrustConeShaderMaterial,
  createTransformBeamShaderMaterial,
  createWhiteWeaponGlowShaderMaterial,
} from './geometry';
import type {
  BodyElectricSlot,
  CharacterBuildResult,
  CircleLightningSlot,
  LightningRibbonSlot,
} from './types';

export function buildCharacterRig(
  group: THREE.Group,
  textures: ProceduralTexturePack,
): CharacterBuildResult {
  const disposables: Array<{ dispose: () => void }> = [];
  const baseSwordMeshes: THREE.Object3D[] = [];
  const leftBaseSwordMeshes: THREE.Object3D[] = [];
  const seraphicSwordMeshes: THREE.Object3D[] = [];
  const seraphicProceduralSwordMeshes: THREE.Object3D[] = [];
  const baseBowMeshes: THREE.Object3D[] = [];
  const seraphicBowMeshes: THREE.Object3D[] = [];
  const seraphicProceduralBowMeshes: THREE.Object3D[] = [];
  const baseOrbMeshes: THREE.Object3D[] = [];
  const seraphicOrbMeshes: THREE.Object3D[] = [];
  const leftSeraphicOrbMeshes: THREE.Object3D[] = [];
  const seraphicProceduralOrbMeshes: THREE.Object3D[] = [];
  const leftSeraphicProceduralOrbMeshes: THREE.Object3D[] = [];
  const lightningRibbons: LightningRibbonSlot[] = [];
  const circleLightningRibbons: CircleLightningSlot[] = [];
  const handLightningRightSlots: CircleLightningSlot[] = [];
  const handLightningLeftSlots: CircleLightningSlot[] = [];
  const orbHandLightningRightSlots: CircleLightningSlot[] = [];
  const orbHandLightningLeftSlots: CircleLightningSlot[] = [];
  const baseSwordLightningSlots: LightningRibbonSlot[] = [];
  const leftBaseSwordLightningSlots: LightningRibbonSlot[] = [];
  const baseBowLightningSlots: CircleLightningSlot[] = [];
  const baseOrbLightningSlots: CircleLightningSlot[] = [];
  const leftBaseOrbLightningSlots: CircleLightningSlot[] = [];
  const seraphOrbLightningSlots: CircleLightningSlot[] = [];
  const leftSeraphOrbLightningSlots: CircleLightningSlot[] = [];

  const featherWindUniforms = {
    uTime: { value: 0 },
    uWingFlow: { value: 1 },
  };

  // Shared weapon & seraphic weapon PBR materials
  const darkSteelMat = new THREE.MeshStandardMaterial({
    map: textures.armorSteel,
    color: 0x6f7782,
    roughness: 0.36,
    metalness: 0.78,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0xb88b4a,
    roughness: 0.32,
    metalness: 0.84,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x633e26,
    roughness: 0.76,
    metalness: 0.06,
  });
  const shieldWoodMat = new THREE.MeshStandardMaterial({
    map: textures.shieldWood,
    color: 0x9e714c,
    roughness: 0.78,
    metalness: 0.05,
  });
  const shieldFaceMat = new THREE.MeshStandardMaterial({
    map: textures.shieldFiligree,
    color: 0x9099a4,
    roughness: 0.34,
    metalness: 0.76,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xdbe3eb,
    roughness: 0.16,
    metalness: 0.94,
  });

  const swordBladeMat = bladeMat.clone();
  const swordGuardMat = bronzeMat.clone();
  const shieldBodyMat = shieldFaceMat.clone();
  const bowStaveMat = shieldWoodMat.clone();
  const bowTrimMat = bronzeMat.clone();

  const seraphSilverMat = new THREE.MeshPhysicalMaterial({
    map: textures.armorSteel,
    bumpMap: textures.armorBump,
    bumpScale: 0.05,
    color: 0xe6edf6,
    roughness: 0.2,
    metalness: 0.88,
    clearcoat: 0.45,
    clearcoatRoughness: 0.14,
  });
  const seraphGoldMat = new THREE.MeshPhysicalMaterial({
    color: 0xe9bf5e,
    roughness: 0.22,
    metalness: 0.9,
    clearcoat: 0.36,
  });
  const seraphGemMat = new THREE.MeshStandardMaterial({
    color: 0x93e5ff,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.9,
    roughness: 0.14,
    metalness: 0.2,
  });
  const seraphStrapMat = new THREE.MeshStandardMaterial({
    color: 0x5a3822,
    roughness: 0.74,
    metalness: 0.06,
  });

  const slashTrailMat = createSlashShaderMaterial();
  const bashTrailMat = createThrustConeShaderMaterial();

  disposables.push(
    darkSteelMat,
    bronzeMat,
    leatherMat,
    shieldWoodMat,
    shieldFaceMat,
    bladeMat,
    swordBladeMat,
    swordGuardMat,
    shieldBodyMat,
    bowStaveMat,
    bowTrimMat,
    seraphSilverMat,
    seraphGoldMat,
    seraphGemMat,
    seraphStrapMat,
    slashTrailMat,
    bashTrailMat,
  );

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };

  // Contact shadow grounding disc at feet
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(1.3, 1.3));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    depthWrite: false,
    opacity: 0.56,
  });
  disposables.push(shadowMat);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.03;
  group.add(contactShadow);

  // =========================================================================
  // SKELETAL TRANSFORM HIERARCHY (Drives GLB SkinnedMeshes + Weapon Sockets)
  // =========================================================================
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.94, 0);
  group.add(pelvis);

  const leftTasset = new THREE.Group();
  leftTasset.position.set(-0.188, 0.095, 0.01);
  pelvis.add(leftTasset);

  const rightTasset = new THREE.Group();
  rightTasset.position.set(0.188, 0.095, 0.01);
  pelvis.add(rightTasset);

  const waist = new THREE.Group();
  waist.position.set(0, 0.14, 0);
  pelvis.add(waist);

  const chest = new THREE.Group();
  chest.position.set(0, 0.2, 0);
  waist.add(chest);

  const capeUpper = new THREE.Group();
  capeUpper.position.set(0, 0.272, -0.184);
  chest.add(capeUpper);
  const capeMid = new THREE.Group();
  capeMid.position.set(0, -0.34, -0.01);
  capeUpper.add(capeMid);
  const capeLower = new THREE.Group();
  capeLower.position.set(0, -0.36, 0);
  capeMid.add(capeLower);

  const neck = new THREE.Group();
  neck.position.set(0, 0.305, 0.005);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.092, 0.01);
  neck.add(head);

  const buildArmSocket = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.240, 0.180, -0.010);
    chest.add(shoulder);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.265, 0);
    shoulder.add(elbow);

    const wrist = new THREE.Group();
    wrist.position.set(0, -0.350, 0.025);
    elbow.add(wrist);

    const fingers = new THREE.Group();
    fingers.position.set(0, -0.082, 0.004);
    wrist.add(fingers);

    const thumb = new THREE.Group();
    thumb.position.set(side * -0.012, -0.048, 0.032);
    wrist.add(thumb);

    return { shoulder, elbow, wrist, fingers, thumb };
  };

  const leftArm = buildArmSocket(-1);
  const rightArm = buildArmSocket(1);

  const buildLegSocket = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.104, -0.02, 0);
    pelvis.add(hip);

    const knee = new THREE.Group();
    knee.position.set(0, -0.46, 0);
    hip.add(knee);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.40, 0);
    knee.add(ankle);

    return { hip, knee, ankle };
  };

  const leftLeg = buildLegSocket(-1);
  const rightLeg = buildLegSocket(1);

  // Articulated 3-segment wing control hierarchy (drives flyaura-v1 SkinnedMesh bones)
  const buildWingChain = (side: -1 | 1) => {
    const wingRoot = new THREE.Group();
    wingRoot.position.set(side * 0.042, 0.035, -0.105);
    chest.add(wingRoot);

    const wingMid = new THREE.Group();
    wingMid.position.set(side * 0.34, 0.16, -0.01);
    wingRoot.add(wingMid);

    const wingTip = new THREE.Group();
    wingTip.position.set(side * 0.35, 0.06, 0);
    wingMid.add(wingTip);

    return { wingRoot, wingMid, wingTip };
  };
  const leftWing = buildWingChain(-1);
  const rightWing = buildWingChain(1);

  // =========================================================================
  // WEAPONS: BROADSWORD & HEATER SHIELD
  // =========================================================================
  const swordGroup = new THREE.Group();
  swordGroup.position.set(0.004, 0.012, 0.018);
  swordGroup.rotation.set(Math.PI * 0.66, 0, 0);
  rightArm.wrist.add(swordGroup);

  const swordGrip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.016, 0.018, 0.21, 10)), leatherMat);
  swordGrip.position.y = -0.04;
  swordGroup.add(swordGrip);

  const pommel = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.028, 0)), swordGuardMat);
  pommel.position.y = -0.155;
  swordGroup.add(pommel);

  const crossguard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.028, 0.026, 0.21)), swordGuardMat);
  crossguard.position.y = 0.068;
  swordGroup.add(crossguard);
  for (const qz of [-0.105, 0.105]) {
    const quillon = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.016, 0.045, 6)), swordGuardMat);
    quillon.position.set(0, 0.078, qz);
    quillon.rotation.x = qz > 0 ? 0.65 : -0.65;
    swordGroup.add(quillon);
  }

  const bladeMain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.011, 0.72, 0.056)), swordBladeMat);
  bladeMain.position.y = 0.443;
  bladeMain.castShadow = true;
  swordGroup.add(bladeMain);

  const fuller = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.015, 0.56, 0.014)), darkSteelMat);
  fuller.position.y = 0.378;
  swordGroup.add(fuller);

  const bladeTip = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.032, 0.16, 4)), swordBladeMat);
  bladeTip.scale.set(0.32, 1, 1.0);
  bladeTip.position.y = 0.878;
  bladeTip.castShadow = true;
  swordGroup.add(bladeTip);

  for (const child of swordGroup.children) {
    baseSwordMeshes.push(child);
  }

  const slashCrescentGeo = trackGeo(buildCrescentRibbonGeo(0.78, 1.26, Math.PI * 0.96, 64, 8));
  const spinCrescentGeo = trackGeo(buildCrescentRibbonGeo(0.84, 1.38, Math.PI * 1.66, 84, 8));
  const slashTrailMesh = new THREE.Mesh(slashCrescentGeo, slashTrailMat);
  slashTrailMesh.position.set(0, 1.26, 0.35);
  slashTrailMesh.rotation.x = Math.PI * 0.5;
  slashTrailMesh.frustumCulled = false;
  group.add(slashTrailMesh);

  const leftSlashTrailMat = createSlashShaderMaterial();
  disposables.push(leftSlashTrailMat);
  const leftSlashTrailMesh = new THREE.Mesh(slashCrescentGeo, leftSlashTrailMat);
  leftSlashTrailMesh.position.set(0, 1.26, 0.35);
  leftSlashTrailMesh.rotation.x = Math.PI * 0.5;
  leftSlashTrailMesh.visible = false;
  leftSlashTrailMesh.frustumCulled = false;
  group.add(leftSlashTrailMesh);

  const slashLight = new THREE.PointLight(0x74f2ff, 0, 6.2, 2);
  slashLight.castShadow = false;
  slashLight.position.set(0, 1.32, 0.85);
  group.add(slashLight);

  const shieldGroup = new THREE.Group();
  shieldGroup.visible = false;
  shieldGroup.position.set(-0.072, -0.175, 0.018);
  shieldGroup.rotation.set(0.12, -Math.PI * 0.48, 0.08);
  leftArm.elbow.add(shieldGroup);

  const shieldShape = createHeaterShieldShape(0.50, 0.74);
  const shieldBackGeo = trackGeo(
    new THREE.ExtrudeGeometry(shieldShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    }),
  );
  const shieldWoodBody = new THREE.Mesh(shieldBackGeo, shieldWoodMat);
  shieldWoodBody.castShadow = true;
  shieldWoodBody.receiveShadow = true;
  shieldGroup.add(shieldWoodBody);

  const shieldFrontGeo = trackGeo(
    new THREE.ExtrudeGeometry(createHeaterShieldShape(0.45, 0.68), {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 2,
    }),
  );
  const shieldFrontFace = new THREE.Mesh(shieldFrontGeo, shieldBodyMat);
  shieldFrontFace.position.z = 0.022;
  shieldFrontFace.castShadow = true;
  shieldGroup.add(shieldFrontFace);

  const bronzeRimGeo = trackGeo(
    new THREE.ExtrudeGeometry(shieldShape, {
      depth: 0.016,
      bevelEnabled: true,
      bevelThickness: 0.009,
      bevelSize: 0.012,
      bevelSegments: 2,
    }),
  );
  const shieldRim = new THREE.Mesh(bronzeRimGeo, swordGuardMat);
  shieldRim.position.z = 0.01;
  shieldRim.scale.set(1.03, 1.02, 1);
  shieldGroup.add(shieldRim);

  const crossVert = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.068, 0.56, 0.024)), swordGuardMat);
  crossVert.position.set(0, -0.02, 0.042);
  const crossHoriz = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.068, 0.024)), swordGuardMat);
  crossHoriz.position.set(0, 0.14, 0.042);
  const bossCenter = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.055, 12, 10)), swordGuardMat);
  bossCenter.scale.set(1, 1, 0.55);
  bossCenter.position.set(0, 0.14, 0.052);
  shieldGroup.add(crossVert, crossHoriz, bossCenter);

  for (const sy of [-0.08, 0.12]) {
    const band = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.34, 0.038, 0.014)), darkSteelMat);
    band.position.set(0, sy, -0.012);
    const strap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.044, 0.036)), leatherMat);
    strap.position.set(0, sy, -0.024);
    shieldGroup.add(band, strap);
  }

  const bashGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.42, 1.32, 32, 8, true));
  bashGeo.rotateX(Math.PI * 0.5);
  const bashTrailMesh = new THREE.Mesh(bashGeo, bashTrailMat);
  bashTrailMesh.position.set(0.14, 1.24, 1.05);
  bashTrailMesh.frustumCulled = false;
  group.add(bashTrailMesh);

  // =========================================================================
  // KNIGHTLY RECURVE BOW + STRING + NOCKED ARROW + QUIVER
  // =========================================================================
  const bowGroup = new THREE.Group();
  bowGroup.position.set(0.002, -0.014, 0.020);
  bowGroup.rotation.set(Math.PI * 0.5, 0, 0);
  leftArm.wrist.add(bowGroup);

  const asBaseBow = <T extends THREE.Object3D>(obj: T): T => {
    baseBowMeshes.push(obj);
    return obj;
  };

  const bowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.68, -0.25),
    new THREE.Vector3(0, -0.52, -0.105),
    new THREE.Vector3(0, -0.25, -0.01),
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.25, -0.01),
    new THREE.Vector3(0, 0.52, -0.105),
    new THREE.Vector3(0, 0.68, -0.25),
  ]);
  const bowStaveGeo = trackGeo(new THREE.TubeGeometry(bowCurve, 32, 0.018, 10, false));
  const bowStave = asBaseBow(new THREE.Mesh(bowStaveGeo, bowStaveMat));
  bowStave.castShadow = true;
  bowGroup.add(bowStave);

  const bowGrip = asBaseBow(new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 0.18, 12)), leatherMat));
  bowGroup.add(bowGrip);

  for (const dir of [-1, 1]) {
    const collar = asBaseBow(new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.023, 0.024, 0.06, 10)), bowTrimMat));
    collar.position.set(0, dir * 0.24, -0.01);
    collar.rotation.x = dir * 0.24;
    const tipCap = asBaseBow(new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.022, 0.075, 8)), bowTrimMat));
    tipCap.position.set(0, dir * 0.70, -0.265);
    tipCap.rotation.x = dir > 0 ? -0.45 : Math.PI + 0.45;
    const tipGem = asBaseBow(
      new THREE.Mesh(
        trackGeo(new THREE.OctahedronGeometry(0.016, 0)),
        new THREE.MeshStandardMaterial({
          color: 0x7ef9ff,
          emissive: 0x0ea5e9,
          emissiveIntensity: 1.5,
          roughness: 0.18,
        }),
      ),
    );
    disposables.push(tipGem.material);
    tipGem.position.set(0, dir * 0.64, -0.215);
    bowGroup.add(collar, tipCap, tipGem);
  }

  const bowStringMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    emissive: 0x0369a1,
    emissiveIntensity: 0.22,
    roughness: 0.34,
  });
  disposables.push(bowStringMat);
  const strSegGeo = trackGeo(new THREE.CylinderGeometry(0.0024, 0.0024, 1.0, 6));
  const bowStringTop = new THREE.Mesh(strSegGeo, bowStringMat);
  const bowStringBottom = new THREE.Mesh(strSegGeo, bowStringMat);
  bowGroup.add(bowStringTop, bowStringBottom);

  const nockedArrow = new THREE.Group();
  nockedArrow.position.set(0.024, 0.02, -0.25);
  const nShaft = asBaseBow(new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.009, 0.01, 0.76, 8)), bowStaveMat));
  nShaft.rotation.x = Math.PI * 0.5;
  nShaft.position.z = 0.38;
  const nHeadMat = new THREE.MeshStandardMaterial({
    color: 0xe0f7ff,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.15,
    metalness: 0.85,
    roughness: 0.2,
  });
  disposables.push(nHeadMat);
  const nHead = asBaseBow(new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.028, 0.11, 4)), nHeadMat));
  nHead.scale.set(1.1, 1, 0.45);
  nHead.rotation.x = Math.PI * 0.5;
  nHead.position.z = 0.78;
  nockedArrow.add(nShaft, nHead);
  bowGroup.add(nockedArrow);

  const quiverGroup = new THREE.Group();
  quiverGroup.position.set(-0.115, 0.145, -0.195);
  quiverGroup.rotation.set(0.18, 0, -0.36);
  chest.add(quiverGroup);

  const quiverBody = asBaseBow(new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.056, 0.044, 0.44, 12)), leatherMat));
  quiverBody.castShadow = true;
  const quiverRim = asBaseBow(new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.062, 0.058, 0.045, 12)), bowTrimMat));
  quiverRim.position.y = 0.20;
  quiverGroup.add(quiverBody, quiverRim);

  const featherMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.65 });
  disposables.push(featherMat);
  for (let qa = 0; qa < 5; qa++) {
    const ang = (qa / 5) * Math.PI * 2;
    const rOff = qa === 0 ? 0 : 0.024;
    const qShaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.22, 6)), shieldWoodMat);
    qShaft.position.set(Math.cos(ang) * rOff, 0.27 + (qa % 2) * 0.025, Math.sin(ang) * rOff);
    const qFletch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.075, 0.004)), featherMat);
    qFletch.position.copy(qShaft.position);
    qFletch.position.y += 0.08;
    qFletch.rotation.y = ang;
    quiverGroup.add(qShaft, qFletch);
  }

  // =========================================================================
  // SERAPHIC RADIANT WEAPONS (Dual Lightning Swords + Divine Bow + VFX)
  // =========================================================================
  const bladeAuraMat = createBladeAuraShaderMaterial();
  disposables.push(bladeAuraMat);

  const seraphSwordGripGeo = trackGeo(new THREE.CylinderGeometry(0.017, 0.019, 0.22, 10));
  const seraphSwordPomGeo = trackGeo(new THREE.OctahedronGeometry(0.03, 0));
  const seraphSwordPomGemGeo = trackGeo(new THREE.OctahedronGeometry(0.016, 0));
  const seraphSwordGuardCoreGeo = trackGeo(new THREE.OctahedronGeometry(0.036, 0));
  const seraphSwordGuardGemGeo = trackGeo(new THREE.OctahedronGeometry(0.022, 0));
  const seraphSwordWingGeo = trackGeo(new THREE.BoxGeometry(0.026, 0.034, 0.145));
  const seraphSwordTipWingGeo = trackGeo(new THREE.ConeGeometry(0.02, 0.082, 6));
  const seraphSwordBladeGeo = trackGeo(new THREE.BoxGeometry(0.012, 0.78, 0.068));
  const seraphSwordRuneGeo = trackGeo(new THREE.BoxGeometry(0.017, 0.62, 0.018));
  const seraphSwordPointGeo = trackGeo(new THREE.ConeGeometry(0.039, 0.19, 4));
  const seraphBladeAuraPlaneGeo = trackGeo(new THREE.PlaneGeometry(0.16, 0.94, 1, 8));

  const buildSeraphLightningSword = (phaseShift: number): THREE.Group => {
    const grp = new THREE.Group();
    const asSeraphProcSword = <T extends THREE.Object3D>(obj: T): T => {
      seraphicProceduralSwordMeshes.push(obj);
      return obj;
    };

    const ssGrip = asSeraphProcSword(new THREE.Mesh(seraphSwordGripGeo, seraphStrapMat));
    ssGrip.position.y = -0.04;
    const ssPommel = asSeraphProcSword(new THREE.Mesh(seraphSwordPomGeo, seraphGoldMat));
    ssPommel.position.y = -0.165;
    const ssPomGem = asSeraphProcSword(new THREE.Mesh(seraphSwordPomGemGeo, seraphGemMat));
    ssPomGem.position.set(0, -0.165, 0.018);

    const ssGuardCore = asSeraphProcSword(new THREE.Mesh(seraphSwordGuardCoreGeo, seraphGoldMat));
    ssGuardCore.scale.set(0.95, 0.9, 1.35);
    ssGuardCore.position.y = 0.072;
    for (const gx of [-0.022, 0.022]) {
      const ssGuardGem = asSeraphProcSword(new THREE.Mesh(seraphSwordGuardGemGeo, seraphGemMat));
      ssGuardGem.position.set(gx, 0.072, 0);
      grp.add(ssGuardGem);
    }

    for (const qz of [-1, 1]) {
      const wingGuard = asSeraphProcSword(new THREE.Mesh(seraphSwordWingGeo, seraphGoldMat));
      wingGuard.position.set(0, 0.090, qz * 0.088);
      wingGuard.rotation.x = qz * -0.34;
      const wingTip = asSeraphProcSword(new THREE.Mesh(seraphSwordTipWingGeo, seraphGoldMat));
      wingTip.position.set(0, 0.123, qz * 0.162);
      wingTip.rotation.x = qz * 0.72;
      grp.add(wingGuard, wingTip);
    }

    const ssBlade = asSeraphProcSword(new THREE.Mesh(seraphSwordBladeGeo, seraphSilverMat));
    ssBlade.position.y = 0.473;
    ssBlade.castShadow = true;
    const ssGoldRune = asSeraphProcSword(new THREE.Mesh(seraphSwordRuneGeo, seraphGoldMat));
    ssGoldRune.position.y = 0.413;
    const ssTip = asSeraphProcSword(new THREE.Mesh(seraphSwordPointGeo, seraphSilverMat));
    ssTip.scale.set(0.32, 1, 1.0);
    ssTip.position.y = 0.948;
    ssTip.castShadow = true;
    grp.add(ssGrip, ssPommel, ssPomGem, ssGuardCore, ssBlade, ssGoldRune, ssTip);

    const bladeAuraMesh = new THREE.Mesh(seraphBladeAuraPlaneGeo, bladeAuraMat);
    bladeAuraMesh.position.y = 0.538;
    bladeAuraMesh.rotation.y = Math.PI * 0.5;
    const bladeAuraMesh2 = new THREE.Mesh(seraphBladeAuraPlaneGeo, bladeAuraMat);
    bladeAuraMesh2.position.y = 0.538;
    grp.add(bladeAuraMesh, bladeAuraMesh2);

    const ribbonConfigs = [
      { color: 0xffffff, width: 0.010, phase: 0.0 + phaseShift, speed: 4.8, radius: 0.048, isWhite: true },
      { color: 0x38bdf8, width: 0.014, phase: 2.1 + phaseShift, speed: -5.4, radius: 0.062, isWhite: false },
      { color: 0x7dd3fc, width: 0.011, phase: 4.2 + phaseShift, speed: 6.2, radius: 0.056, isWhite: false },
    ];
    for (const cfg of ribbonConfigs) {
      const { slot, mat } = buildLightningRibbon(
        26,
        cfg.color,
        cfg.width,
        cfg.phase,
        cfg.speed,
        cfg.radius,
        cfg.isWhite,
      );
      disposables.push(slot.geo, mat);
      lightningRibbons.push(slot);
      grp.add(slot.mesh);
    }

    return grp;
  };

  const sSwordGroup = buildSeraphLightningSword(0);
  swordGroup.add(sSwordGroup);
  seraphicSwordMeshes.push(sSwordGroup);

  const leftSwordGroup = new THREE.Group();
  leftSwordGroup.position.set(-0.004, 0.012, 0.018);
  leftSwordGroup.rotation.set(Math.PI * 0.66, 0, 0);
  leftArm.wrist.add(leftSwordGroup);

  // Base fallback dual sword geometry on left hand (hidden when sword GLB is attached or seraphic)
  const lSwordGrip = new THREE.Mesh(swordGrip.geometry, leatherMat);
  lSwordGrip.position.y = -0.04;
  const lPommel = new THREE.Mesh(pommel.geometry, swordGuardMat);
  lPommel.position.y = -0.155;
  const lCrossguard = new THREE.Mesh(crossguard.geometry, swordGuardMat);
  lCrossguard.position.y = 0.068;
  const lBladeMain = new THREE.Mesh(bladeMain.geometry, swordBladeMat);
  lBladeMain.position.y = 0.443;
  lBladeMain.castShadow = true;
  const lFuller = new THREE.Mesh(fuller.geometry, darkSteelMat);
  lFuller.position.y = 0.378;
  const lBladeTip = new THREE.Mesh(bladeTip.geometry, swordBladeMat);
  lBladeTip.scale.set(0.32, 1, 1.0);
  lBladeTip.position.y = 0.878;
  lBladeTip.castShadow = true;
  leftSwordGroup.add(lSwordGrip, lPommel, lCrossguard, lBladeMain, lFuller, lBladeTip);
  leftBaseSwordMeshes.push(lSwordGrip, lPommel, lCrossguard, lBladeMain, lFuller, lBladeTip);
  for (const qz of [-0.105, 0.105]) {
    const lQuillon = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.016, 0.045, 6)), swordGuardMat);
    lQuillon.position.set(0, 0.078, qz);
    lQuillon.rotation.x = qz > 0 ? 0.65 : -0.65;
    leftSwordGroup.add(lQuillon);
    leftBaseSwordMeshes.push(lQuillon);
  }

  const leftSeraphSword = buildSeraphLightningSword(1.75);
  leftSwordGroup.add(leftSeraphSword);
  seraphicSwordMeshes.push(leftSeraphSword);

  // Divine God Bow + Circular Lightning Grip Aura
  const seraphBowGroup = new THREE.Group();
  bowGroup.add(seraphBowGroup);
  seraphicBowMeshes.push(seraphBowGroup);
  const asSeraphProcBow = <T extends THREE.Object3D>(obj: T): T => {
    seraphicProceduralBowMeshes.push(obj);
    return obj;
  };

  const divineBowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.86, -0.24),
    new THREE.Vector3(0, -0.78, -0.34),
    new THREE.Vector3(0, -0.66, -0.25),
    new THREE.Vector3(0, -0.45, -0.04),
    new THREE.Vector3(0, -0.22, 0.045),
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.22, 0.045),
    new THREE.Vector3(0, 0.45, -0.04),
    new THREE.Vector3(0, 0.66, -0.25),
    new THREE.Vector3(0, 0.78, -0.34),
    new THREE.Vector3(0, 0.86, -0.24),
  ]);
  const divineStave = asSeraphProcBow(
    new THREE.Mesh(
      trackGeo(new THREE.TubeGeometry(divineBowCurve, 48, 0.021, 12, false)),
      seraphGoldMat,
    ),
  );
  divineStave.castShadow = true;
  seraphBowGroup.add(divineStave);

  const divineGrip = asSeraphProcBow(
    new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.027, 0.027, 0.20, 14)),
      seraphSilverMat,
    ),
  );
  seraphBowGroup.add(divineGrip);

  for (const gy of [-0.095, 0.095]) {
    const gripCollar = asSeraphProcBow(
      new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 0.022, 14)),
        seraphGoldMat,
      ),
    );
    gripCollar.position.y = gy;
    seraphBowGroup.add(gripCollar);
  }

  const bowGuardArch = asSeraphProcBow(
    new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.145, 0.014, 10, 24, Math.PI * 1.08)),
      seraphGoldMat,
    ),
  );
  bowGuardArch.rotation.y = Math.PI * 0.5;
  bowGuardArch.rotation.x = Math.PI * 0.5 - Math.PI * 0.54;
  bowGuardArch.position.set(0, 0, 0.025);
  seraphBowGroup.add(bowGuardArch);

  const bowGuardPlate = asSeraphProcBow(
    new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.128, 0.011, 8, 22, Math.PI * 0.96)),
      seraphSilverMat,
    ),
  );
  bowGuardPlate.rotation.y = Math.PI * 0.5;
  bowGuardPlate.rotation.x = Math.PI * 0.5 - Math.PI * 0.48;
  bowGuardPlate.position.set(0, 0, 0.02);
  seraphBowGroup.add(bowGuardPlate);

  const bowCenterGem = asSeraphProcBow(new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.028, 0)), seraphGemMat));
  bowCenterGem.scale.set(0.75, 1.35, 0.85);
  bowCenterGem.position.set(0, 0, 0.168);
  seraphBowGroup.add(bowCenterGem);

  for (const sideX of [-0.03, 0.03]) {
    const sideGripGem = asSeraphProcBow(new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.016, 0)), seraphGemMat));
    sideGripGem.scale.set(0.55, 1.15, 0.95);
    sideGripGem.position.set(sideX, 0, 0.02);
    seraphBowGroup.add(sideGripGem);
  }

  const divineWingBladeShape = new THREE.Shape();
  divineWingBladeShape.moveTo(0, 0);
  divineWingBladeShape.quadraticCurveTo(0.065, 0.16, 0.048, 0.36);
  divineWingBladeShape.quadraticCurveTo(0.025, 0.54, -0.055, 0.68);
  divineWingBladeShape.lineTo(-0.022, 0.46);
  divineWingBladeShape.quadraticCurveTo(0.005, 0.24, -0.018, 0.04);
  divineWingBladeShape.closePath();

  const divineWingBladeGeo = trackGeo(
    new THREE.ExtrudeGeometry(divineWingBladeShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 2,
    }),
  );
  divineWingBladeGeo.rotateY(-Math.PI * 0.5);
  divineWingBladeGeo.translate(0.009, 0, 0);

  const dFeatherGeo = trackGeo(new THREE.BoxGeometry(0.012, 0.22, 0.042));
  for (const dir of [-1, 1]) {
    const wingBlade = asSeraphProcBow(new THREE.Mesh(divineWingBladeGeo, seraphSilverMat));
    wingBlade.position.set(0, dir * 0.12, 0.032);
    wingBlade.scale.set(1, dir, 1);
    wingBlade.rotation.x = dir * 0.34;
    wingBlade.castShadow = true;
    seraphBowGroup.add(wingBlade);

    const crownRing = asSeraphProcBow(new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.036, 0.008, 8, 16)), seraphGoldMat));
    crownRing.rotation.y = Math.PI * 0.5;
    crownRing.position.set(0, dir * 0.26, 0.042);
    seraphBowGroup.add(crownRing);

    const midJewel = asSeraphProcBow(new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.022, 0)), seraphGemMat));
    midJewel.scale.set(0.65, 1.25, 0.85);
    midJewel.position.set(0, dir * 0.26, 0.052);
    seraphBowGroup.add(midJewel);

    const tipHornGem = asSeraphProcBow(new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.02, 0)), seraphGemMat));
    tipHornGem.position.set(0, dir * 0.72, -0.295);
    seraphBowGroup.add(tipHornGem);

    const nockRing = asSeraphProcBow(new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.026, 0.006, 6, 14)), seraphGoldMat));
    nockRing.rotation.y = Math.PI * 0.5;
    nockRing.position.set(0, dir * 0.66, -0.25);
    seraphBowGroup.add(nockRing);

    for (let f = 0; f < 4; f++) {
      const featherMesh = asSeraphProcBow(new THREE.Mesh(dFeatherGeo, f % 2 === 0 ? seraphGoldMat : seraphSilverMat));
      const fy = dir * (0.24 + f * 0.13);
      const fz = 0.015 - f * 0.068;
      featherMesh.position.set(0, fy, fz);
      featherMesh.rotation.x = dir * (0.62 + f * 0.14);
      featherMesh.scale.set(1, 0.82 + f * 0.14, 1);
      featherMesh.castShadow = true;
      seraphBowGroup.add(featherMesh);
    }
  }

  const divineArrowGroup = new THREE.Group();
  nockedArrow.add(divineArrowGroup);
  seraphicBowMeshes.push(divineArrowGroup);

  const dArrowMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    emissive: 0x0284c7,
    emissiveIntensity: 0.72,
    metalness: 0.82,
    roughness: 0.22,
  });
  disposables.push(dArrowMat);

  const dShaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.01, 0.011, 0.82, 10)), dArrowMat);
  dShaft.rotation.x = Math.PI * 0.5;
  dShaft.position.z = 0.41;
  const dHead = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.036, 0.15, 4)), seraphGemMat);
  dHead.scale.set(1.18, 1, 0.42);
  dHead.rotation.x = Math.PI * 0.5;
  dHead.position.z = 0.84;
  const dHeadGuard = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.022, 0)), seraphGoldMat);
  dHeadGuard.scale.set(1.25, 0.65, 1.15);
  dHeadGuard.position.z = 0.75;
  divineArrowGroup.add(dShaft, dHead, dHeadGuard);

  for (let af = 0; af < 3; af++) {
    const ang = (af / 3) * Math.PI * 2;
    const dFletch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.004, 0.042, 0.14)), dArrowMat);
    dFletch.rotation.z = ang;
    dFletch.position.set(Math.sin(-ang) * 0.02, Math.cos(ang) * 0.02, 0.08);
    divineArrowGroup.add(dFletch);
  }

  const seraphQuiverGroup = new THREE.Group();
  quiverGroup.add(seraphQuiverGroup);
  seraphicBowMeshes.push(seraphQuiverGroup);

  const sQuiverBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.046, 0.45, 12)), seraphSilverMat);
  sQuiverBody.castShadow = true;
  const sQuiverRim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.068, 0.062, 0.052, 12)), seraphGoldMat);
  sQuiverRim.position.y = 0.20;
  const sQuiverGem = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.022, 0)), seraphGemMat);
  sQuiverGem.position.set(0, 0.06, -0.056);
  seraphQuiverGroup.add(sQuiverBody, sQuiverRim, sQuiverGem);

  const bowGripAuraGroup = new THREE.Group();
  bowGripAuraGroup.position.set(0, 0, 0);
  bowGroup.add(bowGripAuraGroup);

  const gripRingMat = createGripLightningRingMaterial();
  disposables.push(gripRingMat);
  const bowGripRingMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.60, 0.60)), gripRingMat);
  bowGripRingMesh.position.set(0, 0, 0.018);
  bowGripRingMesh.frustumCulled = false;
  bowGripAuraGroup.add(bowGripRingMesh);

  const gripCircleConfigs = [
    { color: 0x38bdf8, width: 0.008, phase: 0.0, speed: 5.4, radius: 0.185, isWhite: false, rotX: 0.04, rotY: 0.0 },
    { color: 0x0284c7, width: 0.012, phase: 1.9, speed: -4.8, radius: 0.205, isWhite: false, rotX: 0.28, rotY: 0.24 },
    { color: 0x7dd3fc, width: 0.010, phase: 3.8, speed: 6.2, radius: 0.195, isWhite: false, rotX: -0.24, rotY: -0.22 },
  ];
  for (const gcfg of gripCircleConfigs) {
    const { slot, mat } = buildCircleLightningRibbon(
      48,
      gcfg.color,
      gcfg.width,
      gcfg.phase,
      gcfg.speed,
      gcfg.radius,
      gcfg.isWhite,
    );
    slot.mesh.rotation.set(gcfg.rotX, gcfg.rotY, 0);
    disposables.push(slot.geo, mat);
    circleLightningRibbons.push(slot);
    bowGripAuraGroup.add(slot.mesh);
  }

  // =========================================================================
  // MAGE ARCANE STAFF & SERAPH ORBS (Right Hand Staff + Dual Transformed Orbs)
  // =========================================================================
  const orbGroup = new THREE.Group();
  orbGroup.position.set(0.005, 0.012, 0.022);
  orbGroup.rotation.set(1.08, 0.22, -0.08);
  orbGroup.visible = false;
  rightArm.wrist.add(orbGroup);

  const leftOrbGroup = new THREE.Group();
  leftOrbGroup.position.set(-0.014, 0.036, 0.082);
  leftOrbGroup.visible = false;
  leftArm.wrist.add(leftOrbGroup);

  const seraphOrbMount = new THREE.Group();
  orbGroup.add(seraphOrbMount);
  const leftSeraphOrbMount = new THREE.Group();
  leftOrbGroup.add(leftSeraphOrbMount);

  const orbTipAuraGroup = new THREE.Group();
  orbTipAuraGroup.position.set(0, 0.80, 0);
  orbGroup.add(orbTipAuraGroup);

  const leftOrbTipAuraGroup = new THREE.Group();
  leftOrbTipAuraGroup.position.set(0, 0.135, 0);
  leftOrbGroup.add(leftOrbTipAuraGroup);

  const orbCoreMat = new THREE.MeshStandardMaterial({
    color: 0xc084fc,
    emissive: 0x6d28d9,
    emissiveIntensity: 1.35,
    metalness: 0.45,
    roughness: 0.18,
  });
  const orbRingMat = new THREE.MeshStandardMaterial({
    color: 0xe879f9,
    emissive: 0x4c1d95,
    emissiveIntensity: 0.95,
    metalness: 0.82,
    roughness: 0.22,
  });
  disposables.push(orbCoreMat, orbRingMat);

  // Fallback procedural crystal staff when orblv1..50.glb are still streaming
  const procBaseStaffShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.018, 0.014, 1.48, 10)),
    leatherMat,
  );
  procBaseStaffShaft.position.y = 0.04;
  procBaseStaffShaft.castShadow = true;
  const procBaseStaffCrown = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.095, 0.014, 8, 22, Math.PI * 1.45)),
    swordGuardMat,
  );
  procBaseStaffCrown.position.y = 0.82;
  procBaseStaffCrown.rotation.z = Math.PI * 0.78;
  const procBaseOrbCore = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.068, 1)), orbCoreMat);
  procBaseOrbCore.position.y = 0.83;
  const procBaseOrbRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.115, 0.01, 8, 24)), orbRingMat);
  procBaseOrbRing.position.y = 0.83;
  procBaseOrbRing.rotation.x = Math.PI * 0.35;
  baseOrbMeshes.push(procBaseStaffShaft, procBaseStaffCrown, procBaseOrbCore, procBaseOrbRing);
  orbGroup.add(procBaseStaffShaft, procBaseStaffCrown, procBaseOrbCore, procBaseOrbRing);

  const buildSeraphProcOrb = (targetGroup: THREE.Group, outAll: THREE.Object3D[], outProc: THREE.Object3D[]) => {
    const core = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.098, 2)), orbCoreMat);
    const r1 = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.135, 0.013, 8, 24)), orbRingMat);
    r1.rotation.set(Math.PI * 0.32, 0.4, 0);
    const r2 = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.152, 0.01, 8, 24)), orbRingMat);
    r2.rotation.set(-Math.PI * 0.28, -0.5, 0);
    outAll.push(core, r1, r2);
    outProc.push(core, r1, r2);
    targetGroup.add(core, r1, r2);
  };
  buildSeraphProcOrb(seraphOrbMount, seraphicOrbMeshes, seraphicProceduralOrbMeshes);
  buildSeraphProcOrb(leftSeraphOrbMount, leftSeraphicOrbMeshes, leftSeraphicProceduralOrbMeshes);

  const orbSeraphRingMat = createGripLightningRingMaterial(true);
  disposables.push(orbSeraphRingMat);
  const seraphOrbPlaneR = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.56, 0.56)), orbSeraphRingMat);
  seraphOrbPlaneR.frustumCulled = false;
  seraphicOrbMeshes.push(seraphOrbPlaneR);
  seraphOrbMount.add(seraphOrbPlaneR);

  const seraphOrbPlaneL = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.56, 0.56)), orbSeraphRingMat);
  seraphOrbPlaneL.frustumCulled = false;
  leftSeraphicOrbMeshes.push(seraphOrbPlaneL);
  leftSeraphOrbMount.add(seraphOrbPlaneL);

  const mageLightningCfg = [
    { color: 0x4c1d95, width: 0.015, phase: 0.0, speed: 5.8, radius: 0.175, isWhite: false, rx: 0.25, ry: 0.15 },
    { color: 0xc084fc, width: 0.010, phase: 1.5, speed: -6.4, radius: 0.195, isWhite: true, rx: -0.45, ry: 0.65 },
    { color: 0x6d28d9, width: 0.013, phase: 3.1, speed: 7.2, radius: 0.185, isWhite: false, rx: 0.85, ry: -0.35 },
    { color: 0xe879f9, width: 0.009, phase: 4.7, speed: -7.8, radius: 0.165, isWhite: true, rx: -0.95, ry: -0.55 },
  ];
  for (const mcfg of mageLightningCfg) {
    const rSlot = buildCircleLightningRibbon(44, mcfg.color, mcfg.width, mcfg.phase, mcfg.speed, mcfg.radius, mcfg.isWhite);
    rSlot.slot.mesh.rotation.set(mcfg.rx, mcfg.ry, 0);
    disposables.push(rSlot.slot.geo, rSlot.mat);
    seraphOrbLightningSlots.push(rSlot.slot);
    seraphicOrbMeshes.push(rSlot.slot.mesh);
    seraphOrbMount.add(rSlot.slot.mesh);

    const lSlot = buildCircleLightningRibbon(44, mcfg.color, mcfg.width, mcfg.phase + 1.1, mcfg.speed, mcfg.radius, mcfg.isWhite);
    lSlot.slot.mesh.rotation.set(mcfg.rx, -mcfg.ry, 0);
    disposables.push(lSlot.slot.geo, lSlot.mat);
    leftSeraphOrbLightningSlots.push(lSlot.slot);
    leftSeraphicOrbMeshes.push(lSlot.slot.mesh);
    leftSeraphOrbMount.add(lSlot.slot.mesh);
  }

  // =========================================================================
  // FANTASY AURA & TRANSFORMATION LIGHT EFFECTS
  // =========================================================================
  const auraGroup = new THREE.Group();
  group.add(auraGroup);

  const auraVeilMat = createAuraVeilShaderMaterial();
  disposables.push(auraVeilMat);
  const auraVeilGeo = trackGeo(new THREE.CylinderGeometry(0.72, 0.94, 2.25, 28, 6, true));
  const auraVeilMesh = new THREE.Mesh(auraVeilGeo, auraVeilMat);
  auraVeilMesh.position.y = 1.25;
  auraVeilMesh.frustumCulled = false;
  auraGroup.add(auraVeilMesh);

  const auraRuneMat = new THREE.MeshBasicMaterial({
    map: textures.magicRuneRing,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(auraRuneMat);
  const auraRuneGeo = trackGeo(new THREE.PlaneGeometry(2.8, 2.8));
  auraRuneGeo.rotateX(-Math.PI / 2);
  const auraRuneMesh = new THREE.Mesh(auraRuneGeo, auraRuneMat);
  auraRuneMesh.position.y = 0.08;
  auraRuneMesh.frustumCulled = false;
  auraGroup.add(auraRuneMesh);

  const beamMat = createTransformBeamShaderMaterial();
  disposables.push(beamMat);
  const transformBeamMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.95, 1.35, 9.5, 24, 1, true)),
    beamMat,
  );
  transformBeamMesh.position.y = 4.5;
  transformBeamMesh.visible = false;
  transformBeamMesh.frustumCulled = false;
  auraGroup.add(transformBeamMesh);

  const moteCount = 44;
  const auraParticlePositions = new Float32Array(moteCount * 3);
  const auraParticlePhases = new Float32Array(moteCount);
  const auraParticleRadii = new Float32Array(moteCount);
  const auraParticleSpeeds = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    auraParticlePhases[i] = (i / moteCount) * Math.PI * 2 + Math.random() * 0.5;
    auraParticleRadii[i] = 0.55 + (i % 5) * 0.16;
    auraParticleSpeeds[i] = 0.55 + (i % 4) * 0.22;
  }
  const moteGeo = trackGeo(new THREE.BufferGeometry());
  moteGeo.setAttribute('position', new THREE.BufferAttribute(auraParticlePositions, 3));
  const moteMat = new THREE.PointsMaterial({
    map: textures.sparkSprite,
    color: 0xfff5db,
    size: 0.19,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  disposables.push(moteMat);
  const auraParticles = new THREE.Points(moteGeo, moteMat);
  auraParticles.frustumCulled = false;
  auraGroup.add(auraParticles);

  const bodyElectricGroup = new THREE.Group();
  bodyElectricGroup.visible = false;
  auraGroup.add(bodyElectricGroup);

  const bodyElectricSlots: BodyElectricSlot[] = [];
  const electricConfigs: ReadonlyArray<
    readonly [minY: number, maxY: number, radius: number, turns: number, speed: number, phase: number]
  > = [
    [0.32, 1.32, 0.50, 1.15, 4.8, 0.0],
    [0.64, 1.78, 0.62, -1.25, 5.6, 2.1],
    [0.44, 1.62, 0.56, 1.30, -5.2, 4.2],
  ];
  for (let i = 0; i < electricConfigs.length; i++) {
    const [minY, maxY, rad, turns, spd, ph] = electricConfigs[i];
    const outerSlot = buildBodyElectricRibbon(20, 0xffffff, 0.011, ph, spd, rad, minY, maxY, turns, false);
    const coreSlot = buildBodyElectricRibbon(20, 0xffffff, 0.0055, ph + 0.14, spd * 1.05, rad, minY, maxY, turns, true);
    disposables.push(outerSlot.geo, outerSlot.mat, coreSlot.geo, coreSlot.mat);
    bodyElectricGroup.add(outerSlot.mesh, coreSlot.mesh);
    bodyElectricSlots.push(outerSlot, coreSlot);
  }

  // =========================================================================
  // WEAPON UPGRADE GLOW / HAND LIGHTNING (+6/+8/+13/+15) & SHOULDER BUTTERFLY
  // =========================================================================
  const upgradeSwordAuraGroup = new THREE.Group();
  upgradeSwordAuraGroup.visible = false;
  swordGroup.add(upgradeSwordAuraGroup);
  const upgradeSwordAuraMat = createWhiteWeaponGlowShaderMaterial();
  disposables.push(upgradeSwordAuraMat);
  const upSwordAuraPlaneGeo = trackGeo(new THREE.PlaneGeometry(0.14, 0.86, 1, 8));
  const upSwordP1 = new THREE.Mesh(upSwordAuraPlaneGeo, upgradeSwordAuraMat);
  upSwordP1.position.y = 0.51;
  const upSwordP2 = new THREE.Mesh(upSwordAuraPlaneGeo, upgradeSwordAuraMat);
  upSwordP2.position.y = 0.51;
  upSwordP2.rotation.y = Math.PI * 0.5;
  upgradeSwordAuraGroup.add(upSwordP1, upSwordP2);

  const leftUpgradeSwordAuraGroup = new THREE.Group();
  leftUpgradeSwordAuraGroup.visible = false;
  leftSwordGroup.add(leftUpgradeSwordAuraGroup);
  const leftUpSwordP1 = new THREE.Mesh(upSwordAuraPlaneGeo, upgradeSwordAuraMat);
  leftUpSwordP1.position.y = 0.51;
  const leftUpSwordP2 = new THREE.Mesh(upSwordAuraPlaneGeo, upgradeSwordAuraMat);
  leftUpSwordP2.position.y = 0.51;
  leftUpSwordP2.rotation.y = Math.PI * 0.5;
  leftUpgradeSwordAuraGroup.add(leftUpSwordP1, leftUpSwordP2);

  const upgradeBowAuraGroup = new THREE.Group();
  upgradeBowAuraGroup.visible = false;
  bowGroup.add(upgradeBowAuraGroup);
  const upgradeBowAuraMat = createWhiteWeaponGlowShaderMaterial();
  disposables.push(upgradeBowAuraMat);
  const upBowAuraGeo = trackGeo(new THREE.PlaneGeometry(0.12, 1.18, 1, 8));
  const upBowP1 = new THREE.Mesh(upBowAuraGeo, upgradeBowAuraMat);
  upBowP1.position.set(0, 0, -0.05);
  const upBowP2 = new THREE.Mesh(upBowAuraGeo, upgradeBowAuraMat);
  upBowP2.position.set(0, 0, -0.05);
  upBowP2.rotation.y = Math.PI * 0.5;
  upgradeBowAuraGroup.add(upBowP1, upBowP2);

  // +13 Small natural lightning rotating around active hand
  const handLightningRightGroup = new THREE.Group();
  handLightningRightGroup.position.set(0.004, 0.012, 0.018);
  handLightningRightGroup.visible = false;
  rightArm.wrist.add(handLightningRightGroup);

  const handLightningLeftGroup = new THREE.Group();
  handLightningLeftGroup.position.set(-0.004, 0.012, 0.018);
  handLightningLeftGroup.visible = false;
  leftArm.wrist.add(handLightningLeftGroup);

  const handRingCfg = [
    { color: 0xffffff, width: 0.0085, phase: 0.4, speed: 6.8, radius: 0.115, isWhite: true, rx: 0.85, ry: 0.35 },
    { color: 0x7dd3fc, width: 0.010, phase: 2.9, speed: -5.9, radius: 0.132, isWhite: false, rx: -0.65, ry: 1.05 },
  ];
  for (const hcfg of handRingCfg) {
    const rSlot = buildCircleLightningRibbon(36, hcfg.color, hcfg.width, hcfg.phase, hcfg.speed, hcfg.radius, hcfg.isWhite);
    rSlot.slot.mesh.rotation.set(hcfg.rx, hcfg.ry, 0);
    disposables.push(rSlot.slot.geo, rSlot.mat);
    handLightningRightSlots.push(rSlot.slot);
    handLightningRightGroup.add(rSlot.slot.mesh);

    const lSlot = buildCircleLightningRibbon(36, hcfg.color, hcfg.width, hcfg.phase + 1.2, hcfg.speed, hcfg.radius, hcfg.isWhite);
    lSlot.slot.mesh.rotation.set(hcfg.rx, hcfg.ry, 0);
    disposables.push(lSlot.slot.geo, lSlot.mat);
    handLightningLeftSlots.push(lSlot.slot);
    handLightningLeftGroup.add(lSlot.slot.mesh);
  }

  // +15 Flowing lightning ribbons matching transformed weapons on base dual swords
  const baseSwordLightningGroup = new THREE.Group();
  baseSwordLightningGroup.visible = false;
  swordGroup.add(baseSwordLightningGroup);
  const baseSwordAuraPlane = new THREE.Mesh(seraphBladeAuraPlaneGeo, bladeAuraMat);
  baseSwordAuraPlane.position.y = 0.54;
  baseSwordAuraPlane.rotation.y = Math.PI * 0.5;
  const baseSwordAuraPlane2 = new THREE.Mesh(seraphBladeAuraPlaneGeo, bladeAuraMat);
  baseSwordAuraPlane2.position.y = 0.54;
  baseSwordLightningGroup.add(baseSwordAuraPlane, baseSwordAuraPlane2);

  const leftBaseSwordLightningGroup = new THREE.Group();
  leftBaseSwordLightningGroup.visible = false;
  leftSwordGroup.add(leftBaseSwordLightningGroup);
  const leftBaseSwordAuraPlane = new THREE.Mesh(seraphBladeAuraPlaneGeo, bladeAuraMat);
  leftBaseSwordAuraPlane.position.y = 0.54;
  leftBaseSwordAuraPlane.rotation.y = Math.PI * 0.5;
  const leftBaseSwordAuraPlane2 = new THREE.Mesh(seraphBladeAuraPlaneGeo, bladeAuraMat);
  leftBaseSwordAuraPlane2.position.y = 0.54;
  leftBaseSwordLightningGroup.add(leftBaseSwordAuraPlane, leftBaseSwordAuraPlane2);

  for (const cfg of [
    { color: 0xffffff, width: 0.013, phase: 0.3, speed: 4.8, radius: 0.044, isWhite: true },
    { color: 0x38bdf8, width: 0.018, phase: 2.4, speed: -5.4, radius: 0.056, isWhite: false },
    { color: 0x7dd3fc, width: 0.015, phase: 4.5, speed: 6.2, radius: 0.050, isWhite: false },
  ]) {
    const { slot, mat } = buildLightningRibbon(24, cfg.color, cfg.width, cfg.phase, cfg.speed, cfg.radius, cfg.isWhite);
    disposables.push(slot.geo, mat);
    baseSwordLightningSlots.push(slot);
    baseSwordLightningGroup.add(slot.mesh);

    const { slot: lSlot, mat: lMat } = buildLightningRibbon(24, cfg.color, cfg.width, cfg.phase + 1.5, cfg.speed, cfg.radius, cfg.isWhite);
    disposables.push(lSlot.geo, lMat);
    leftBaseSwordLightningSlots.push(lSlot);
    leftBaseSwordLightningGroup.add(lSlot.mesh);
  }

  const baseBowLightningGroup = new THREE.Group();
  baseBowLightningGroup.visible = false;
  bowGroup.add(baseBowLightningGroup);
  const baseBowRingMat = createGripLightningRingMaterial();
  disposables.push(baseBowRingMat);
  const baseBowRingMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.60, 0.60)), baseBowRingMat);
  baseBowRingMesh.position.set(0, 0, 0.014);
  baseBowRingMesh.frustumCulled = false;
  baseBowLightningGroup.add(baseBowRingMesh);
  for (const gcfg of gripCircleConfigs) {
    const { slot, mat } = buildCircleLightningRibbon(40, gcfg.color, gcfg.width, gcfg.phase + 0.7, gcfg.speed, gcfg.radius * 0.9, gcfg.isWhite);
    slot.mesh.rotation.set(gcfg.rotX, gcfg.rotY, 0);
    disposables.push(slot.geo, mat);
    baseBowLightningSlots.push(slot);
    baseBowLightningGroup.add(slot.mesh);
  }

  // Mage Orb Upgrade Aura (+6/+8 subtle/strong purple glow at orb tip, +13 hand lightning, +15 tip+hand lightning)
  const upgradeOrbAuraGroup = new THREE.Group();
  upgradeOrbAuraGroup.visible = false;
  orbTipAuraGroup.add(upgradeOrbAuraGroup);

  const leftUpgradeOrbAuraGroup = new THREE.Group();
  leftUpgradeOrbAuraGroup.visible = false;
  leftOrbTipAuraGroup.add(leftUpgradeOrbAuraGroup);

  const upgradeOrbAuraMat = createWhiteWeaponGlowShaderMaterial(true);
  disposables.push(upgradeOrbAuraMat);
  const upOrbAuraGeo = trackGeo(new THREE.PlaneGeometry(0.24, 0.24));
  const upOrbP1 = new THREE.Mesh(upOrbAuraGeo, upgradeOrbAuraMat);
  const upOrbP2 = new THREE.Mesh(upOrbAuraGeo, upgradeOrbAuraMat);
  upOrbP2.rotation.y = Math.PI * 0.5;
  upgradeOrbAuraGroup.add(upOrbP1, upOrbP2);

  const leftUpOrbP1 = new THREE.Mesh(upOrbAuraGeo, upgradeOrbAuraMat);
  const leftUpOrbP2 = new THREE.Mesh(upOrbAuraGeo, upgradeOrbAuraMat);
  leftUpOrbP2.rotation.y = Math.PI * 0.5;
  leftUpgradeOrbAuraGroup.add(leftUpOrbP1, leftUpOrbP2);

  const orbHandLightningRightGroup = new THREE.Group();
  orbHandLightningRightGroup.position.set(0.006, 0.012, 0.022);
  orbHandLightningRightGroup.visible = false;
  rightArm.wrist.add(orbHandLightningRightGroup);

  const orbHandLightningLeftGroup = new THREE.Group();
  orbHandLightningLeftGroup.position.set(-0.006, 0.012, 0.022);
  orbHandLightningLeftGroup.visible = false;
  leftArm.wrist.add(orbHandLightningLeftGroup);

  const orbHandRingCfg = [
    { color: 0xc084fc, width: 0.0095, phase: 0.3, speed: 7.4, radius: 0.118, isWhite: true, rx: 0.82, ry: 0.35 },
    { color: 0x6d28d9, width: 0.0125, phase: 2.1, speed: -6.2, radius: 0.136, isWhite: false, rx: -0.68, ry: 1.05 },
    { color: 0xe879f9, width: 0.0085, phase: 4.0, speed: 8.1, radius: 0.125, isWhite: true, rx: 0.15, ry: -0.85 },
  ];
  for (const ocfg of orbHandRingCfg) {
    const rSlot = buildCircleLightningRibbon(36, ocfg.color, ocfg.width, ocfg.phase, ocfg.speed, ocfg.radius, ocfg.isWhite);
    rSlot.slot.mesh.rotation.set(ocfg.rx, ocfg.ry, 0);
    disposables.push(rSlot.slot.geo, rSlot.mat);
    orbHandLightningRightSlots.push(rSlot.slot);
    orbHandLightningRightGroup.add(rSlot.slot.mesh);

    const lSlot = buildCircleLightningRibbon(36, ocfg.color, ocfg.width, ocfg.phase + 1.4, ocfg.speed, ocfg.radius, ocfg.isWhite);
    lSlot.slot.mesh.rotation.set(ocfg.rx, -ocfg.ry, 0);
    disposables.push(lSlot.slot.geo, lSlot.mat);
    orbHandLightningLeftSlots.push(lSlot.slot);
    orbHandLightningLeftGroup.add(lSlot.slot.mesh);
  }

  const baseOrbLightningGroup = new THREE.Group();
  baseOrbLightningGroup.visible = false;
  orbTipAuraGroup.add(baseOrbLightningGroup);

  const leftBaseOrbLightningGroup = new THREE.Group();
  leftBaseOrbLightningGroup.visible = false;
  leftOrbTipAuraGroup.add(leftBaseOrbLightningGroup);

  const baseOrbRingMat = createGripLightningRingMaterial(true);
  disposables.push(baseOrbRingMat);
  const baseOrbRingMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.42, 0.42)), baseOrbRingMat);
  baseOrbRingMesh.frustumCulled = false;
  baseOrbLightningGroup.add(baseOrbRingMesh);

  const leftBaseOrbRingMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.42, 0.42)), baseOrbRingMat);
  leftBaseOrbRingMesh.frustumCulled = false;
  leftBaseOrbLightningGroup.add(leftBaseOrbRingMesh);

  const tipLightningCfg = [
    { color: 0x4c1d95, width: 0.015, phase: 0.2, speed: 6.4, radius: 0.115, isWhite: false, rx: 0.22, ry: 0.12 },
    { color: 0xc084fc, width: 0.012, phase: 2.1, speed: -7.1, radius: 0.132, isWhite: true, rx: -0.44, ry: 0.78 },
    { color: 0xe879f9, width: 0.011, phase: 4.3, speed: 7.9, radius: 0.122, isWhite: true, rx: 0.92, ry: -0.48 },
  ];
  for (const tcfg of tipLightningCfg) {
    const rSlot = buildCircleLightningRibbon(36, tcfg.color, tcfg.width, tcfg.phase, tcfg.speed, tcfg.radius, tcfg.isWhite);
    rSlot.slot.mesh.rotation.set(tcfg.rx, tcfg.ry, 0);
    disposables.push(rSlot.slot.geo, rSlot.mat);
    baseOrbLightningSlots.push(rSlot.slot);
    baseOrbLightningGroup.add(rSlot.slot.mesh);

    const lSlot = buildCircleLightningRibbon(36, tcfg.color, tcfg.width, tcfg.phase + 1.3, tcfg.speed, tcfg.radius, tcfg.isWhite);
    lSlot.slot.mesh.rotation.set(tcfg.rx, -tcfg.ry, 0);
    disposables.push(lSlot.slot.geo, lSlot.mat);
    leftBaseOrbLightningSlots.push(lSlot.slot);
    leftBaseOrbLightningGroup.add(lSlot.slot.mesh);
  }

  // Armor Set Shoulder Butterfly Companion (+6 / +8 / +13 / +15)
  const butterflyRoot = new THREE.Group();
  butterflyRoot.position.set(0.275, 0.365, -0.015);
  butterflyRoot.visible = false;
  chest.add(butterflyRoot);

  const butterflyMotion = new THREE.Group();
  butterflyRoot.add(butterflyMotion);

  const bfBodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    emissive: 0x94a3b8,
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.45,
  });
  const bfWingMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xe0f2fe,
    emissiveIntensity: 0.72,
    roughness: 0.25,
    metalness: 0.15,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
  });
  const bfWingAccentMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfb923c,
    emissiveIntensity: 0.45,
    roughness: 0.28,
    side: THREE.DoubleSide,
  });
  disposables.push(bfBodyMat, bfWingMat, bfWingAccentMat);

  const bfThorax = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.009, 0.048, 4, 8)), bfBodyMat);
  bfThorax.rotation.x = Math.PI * 0.42;
  butterflyMotion.add(bfThorax);

  const bfWingShape = new THREE.Shape();
  bfWingShape.moveTo(0, 0);
  bfWingShape.bezierCurveTo(0.03, 0.055, 0.088, 0.068, 0.092, 0.025);
  bfWingShape.bezierCurveTo(0.095, -0.01, 0.062, -0.024, 0.036, -0.022);
  bfWingShape.bezierCurveTo(0.065, -0.035, 0.064, -0.072, 0.024, -0.068);
  bfWingShape.bezierCurveTo(0.005, -0.065, 0, -0.035, 0, 0);
  const bfWingGeo = trackGeo(new THREE.ShapeGeometry(bfWingShape, 12));

  const bfInnerWingShape = new THREE.Shape();
  bfInnerWingShape.moveTo(0.012, 0.002);
  bfInnerWingShape.bezierCurveTo(0.035, 0.036, 0.068, 0.038, 0.068, 0.015);
  bfInnerWingShape.bezierCurveTo(0.066, -0.005, 0.038, -0.012, 0.012, 0.002);
  const bfInnerWingGeo = trackGeo(new THREE.ShapeGeometry(bfInnerWingShape, 8));

  const butterflyLeftWing = new THREE.Group();
  butterflyLeftWing.position.set(-0.007, 0.006, 0);
  const bfLwMain = new THREE.Mesh(bfWingGeo, bfWingMat);
  bfLwMain.scale.x = -1;
  bfLwMain.rotation.x = -Math.PI * 0.36;
  const bfLwAccent = new THREE.Mesh(bfInnerWingGeo, bfWingAccentMat);
  bfLwAccent.scale.x = -1;
  bfLwAccent.rotation.x = -Math.PI * 0.36;
  bfLwAccent.position.z = 0.002;
  butterflyLeftWing.add(bfLwMain, bfLwAccent);
  butterflyMotion.add(butterflyLeftWing);

  const butterflyRightWing = new THREE.Group();
  butterflyRightWing.position.set(0.007, 0.006, 0);
  const bfRwMain = new THREE.Mesh(bfWingGeo, bfWingMat);
  bfRwMain.rotation.x = -Math.PI * 0.36;
  const bfRwAccent = new THREE.Mesh(bfInnerWingGeo, bfWingAccentMat);
  bfRwAccent.rotation.x = -Math.PI * 0.36;
  bfRwAccent.position.z = 0.002;
  butterflyRightWing.add(bfRwMain, bfRwAccent);
  butterflyMotion.add(butterflyRightWing);

  const bfWhiteAuraMat = createButterflyAuraShaderMaterial(0xffffff);
  const bfOrangeAuraMat = createButterflyAuraShaderMaterial(0xff7a18);
  disposables.push(bfWhiteAuraMat, bfOrangeAuraMat);
  const bfAuraGeo = trackGeo(new THREE.PlaneGeometry(0.28, 0.28));
  const butterflyWhiteAura = new THREE.Mesh(bfAuraGeo, bfWhiteAuraMat);
  butterflyWhiteAura.frustumCulled = false;
  const butterflyOrangeAura = new THREE.Mesh(bfAuraGeo, bfOrangeAuraMat);
  butterflyOrangeAura.position.z = -0.005;
  butterflyOrangeAura.frustumCulled = false;
  butterflyMotion.add(butterflyWhiteAura, butterflyOrangeAura);

  const bfMotePositions = new Float32Array(6 * 3);
  const bfMoteGeo = trackGeo(new THREE.BufferGeometry());
  bfMoteGeo.setAttribute('position', new THREE.BufferAttribute(bfMotePositions, 3));
  const bfMoteMat = new THREE.PointsMaterial({
    map: textures.sparkSprite,
    color: 0xffffff,
    size: 0.055,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  disposables.push(bfMoteMat);
  const butterflyMotes = new THREE.Points(bfMoteGeo, bfMoteMat);
  butterflyMotes.frustumCulled = false;
  butterflyMotion.add(butterflyMotes);

  return {
    rig: {
      root: group,
      pelvis,
      waist,
      chest,
      neck,
      head,
      leftShoulder: leftArm.shoulder,
      leftElbow: leftArm.elbow,
      leftWrist: leftArm.wrist,
      leftFingers: leftArm.fingers,
      leftThumb: leftArm.thumb,
      rightShoulder: rightArm.shoulder,
      rightElbow: rightArm.elbow,
      rightWrist: rightArm.wrist,
      rightFingers: rightArm.fingers,
      rightThumb: rightArm.thumb,
      leftHip: leftLeg.hip,
      leftKnee: leftLeg.knee,
      leftAnkle: leftLeg.ankle,
      rightHip: rightLeg.hip,
      rightKnee: rightLeg.knee,
      rightAnkle: rightLeg.ankle,
      leftTasset,
      rightTasset,
      capeUpper,
      capeMid,
      capeLower,
      swordGroup,
      leftSwordGroup,
      sSwordMount: sSwordGroup,
      leftSeraphSwordMount: leftSeraphSword,
      shieldGroup,
      bowGroup,
      seraphBowMount: seraphBowGroup,
      bowGripAuraGroup,
      bowGripRingMesh,
      quiverGroup,
      nockedArrow,
      bowStringTop,
      bowStringBottom,
      orbGroup,
      leftOrbGroup,
      seraphOrbMount,
      leftSeraphOrbMount,
      orbTipAuraGroup,
      leftOrbTipAuraGroup,
      slashTrailMesh,
      leftSlashTrailMesh,
      bashTrailMesh,
      slashLight,
      leftWingRoot: leftWing.wingRoot,
      leftWingMid: leftWing.wingMid,
      leftWingTip: leftWing.wingTip,
      rightWingRoot: rightWing.wingRoot,
      rightWingMid: rightWing.wingMid,
      rightWingTip: rightWing.wingTip,
      auraGroup,
      auraVeilMesh,
      auraRuneMesh,
      transformBeamMesh,
      auraParticles,
      bodyElectricGroup,
      upgradeSwordAuraGroup,
      leftUpgradeSwordAuraGroup,
      upgradeBowAuraGroup,
      upgradeOrbAuraGroup,
      leftUpgradeOrbAuraGroup,
      handLightningRightGroup,
      handLightningLeftGroup,
      orbHandLightningRightGroup,
      orbHandLightningLeftGroup,
      baseSwordLightningGroup,
      leftBaseSwordLightningGroup,
      baseBowLightningGroup,
      baseOrbLightningGroup,
      leftBaseOrbLightningGroup,
      butterflyRoot,
      butterflyMotion,
      butterflyLeftWing,
      butterflyRightWing,
      butterflyWhiteAura,
      butterflyOrangeAura,
      butterflyMotes,
    },
    baseSwordMeshes,
    leftBaseSwordMeshes,
    seraphicSwordMeshes,
    seraphicProceduralSwordMeshes,
    baseBowMeshes,
    seraphicBowMeshes,
    seraphicProceduralBowMeshes,
    baseOrbMeshes,
    seraphicOrbMeshes,
    leftSeraphicOrbMeshes,
    seraphicProceduralOrbMeshes,
    leftSeraphicProceduralOrbMeshes,
    lightningRibbons,
    circleLightningRibbons,
    handLightningRightSlots,
    handLightningLeftSlots,
    orbHandLightningRightSlots,
    orbHandLightningLeftSlots,
    baseSwordLightningSlots,
    leftBaseSwordLightningSlots,
    baseBowLightningSlots,
    baseOrbLightningSlots,
    leftBaseOrbLightningSlots,
    seraphOrbLightningSlots,
    leftSeraphOrbLightningSlots,
    bodyElectricSlots,
    bladeAuraMat,
    upgradeSwordAuraMat,
    upgradeBowAuraMat,
    upgradeOrbAuraMat,
    gripRingMat,
    baseBowRingMat,
    baseOrbRingMat,
    orbSeraphRingMat,
    bowStringMat,
    weaponMaterials: {
      swordBladeMat,
      swordGuardMat,
      shieldBodyMat,
      bowStaveMat,
      bowTrimMat,
    },
    featherWindUniforms,
    auraParticlePhases,
    auraParticleRadii,
    auraParticleSpeeds,
    auraParticlePositions,
    butterflyMotePositions: bfMotePositions,
    slashCrescentGeo,
    spinCrescentGeo,
    disposables,
  };
}
