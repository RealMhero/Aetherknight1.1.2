import * as THREE from 'three';
import type { ProceduralTexturePack } from '../textures';
import type { TrackDisposableFn } from './types';

export interface TorchSite {
  x: number;
  y: number;
  z: number;
  scale?: number;
  range?: number;
  baseIntensity?: number;
}

export interface TorchClusterController {
  addSite: (site: TorchSite) => void;
  finalize: (
    parent: THREE.Object3D,
    textures: ProceduralTexturePack,
    track: TrackDisposableFn,
    options?: { enablePointLights?: boolean; maxPointLights?: number },
  ) => void;
  update: (sceneryClock: number, freezeScenery: boolean, playerPos?: THREE.Vector3) => void;
}

interface InternalTorchSite {
  x: number;
  y: number;
  z: number;
  scale: number;
  phase: number;
  range: number;
  baseIntensity: number;
}

const FLAME_VERTEX_SHADER = /* glsl */ `
  attribute vec4 aOffsetScale;
  attribute vec2 aPhase;

  uniform float uTime;
  uniform float uStretch;

  varying vec2 vUv;
  varying float vPhase;
  varying float vHeight;

  void main() {
    vUv = uv;
    vPhase = aPhase.x;
    float h = clamp(uv.y, 0.0, 1.0);
    vHeight = h;

    vec3 pos = position;
    float sc = aOffsetScale.w;

    // Taper width dynamically as flame flickers
    float breath = 0.92 + 0.14 * sin(uTime * 8.4 + aPhase.x * 1.9) + 0.08 * cos(uTime * 14.3 + aPhase.x * 3.1);
    float tipTaper = mix(1.0, 0.58 + 0.25 * sin(uTime * 11.2 + aPhase.x), h);
    pos.xz *= sc * tipTaper * (0.94 + 0.08 * breath);
    pos.y *= sc * aPhase.y * uStretch * breath;

    // Organic upward-traveling flame tongue sway (rooted at base h=0, lively at tip h=1)
    float swayEnv = h * h;
    float waveA = sin(uTime * 7.8 + aPhase.x * 2.3 - h * 6.2);
    float waveB = cos(uTime * 12.6 + aPhase.x * 1.7 - h * 9.4);
    pos.x += (waveA * 0.11 + waveB * 0.055) * sc * swayEnv;
    pos.z += (waveB * 0.095 - waveA * 0.045) * sc * swayEnv;

    pos += aOffsetScale.xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const FLAME_OUTER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;

  varying vec2 vUv;
  varying float vPhase;
  varying float vHeight;

  void main() {
    float h = clamp(vHeight, 0.0, 1.0);
    float ang = vUv.x * 6.2831853;

    // Multi-harmonic animated flame tongues & licks
    float tongue1 = sin(ang * 3.0 - uTime * 6.5 + vPhase * 2.1 + h * 4.5);
    float tongue2 = cos(ang * 5.0 + uTime * 9.2 + vPhase * 3.4 - h * 7.2);
    float lick = 0.5 + 0.3 * tongue1 + 0.2 * tongue2;

    float baseFade = smoothstep(0.0, 0.14, h);
    float tipCutoff = smoothstep(1.0, 0.18 + lick * 0.24, h);
    float flicker = 0.85 + 0.15 * sin(uTime * 13.0 + vPhase * 4.0);

    float alpha = baseFade * tipCutoff * (0.62 + 0.34 * lick) * flicker;
    if (alpha < 0.02) discard;

    // Realistic fire color ramp: white-gold base -> rich amber-orange -> deep ember crimson tip
    vec3 cHot = vec3(1.18, 0.94, 0.52);
    vec3 cMid = vec3(1.05, 0.48, 0.08);
    vec3 cTip = vec3(0.75, 0.12, 0.02);

    vec3 col = mix(cHot, cMid, smoothstep(0.05, 0.52, h));
    col = mix(col, cTip, smoothstep(0.48, 0.96, h));

    gl_FragColor = vec4(col, clamp(alpha * 0.88, 0.0, 1.0));
  }
`;

const FLAME_CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;

  varying vec2 vUv;
  varying float vPhase;
  varying float vHeight;

  void main() {
    float h = clamp(vHeight, 0.0, 1.0);
    float baseFade = smoothstep(0.0, 0.12, h);
    float tipFade = smoothstep(0.95, 0.12, h);
    float pulse = 0.88 + 0.12 * sin(uTime * 15.5 + vPhase * 3.1);
    float alpha = baseFade * tipFade * pulse;
    if (alpha < 0.03) discard;

    vec3 cWhite = vec3(1.35, 1.26, 0.88);
    vec3 cGold = vec3(1.15, 0.72, 0.18);
    vec3 col = mix(cWhite, cGold, smoothstep(0.15, 0.85, h));

    gl_FragColor = vec4(col, clamp(alpha * 0.94, 0.0, 1.0));
  }
`;

const HALO_VERTEX_SHADER = /* glsl */ `
  attribute vec4 aOffsetScale;
  attribute vec2 aPhase;

  uniform float uTime;

  varying vec2 vUv;
  varying float vFlicker;

  void main() {
    vUv = uv;
    float sc = aOffsetScale.w;
    float flick = 0.9 + 0.12 * sin(uTime * 9.8 + aPhase.x * 2.1) + 0.06 * cos(uTime * 16.2 + aPhase.x * 3.7);
    vFlicker = flick;

    vec4 mvCenter = modelViewMatrix * vec4(aOffsetScale.xyz + vec3(0.0, 0.34 * sc, 0.0), 1.0);
    mvCenter.xy += position.xy * (sc * 1.48 * flick);
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const HALO_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;

  varying vec2 vUv;
  varying float vFlicker;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    float rad = length(vUv - 0.5) * 2.0;
    float glow = pow(max(1e-4, 1.0 - rad), 2.1);
    float alpha = max(tex.a * 0.42, glow * 0.48) * smoothstep(1.0, 0.2, rad) * vFlicker;
    if (alpha < 0.01) discard;
    vec3 col = mix(vec3(1.0, 0.42, 0.06), vec3(1.1, 0.82, 0.36), glow);
    gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(6.0)), clamp(alpha, 0.0, 0.65));
  }
`;

const EMBER_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aOrigin;
  attribute vec3 aSeed;

  uniform float uTime;

  varying float vLife;

  void main() {
    float prog = fract(uTime * aSeed.z + aSeed.x);
    vLife = prog;

    float spiralAng = aSeed.x * 6.2831853 + prog * 5.2;
    float driftR = aSeed.y * (0.35 + prog * 1.15);

    vec3 pos = aOrigin;
    pos.x += cos(spiralAng) * driftR + sin(uTime * 3.4 + aSeed.x * 9.0) * 0.08 * prog;
    pos.y += 0.12 + prog * 1.45;
    pos.z += sin(spiralAng) * driftR + cos(uTime * 2.9 + aSeed.x * 7.0) * 0.08 * prog;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(1.5, -mvPos.z);
    gl_PointSize = clamp((130.0 / dist) * (1.0 - prog * 0.65), 1.5, 11.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const EMBER_FRAGMENT_SHADER = /* glsl */ `
  varying float vLife;

  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d) * 2.0;
    if (r >= 1.0) discard;
    float falloff = pow(max(1e-4, 1.0 - r), 1.8);
    float fadeIn = smoothstep(0.0, 0.12, vLife);
    float fadeOut = smoothstep(1.0, 0.35, vLife);
    float alpha = clamp(falloff * fadeIn * fadeOut, 0.0, 1.0);

    vec3 col = mix(vec3(1.3, 0.88, 0.34), vec3(1.0, 0.28, 0.04), vLife);
    gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(6.0)), alpha * 0.92);
  }
`;

function buildTeardropFlameGeo(radius: number, height: number, radialSegs: number, heightSegs: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.015, radius, height, radialSegs, heightSegs, true);
  // Shift base to y = 0 and sculpt rounded organic teardrop profile
  geo.translate(0, height * 0.5, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = THREE.MathUtils.clamp(y / height, 0, 1);
    // Bulge near 0.25 height, pinch smoothly to tip at 1.0
    const profile = Math.sin(Math.pow(t, 0.65) * Math.PI * 0.92 + 0.14);
    const factor = THREE.MathUtils.lerp(0.62, 1.32, profile) * (1 - Math.pow(t, 2.2) * 0.72);
    pos.setXYZ(i, x * factor, y, z * factor);
  }
  geo.computeVertexNormals();
  return geo;
}

function makeInstancedFlameMesh(
  baseGeo: THREE.BufferGeometry,
  sites: InternalTorchSite[],
  material: THREE.ShaderMaterial,
  stretchScale: number,
): { mesh: THREE.Mesh; geo: THREE.InstancedBufferGeometry } {
  const count = sites.length;
  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.index = baseGeo.index;
  instGeo.attributes.position = baseGeo.attributes.position;
  instGeo.attributes.uv = baseGeo.attributes.uv;
  instGeo.instanceCount = count;

  const offsets = new Float32Array(count * 4);
  const phases = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const s = sites[i];
    offsets[i * 4] = s.x;
    offsets[i * 4 + 1] = s.y;
    offsets[i * 4 + 2] = s.z;
    offsets[i * 4 + 3] = s.scale;
    phases[i * 2] = s.phase;
    phases[i * 2 + 1] = stretchScale;
  }

  instGeo.setAttribute('aOffsetScale', new THREE.InstancedBufferAttribute(offsets, 4));
  instGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 2));
  instGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 320);

  const mesh = new THREE.Mesh(instGeo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return { mesh, geo: instGeo };
}

export function createTorchClusterController(): TorchClusterController {
  const sites: InternalTorchSite[] = [];
  const uniformsTime = { value: 0 };
  const pooledLights: Array<{ light: THREE.PointLight; baseIntensity: number; phase: number }> = [];
  let siteScores: Float32Array | null = null;
  let topIndices: Int16Array | null = null;
  let finalized = false;

  const addSite = (site: TorchSite) => {
    sites.push({
      x: site.x,
      y: site.y,
      z: site.z,
      scale: site.scale ?? 1.0,
      phase: (site.x * 0.37 + site.z * 0.53 + site.y * 0.21) % 6.28318,
      range: site.range ?? 16,
      baseIntensity: site.baseIntensity ?? 11.5,
    });
  };

  const finalize = (
    parent: THREE.Object3D,
    textures: ProceduralTexturePack,
    track: TrackDisposableFn,
    options?: { enablePointLights?: boolean; maxPointLights?: number },
  ) => {
    if (finalized || sites.length === 0) return;
    finalized = true;

    // 1. Volumetric Outer Flame Shells (1 draw call for all torches)
    const outerBaseGeo = track(buildTeardropFlameGeo(0.28, 0.92, 10, 6));
    const outerMat = track(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: uniformsTime,
          uStretch: { value: 1.0 },
        },
        vertexShader: FLAME_VERTEX_SHADER,
        fragmentShader: FLAME_OUTER_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    const outerInst = makeInstancedFlameMesh(outerBaseGeo, sites, outerMat, 1.0);
    track(outerInst.geo);
    parent.add(outerInst.mesh);

    // 2. Inner White-Hot Flame Cores (1 draw call for all torches)
    const innerBaseGeo = track(buildTeardropFlameGeo(0.15, 0.56, 8, 4));
    const innerMat = track(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: uniformsTime,
          uStretch: { value: 0.95 },
        },
        vertexShader: FLAME_VERTEX_SHADER,
        fragmentShader: FLAME_CORE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    const innerInst = makeInstancedFlameMesh(innerBaseGeo, sites, innerMat, 1.0);
    track(innerInst.geo);
    parent.add(innerInst.mesh);

    // 3. Soft Additive Fire Glow Halos (billboarded per torch, 1 draw call)
    const haloQuadGeo = track(new THREE.PlaneGeometry(1, 1));
    const haloMat = track(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: uniformsTime,
          uMap: { value: textures.sparkSprite },
        },
        vertexShader: HALO_VERTEX_SHADER,
        fragmentShader: HALO_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const haloInst = makeInstancedFlameMesh(haloQuadGeo, sites, haloMat, 1.0);
    track(haloInst.geo);
    haloInst.mesh.renderOrder = 2;
    parent.add(haloInst.mesh);

    // 4. GPU-Driven Rising Ember Sparks (1 draw call, zero CPU loops)
    const embersPerTorch = 5;
    const totalEmbers = sites.length * embersPerTorch;
    const emberPos = new Float32Array(totalEmbers * 3);
    const emberOrigin = new Float32Array(totalEmbers * 3);
    const emberSeed = new Float32Array(totalEmbers * 3);
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      for (let e = 0; e < embersPerTorch; e++) {
        const idx = i * embersPerTorch + e;
        emberPos[idx * 3] = s.x;
        emberPos[idx * 3 + 1] = s.y;
        emberPos[idx * 3 + 2] = s.z;
        emberOrigin[idx * 3] = s.x;
        emberOrigin[idx * 3 + 1] = s.y;
        emberOrigin[idx * 3 + 2] = s.z;
        const hash = Math.abs(Math.sin((i + 1) * 12.9898 + (e + 1) * 78.233));
        emberSeed[idx * 3] = (e / embersPerTorch + hash * 0.19) % 1;
        emberSeed[idx * 3 + 1] = (0.18 + (hash * 0.24)) * s.scale;
        emberSeed[idx * 3 + 2] = 0.55 + ((i + e) % 4) * 0.16;
      }
    }
    const emberGeo = track(new THREE.BufferGeometry());
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    emberGeo.setAttribute('aOrigin', new THREE.BufferAttribute(emberOrigin, 3));
    emberGeo.setAttribute('aSeed', new THREE.BufferAttribute(emberSeed, 3));
    emberGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 320);

    const emberMat = track(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: uniformsTime,
        },
        vertexShader: EMBER_VERTEX_SHADER,
        fragmentShader: EMBER_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const emberPoints = new THREE.Points(emberGeo, emberMat);
    emberPoints.frustumCulled = false;
    emberPoints.renderOrder = 4;
    parent.add(emberPoints);

    // 5. Optional Distance-Culled Pooled Warm PointLights (zero dynamic light add/remove)
    const enableLights = options?.enablePointLights ?? true;
    const maxLights = Math.min(sites.length, options?.maxPointLights ?? 6);
    if (enableLights && maxLights > 0) {
      siteScores = new Float32Array(sites.length);
      topIndices = new Int16Array(maxLights);
      for (let i = 0; i < maxLights; i++) {
        const s = sites[i];
        const l = new THREE.PointLight(0xff9c38, s.baseIntensity, s.range, 1.55);
        l.castShadow = false;
        l.position.set(s.x, s.y + 0.55 * s.scale, s.z);
        parent.add(l);
        pooledLights.push({
          light: l,
          baseIntensity: s.baseIntensity,
          phase: s.phase,
        });
      }
    }
  };

  const update = (sceneryClock: number, freezeScenery: boolean, playerPos?: THREE.Vector3) => {
    if (!finalized) return;
    if (!freezeScenery) {
      uniformsTime.value = sceneryClock;
    }

    if (pooledLights.length > 0 && siteScores && topIndices) {
      if (playerPos) {
        const px = playerPos.x;
        const py = playerPos.y + 1.4;
        const pz = playerPos.z;
        for (let s = 0; s < sites.length; s++) {
          const site = sites[s];
          const dx = site.x - px;
          const dy = site.y - py;
          const dz = site.z - pz;
          siteScores[s] = dx * dx + dy * dy * 2.5 + dz * dz;
        }
        for (let k = 0; k < pooledLights.length; k++) {
          let bestIdx = -1;
          let bestDist = Infinity;
          for (let s = 0; s < sites.length; s++) {
            let picked = false;
            for (let prev = 0; prev < k; prev++) {
              if (topIndices[prev] === s) {
                picked = true;
                break;
              }
            }
            if (!picked && siteScores[s] < bestDist) {
              bestDist = siteScores[s];
              bestIdx = s;
            }
          }
          if (bestIdx >= 0) {
            topIndices[k] = bestIdx;
            const site = sites[bestIdx];
            const pl = pooledLights[k];
            pl.light.position.set(site.x, site.y + 0.55 * site.scale, site.z);
            pl.light.distance = site.range;
            pl.baseIntensity = site.baseIntensity;
            pl.phase = site.phase;
          }
        }
      }

      if (!freezeScenery) {
        for (let k = 0; k < pooledLights.length; k++) {
          const pl = pooledLights[k];
          const flick =
            0.91 +
            Math.sin(sceneryClock * 8.6 + pl.phase) * 0.07 +
            Math.cos(sceneryClock * 15.1 + pl.phase * 1.4) * 0.04;
          pl.light.intensity = pl.baseIntensity * flick;
        }
      }
    }
  };

  return {
    addSite,
    finalize,
    update,
  };
}
