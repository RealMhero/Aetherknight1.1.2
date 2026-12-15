import * as THREE from 'three';
import type { MapBiome } from '../mapData';
import type { TrackDisposableFn } from './types';

export interface SkyAndCloudsController {
  skyMaterial: THREE.ShaderMaterial;
  update: (sceneryClock: number) => void;
  setAtmosphere: (mode: 'day' | 'twilight') => void;
}

export function buildSkyAndClouds(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  track: TrackDisposableFn,
  biome: MapBiome = 'heaven_forest',
): SkyAndCloudsController {
  const skyGeo = track(new THREE.SphereGeometry(280, 32, 20));
  const skyUniforms = {
    uTopColor: { value: new THREE.Color('#255b8a') },
    uHorizonColor: { value: new THREE.Color('#bfe3d5') },
    uBottomColor: { value: new THREE.Color('#324d43') },
  };
  const skyMaterial = track(
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uBottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = dot(vWorldPos, vWorldPos) > 1e-6 ? normalize(vWorldPos).y : 0.0;
          vec3 col = mix(uHorizonColor, uTopColor, smoothstep(0.0, 0.55, max(h, 0.0)));
          col = mix(col, uBottomColor, smoothstep(0.0, -0.25, h));
          gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(6.0)), 1.0);
        }
      `,
    }),
  );
  const skyDome = new THREE.Mesh(skyGeo, skyMaterial);
  scene.add(skyDome);

  const cloudGroup = new THREE.Group();
  cloudGroup.visible = biome === 'village' || biome === 'heaven_forest';
  scene.add(cloudGroup);

  const cloudUniforms = {
    uCloudTime: { value: 0 },
    uTopColor: { value: new THREE.Color(0xffffff) },
    uShadowColor: { value: new THREE.Color(0x9ec0d8) },
    uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
    uOpacity: { value: isSoftwareGl ? 0.82 : 0.88 },
  };
  const cloudMat = track(
    new THREE.ShaderMaterial({
      uniforms: cloudUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute float aCloudSpeed;
        uniform float uCloudTime;
        varying vec3 vNormalW;
        varying vec3 vViewDirW;
        varying float vHeightRatio;
        void main() {
          vec3 pos = position;
          float billow = sin(pos.x * 0.55 + uCloudTime * 0.45) * cos(pos.z * 0.55 - uCloudTime * 0.35) * 0.16;
          pos += normal * billow;
          #ifdef USE_INSTANCING
            vec4 wp = modelMatrix * instanceMatrix * vec4(pos, 1.0);
            vec3 nrm = mat3(modelMatrix) * mat3(instanceMatrix) * normal;
          #else
            vec4 wp = modelMatrix * vec4(pos, 1.0);
            vec3 nrm = mat3(modelMatrix) * normal;
          #endif
          wp.x = mod(wp.x + uCloudTime * aCloudSpeed + 120.0, 240.0) - 120.0;
          vNormalW = dot(nrm, nrm) > 1e-6 ? normalize(nrm) : vec3(0.0, 1.0, 0.0);
          vec3 vdW = cameraPosition - wp.xyz;
          vViewDirW = dot(vdW, vdW) > 1e-6 ? normalize(vdW) : vec3(0.0, 0.0, 1.0);
          vHeightRatio = clamp(normal.y * 0.5 + 0.5, 0.0, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uShadowColor;
        uniform vec3 uSunDir;
        uniform float uOpacity;
        varying vec3 vNormalW;
        varying vec3 vViewDirW;
        varying float vHeightRatio;
        void main() {
          vec3 N = dot(vNormalW, vNormalW) > 1e-6 ? normalize(vNormalW) : vec3(0.0, 1.0, 0.0);
          vec3 V = dot(vViewDirW, vViewDirW) > 1e-6 ? normalize(vViewDirW) : vec3(0.0, 0.0, 1.0);
          float wrap = clamp(dot(N, uSunDir) * 0.45 + 0.55, 0.0, 1.0);
          float topMix = smoothstep(0.12, 0.92, mix(vHeightRatio, wrap, 0.62));
          vec3 col = mix(uShadowColor, uTopColor, topMix);
          float ndv = clamp(dot(N, V), 0.0, 1.0);
          float rim = pow(max(ndv, 1e-4), 1.35);
          float sunRim = pow(max(1.0 - ndv, 1e-4), 2.0) * pow(max(dot(V, -uSunDir), 1e-4), 2.0);
          col += uTopColor * sunRim * 0.32;
          float alpha = clamp(uOpacity * smoothstep(0.05, 0.68, rim), 0.0, 1.0);
          gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(6.0)), alpha);
        }
      `,
    }),
  );

  const cloudPuffGeo = track(new THREE.IcosahedronGeometry(3.8, 2));
  const cpPos = cloudPuffGeo.attributes.position;
  for (let i = 0; i < cpPos.count; i++) {
    const vx = cpPos.getX(i);
    const vy = cpPos.getY(i);
    const vz = cpPos.getZ(i);
    const lobe =
      1.0 +
      0.16 * Math.sin(vx * 0.95 + 0.4) * Math.cos(vz * 0.85) +
      0.11 * Math.cos(vy * 1.35 - vx * 0.7);
    const flatY = vy < -0.4 ? -0.4 + (vy + 0.4) * 0.42 : vy;
    cpPos.setXYZ(i, vx * lobe, flatY * lobe, vz * lobe);
  }
  cloudPuffGeo.computeVertexNormals();

  const puffSpecs: Array<[number, number, number, number, number, number]> = [
    [-6.8, -0.8, 0.4, 1.35, 0.56, 1.05],
    [-3.5, 0.1, -0.7, 1.45, 0.82, 1.15],
    [0.0, 1.1, 0.2, 1.55, 1.15, 1.25],
    [3.8, 0.35, 0.8, 1.4, 0.88, 1.1],
    [7.1, -0.7, -0.3, 1.28, 0.52, 1.0],
    [-1.8, 1.9, 1.1, 1.08, 0.95, 1.02],
    [2.1, 1.75, -1.0, 1.05, 0.92, 0.98],
    [-4.9, 0.65, 1.5, 0.98, 0.68, 0.92],
    [5.2, 0.5, 1.6, 0.95, 0.64, 0.88],
    [0.2, -0.95, -1.8, 1.75, 0.46, 1.32],
  ];
  const totalCloudPuffs = 16 * puffSpecs.length;
  const cloudSpeeds = new Float32Array(totalCloudPuffs);
  cloudPuffGeo.setAttribute('aCloudSpeed', new THREE.InstancedBufferAttribute(cloudSpeeds, 1));

  const cloudPuffInst = new THREE.InstancedMesh(cloudPuffGeo, cloudMat, totalCloudPuffs);
  cloudPuffInst.frustumCulled = false;
  const cloudDummy = new THREE.Object3D();
  let cloudIdx = 0;
  for (let c = 0; c < 16; c++) {
    const baseX = -125 + c * 17.5;
    const cy = 21 + (c % 4) * 4.2 + (c % 2) * 1.4;
    const cz = -72 - (c % 5) * 16;
    const speed = 0.85 + (c % 4) * 0.28;
    for (let p = 0; p < puffSpecs.length; p++) {
      const [px, py, pz, sx, sy, sz] = puffSpecs[p];
      cloudDummy.position.set(baseX + px, cy + py, cz + pz);
      cloudDummy.rotation.set(0, p * 0.75 + c * 0.4, 0);
      cloudDummy.scale.set(sx, sy, sz);
      cloudDummy.updateMatrix();
      cloudPuffInst.setMatrixAt(cloudIdx, cloudDummy.matrix);
      cloudSpeeds[cloudIdx] = speed;
      cloudIdx++;
    }
  }
  cloudPuffInst.instanceMatrix.needsUpdate = true;
  (cloudPuffGeo.attributes.aCloudSpeed as THREE.InstancedBufferAttribute).needsUpdate = true;
  cloudGroup.add(cloudPuffInst);

  const setAtmosphere = (mode: 'day' | 'twilight') => {
    if (biome === 'demon_cave') {
      skyUniforms.uTopColor.value.set('#14070a');
      skyUniforms.uHorizonColor.value.set('#381216');
      skyUniforms.uBottomColor.value.set('#0e0508');
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.set('#260e12');
        scene.fog.density = 0.0145;
      }
      return;
    }

    if (biome === 'ghost_wasteland') {
      skyUniforms.uTopColor.value.set('#140e29');
      skyUniforms.uHorizonColor.value.set('#3a295c');
      skyUniforms.uBottomColor.value.set('#12131f');
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.set('#2e2249');
        scene.fog.density = 0.0128;
      }
      return;
    }

    if (biome === 'pharaoh_temple') {
      skyUniforms.uTopColor.value.set('#0e0b09');
      skyUniforms.uHorizonColor.value.set('#1f1812');
      skyUniforms.uBottomColor.value.set('#0a0807');
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.set('#17120d');
        scene.fog.density = 0.0092;
      }
      return;
    }

    if (mode === 'day') {
      skyUniforms.uTopColor.value.set(biome === 'village' ? '#2c76b8' : '#255b8a');
      skyUniforms.uHorizonColor.value.set(biome === 'village' ? '#d7f0df' : '#bfe3d5');
      skyUniforms.uBottomColor.value.set('#324d43');
      cloudUniforms.uTopColor.value.set('#ffffff');
      cloudUniforms.uShadowColor.value.set('#9ec0d8');
      cloudUniforms.uOpacity.value = isSoftwareGl ? 0.82 : 0.88;
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.set(biome === 'village' ? '#cce8da' : '#b7dcd0');
        scene.fog.density = biome === 'village' ? 0.0068 : 0.0076;
      }
    } else {
      skyUniforms.uTopColor.value.set('#0b1633');
      skyUniforms.uHorizonColor.value.set('#2a4e6e');
      skyUniforms.uBottomColor.value.set('#122026');
      cloudUniforms.uTopColor.value.set('#93b4dc');
      cloudUniforms.uShadowColor.value.set('#273957');
      cloudUniforms.uOpacity.value = isSoftwareGl ? 0.72 : 0.78;
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.set('#1e3a52');
        scene.fog.density = 0.0095;
      }
    }
  };

  setAtmosphere('day');

  return {
    skyMaterial,
    update: (sceneryClock: number) => {
      if (cloudGroup.visible) {
        cloudUniforms.uCloudTime.value = sceneryClock;
      }
    },
    setAtmosphere,
  };
}
