import * as THREE from 'three';
import type { MapBiome } from '../mapData';
import type { QualityLevel } from '../settings';
import { groundHeightAt } from '../terrain';
import type { ProceduralTexturePack } from '../textures';
import type { SparkParticle, TrackDisposableFn } from './types';

export interface WorldVfxController {
  spawnPunchSparks: (origin: THREE.Vector3, dir: THREE.Vector3, count?: number, tintHex?: number) => void;
  spawnSlamShockwave: (origin: THREE.Vector3, tintHex?: number) => void;
  setAtmosphere: (mode: 'day' | 'twilight') => void;
  setQuality: (quality: QualityLevel, isMobile: boolean) => void;
  update: (dt: number, sceneryClock: number, freezeScenery: boolean, isMobile: boolean) => void;
}

export function buildWorldVfx(
  scene: THREE.Scene,
  textures: ProceduralTexturePack,
  rand: () => number,
  track: TrackDisposableFn,
  biome: MapBiome = 'heaven_forest',
): WorldVfxController {
  // 7. Ambient Magical Forest Fireflies / Cave Embers / Spectral Wisps (trimmed for smooth FPS)
  const fireflyCount = 96;
  const ffPositions = new Float32Array(fireflyCount * 3);
  const ffPhases = new Float32Array(fireflyCount);
  const ffBaseY = new Float32Array(fireflyCount);
  for (let i = 0; i < fireflyCount; i++) {
    let x: number;
    let z: number;
    let y: number;
    if (biome === 'pharaoh_temple') {
      const floorBaseY = -(i % 4) * 12;
      x = (rand() - 0.5) * 48;
      z = (rand() - 0.5) * 72;
      y = floorBaseY + 0.9 + rand() * 5.2;
    } else {
      const r = 4 + rand() * 70;
      const ang = rand() * Math.PI * 2;
      x = Math.cos(ang) * r;
      z = Math.sin(ang) * r;
      y = groundHeightAt(x, z, biome) + 0.8 + rand() * 5.2;
    }
    ffPositions[i * 3] = x;
    ffPositions[i * 3 + 1] = y;
    ffPositions[i * 3 + 2] = z;
    ffBaseY[i] = y;
    ffPhases[i] = rand() * Math.PI * 2;
  }
  const ffGeo = track(new THREE.BufferGeometry());
  ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPositions, 3));
  const ffColor =
    biome === 'demon_cave'
      ? 0xfb7185
      : biome === 'ghost_wasteland'
        ? 0xc084fc
        : biome === 'pharaoh_temple'
          ? 0xf59e0b
          : biome === 'village'
            ? 0xfde68a
            : 0xa7f3d0;
  const ffMat = track(
    new THREE.PointsMaterial({
      map: textures.sparkSprite,
      color: ffColor,
      size: 0.72,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const fireflies = new THREE.Points(ffGeo, ffMat);
  fireflies.frustumCulled = false;
  scene.add(fireflies);

  // 8. Combat Impact Sparks Pool + Transient PointLight
  const impactLight = new THREE.PointLight(0x7ef9ff, 0, 12.5, 2);
  impactLight.castShadow = false;
  scene.add(impactLight);
  let impactLightFlash = 0;

  const maxSparks = 110;
  let activeMaxSparks = maxSparks;
  let sparkScaleFactor = 1.0;
  let hasUploadedEmptySparks = true;
  const sparks: SparkParticle[] = [];
  const sparkPosArray = new Float32Array(maxSparks * 3);
  const sparkGeo = track(new THREE.BufferGeometry());
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPosArray, 3));
  const sparkMat = track(
    new THREE.PointsMaterial({
      map: textures.sparkSprite,
      color: 0x9ef9ff,
      size: 0.78,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.frustumCulled = false;
  scene.add(sparkPoints);

  const spawnPunchSparks = (origin: THREE.Vector3, dir: THREE.Vector3, count = 18, tintHex = 0x8ef9ff) => {
    impactLight.position.copy(origin);
    impactLight.color.setHex(tintHex);
    impactLightFlash = sparkScaleFactor < 0.6 ? 0.55 : 1.0;
    sparkMat.color.setHex(tintHex);

    const scaledCount = Math.max(3, Math.round(count * sparkScaleFactor));
    for (let i = 0; i < scaledCount; i++) {
      if (sparks.length >= activeMaxSparks) sparks.shift();
      const spread = 3.2;
      sparks.push({
        x: origin.x + (Math.random() - 0.5) * 0.28,
        y: origin.y + (Math.random() - 0.5) * 0.28,
        z: origin.z + (Math.random() - 0.5) * 0.28,
        vx: dir.x * (2.6 + Math.random() * 3.0) + (Math.random() - 0.5) * spread,
        vy: (Math.random() - 0.12) * 3.8,
        vz: dir.z * (2.6 + Math.random() * 3.0) + (Math.random() - 0.5) * spread,
        life: 0,
        maxLife: 0.34 + Math.random() * 0.28,
      });
    }
    hasUploadedEmptySparks = false;
  };

  // 9. Pooled Ground-Slam Radial Shockwave VFX
  const shockwaveRingGeo = track(new THREE.RingGeometry(0.45, 1.0, 48, 1));
  shockwaveRingGeo.rotateX(-Math.PI / 2);
  const shockwaveDomeGeo = track(new THREE.SphereGeometry(1.0, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.5));

  interface ShockwaveSlot {
    ring: THREE.Mesh;
    dome: THREE.Mesh;
    ringMat: THREE.ShaderMaterial;
    domeMat: THREE.ShaderMaterial;
    active: boolean;
    life: number;
    maxLife: number;
  }

  const shockwaves: ShockwaveSlot[] = [];
  for (let i = 0; i < 3; i++) {
    const ringMat = track(
      new THREE.ShaderMaterial({
        uniforms: {
          uProgress: { value: 0 },
          uOpacity: { value: 0 },
          uColor: { value: new THREE.Color(0x67e8f9) },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vLocalPos;
          void main() {
            vUv = uv;
            vLocalPos = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uProgress;
          uniform float uOpacity;
          uniform vec3 uColor;
          varying vec2 vUv;
          varying vec3 vLocalPos;
          void main() {
            if (uOpacity <= 0.002) discard;
            float r = length(vLocalPos.xz);
            float outer = smoothstep(1.0, 0.78, r);
            float inner = smoothstep(0.46, 0.72, r);
            float band = outer * inner;
            float ang = (abs(vLocalPos.x) + abs(vLocalPos.z) > 1e-5) ? atan(vLocalPos.z, vLocalPos.x) : 0.0;
            float rays = 0.72 + 0.28 * sin(ang * 14.0 + uProgress * 6.0);
            vec3 col = mix(uColor, uColor * 1.24 + vec3(0.18), smoothstep(0.62, 0.88, r));
            gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(6.0)), clamp(band * rays * uOpacity, 0.0, 1.0));
          }
        `,
      }),
    );
    const ring = new THREE.Mesh(shockwaveRingGeo, ringMat);
    ring.visible = false;
    ring.frustumCulled = false;
    scene.add(ring);

    const domeMat = track(
      new THREE.ShaderMaterial({
        uniforms: {
          uOpacity: { value: 0 },
          uColor: { value: new THREE.Color(0x7ef9ff) },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: `
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          varying float vLocalY;
          void main() {
            vLocalY = position.y;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vec3 n = normalMatrix * normal;
            vNormalView = dot(n, n) > 1e-6 ? normalize(n) : vec3(0.0, 1.0, 0.0);
            vViewDir = dot(mvPos.xyz, mvPos.xyz) > 1e-6 ? normalize(-mvPos.xyz) : vec3(0.0, 0.0, 1.0);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          uniform float uOpacity;
          uniform vec3 uColor;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          varying float vLocalY;
          void main() {
            if (uOpacity <= 0.002) discard;
            vec3 nv = dot(vNormalView, vNormalView) > 1e-6 ? normalize(vNormalView) : vec3(0.0, 1.0, 0.0);
            vec3 vd = dot(vViewDir, vViewDir) > 1e-6 ? normalize(vViewDir) : vec3(0.0, 0.0, 1.0);
            float ndv = abs(dot(nv, vd));
            float fres = pow(max(1.0 - clamp(ndv, 0.0, 1.0), 1e-4), 1.65);
            float baseFeather = smoothstep(0.0, 0.24, vLocalY);
            float topFeather = smoothstep(1.0, 0.35, vLocalY);
            float energy = (0.28 + fres * 0.92) * baseFeather * (0.45 + 0.55 * topFeather);
            vec3 col = mix(uColor, uColor * 1.24 + vec3(0.18), fres * 0.44);
            gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(6.0)), clamp(energy * uOpacity, 0.0, 1.0));
          }
        `,
      }),
    );
    const dome = new THREE.Mesh(shockwaveDomeGeo, domeMat);
    dome.visible = false;
    dome.frustumCulled = false;
    scene.add(dome);

    shockwaves.push({
      ring,
      dome,
      ringMat,
      domeMat,
      active: false,
      life: 0,
      maxLife: 0.56,
    });
  }

  let shockwaveCursor = 0;
  const spawnSlamShockwave = (origin: THREE.Vector3, tintHex = 0x7ef9ff) => {
    const slot = shockwaves[shockwaveCursor];
    shockwaveCursor = (shockwaveCursor + 1) % shockwaves.length;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.56;
    slot.ring.position.set(origin.x, origin.y + 0.09, origin.z);
    slot.ring.scale.setScalar(0.5);
    slot.ring.visible = true;
    slot.ringMat.uniforms.uColor.value.setHex(tintHex);

    slot.dome.position.set(origin.x, origin.y + 0.02, origin.z);
    slot.dome.scale.set(0.5, 0.35, 0.5);
    slot.dome.visible = true;
    slot.domeMat.uniforms.uColor.value.setHex(tintHex);

    impactLight.position.set(origin.x, origin.y + 0.85, origin.z);
    impactLight.color.setHex(tintHex);
    impactLightFlash = sparkScaleFactor < 0.6 ? 0.95 : 1.6;
    sparkMat.color.setHex(tintHex);

    const radialSparks = Math.max(10, Math.round(34 * sparkScaleFactor));
    for (let i = 0; i < radialSparks; i++) {
      if (sparks.length >= activeMaxSparks) sparks.shift();
      const ang = (i / radialSparks) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const spd = 3.8 + Math.random() * 5.2;
      sparks.push({
        x: origin.x + Math.cos(ang) * 0.4,
        y: origin.y + 0.16,
        z: origin.z + Math.sin(ang) * 0.4,
        vx: Math.cos(ang) * spd,
        vy: 2.2 + Math.random() * 4.4,
        vz: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.4 + Math.random() * 0.32,
      });
    }
    hasUploadedEmptySparks = false;
  };

  let activeFireflyCount = fireflyCount;
  let fireflyFrameSkip = 0;

  return {
    spawnPunchSparks,
    spawnSlamShockwave,
    setAtmosphere: (mode: 'day' | 'twilight') => {
      ffMat.opacity = mode === 'day' ? 0.72 : 1.0;
    },
    setQuality: (quality: QualityLevel, isMobile: boolean) => {
      if (quality === 'low') {
        activeMaxSparks = 42;
        sparkScaleFactor = 0.45;
        fireflies.visible = false;
        activeFireflyCount = 0;
      } else if (quality === 'medium') {
        activeMaxSparks = 64;
        sparkScaleFactor = 0.68;
        fireflies.visible = true;
        activeFireflyCount = 48;
        ffGeo.setDrawRange(0, activeFireflyCount);
      } else {
        activeMaxSparks = maxSparks;
        sparkScaleFactor = 1.0;
        fireflies.visible = true;
        activeFireflyCount = isMobile ? 64 : fireflyCount;
        ffGeo.setDrawRange(0, activeFireflyCount);
      }
      if (sparks.length > activeMaxSparks) {
        sparks.splice(0, sparks.length - activeMaxSparks);
      }
    },
    update: (dt: number, sceneryClock: number, freezeScenery: boolean, isMobile: boolean) => {
      if (impactLightFlash > 0) {
        impactLightFlash = Math.max(0, impactLightFlash - dt * 5.2);
        impactLight.intensity = impactLightFlash * impactLightFlash * 10.5;
      }

      if (!freezeScenery) {
        fireflyFrameSkip = (fireflyFrameSkip + 1) & 1;
        if (fireflies.visible && activeFireflyCount > 0 && (!isMobile || fireflyFrameSkip === 0)) {
          const posAttr = ffGeo.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < activeFireflyCount; i++) {
            const ph = ffPhases[i];
            posAttr.setY(i, ffBaseY[i] + Math.sin(sceneryClock * 1.4 + ph) * 0.45);
          }
          posAttr.needsUpdate = true;
        }
      }

      for (let i = 0; i < shockwaves.length; i++) {
        const sw = shockwaves[i];
        if (!sw.active) continue;
        sw.life += dt;
        const t = Math.min(1, sw.life / sw.maxLife);
        const easeOut = 1 - Math.pow(1 - t, 3);
        const ringRadius = 0.65 + easeOut * 4.9;
        sw.ring.scale.setScalar(ringRadius);
        sw.ringMat.uniforms.uProgress.value = t;
        sw.ringMat.uniforms.uOpacity.value = (1 - t) * (1 - t) * 1.15;

        const domeScaleXZ = 0.55 + easeOut * 3.1;
        const domeScaleY = (0.45 + easeOut * 1.35) * (1 - t * 0.45);
        sw.dome.scale.set(domeScaleXZ, domeScaleY, domeScaleXZ);
        sw.domeMat.uniforms.uOpacity.value = Math.max(0, (1 - t) * (1 - t) * 0.58);

        if (t >= 1) {
          sw.active = false;
          sw.ring.visible = false;
          sw.dome.visible = false;
        }
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const sp = sparks[i];
        sp.life += dt;
        if (sp.life >= sp.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        sp.vy -= 5.5 * dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.z += sp.vz * dt;
      }

      if (sparks.length > 0 || !hasUploadedEmptySparks) {
        for (let i = 0; i < maxSparks; i++) {
          if (i < sparks.length) {
            sparkPosArray[i * 3] = sparks[i].x;
            sparkPosArray[i * 3 + 1] = sparks[i].y;
            sparkPosArray[i * 3 + 2] = sparks[i].z;
          } else {
            sparkPosArray[i * 3] = 0;
            sparkPosArray[i * 3 + 1] = -999;
            sparkPosArray[i * 3 + 2] = 0;
          }
        }
        (sparkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        hasUploadedEmptySparks = sparks.length === 0;
      }
    },
  };
}
