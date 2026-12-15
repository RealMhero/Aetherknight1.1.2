import * as THREE from 'three';
import { buildEnvironmentTextures } from './environmentTextures';
import { buildHeroTextures } from './heroTextures';
import { buildMonsterTextures } from './monsterTextures';
import { createTextureRegistrar, type ProceduralTexturePack } from './types';

export type { ProceduralTexturePack } from './types';

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const allTextures: THREE.Texture[] = [];
  const register = createTextureRegistrar(maxAnisotropy, allTextures);

  const env = buildEnvironmentTextures(register);
  const hero = buildHeroTextures(register);
  const monsters = buildMonsterTextures(register);

  return {
    ...env,
    ...hero,
    ...monsters,
    dispose: () => {
      allTextures.forEach((t) => t.dispose());
    },
  };
}

export async function createProceduralTexturesAsync(
  maxAnisotropy: number,
  yieldFrame: () => Promise<void>,
  onStep?: (label: string, stepIndex: number, totalSteps: number) => void,
): Promise<ProceduralTexturePack> {
  const allTextures: THREE.Texture[] = [];
  const register = createTextureRegistrar(maxAnisotropy, allTextures);

  onStep?.('กำลังสร้างพื้นผิวทุ่งหญ้า ป่า และปราสาท...', 1, 3);
  await yieldFrame();
  const env = buildEnvironmentTextures(register);

  onStep?.('กำลังสร้างพื้นผิวเกราะอัศวิน อาวุธ และเอฟเฟกต์...', 2, 3);
  await yieldFrame();
  const hero = buildHeroTextures(register);

  onStep?.('กำลังสร้างพื้นผิวมอนสเตอร์และบอส...', 3, 3);
  await yieldFrame();
  const monsters = buildMonsterTextures(register);

  return {
    ...env,
    ...hero,
    ...monsters,
    dispose: () => {
      allTextures.forEach((t) => t.dispose());
    },
  };
}
