// 3D 人物接上人物大脑（和 SkinViewer3D 一起按需加载，不进首屏）。
// 每帧读大脑的输出，按 lib/character/pose3d 的姿态表摆关节；眨眼只重画皮肤上脸那 8×8 一块；
// 世界的时刻改灯光（黎明、黄昏、夜晚各带一点暖色），雷雨和苦力怕彩蛋把环境光瞬间调亮当闪白。

import type { PlayerAnimation, SkinViewer } from "skinview3d";
import { cssColorToRgb, documentTheme, readCanvasColors } from "@/lib/canvasPalette";
import type { CharacterLight, CharacterOutput } from "@/lib/character/brain";
import { RIG_KEYS, type RigKey, rigFrame } from "@/lib/character/pose3d";
import type { CharacterDriver } from "@/lib/character/useCharacter";
import { logError } from "@/lib/report";
import { loadSkinImage, makeBlinkSkin } from "@/lib/skin2d";

type SkinViewModule = typeof import("skinview3d");

/** 跟得多紧（每秒逼近的速度） */
const FOLLOW = 22;
const FLASH_GAIN = 4;

const LIGHTS: Record<
  CharacterLight,
  { global: number; camera: number; pos: [number, number, number]; tint: string | null }
> = {
  day: { global: 2.05, camera: 1.65, pos: [18, 28, 30], tint: null },
  dawn: { global: 1.8, camera: 1.55, pos: [-18, 22, 26], tint: "var(--light-dawn)" },
  dusk: { global: 1.25, camera: 1.85, pos: [-22, 18, 24], tint: "var(--light-dusk)" },
  // 夜里：环境光暗下来，侧下方一盏暖光，像手里的火把照着
  night: { global: 0.85, camera: 2.3, pos: [-16, 4, 18], tint: "var(--light-torch)" },
};

export interface LumiRig {
  animation: PlayerAnimation;
  dispose(): void;
}

export function createLumiRig(
  mod: SkinViewModule,
  viewer: SkinViewer,
  driver: CharacterDriver,
  skin: string,
): LumiRig {
  const current = {} as Record<RigKey, number>;
  let primed = false;
  let blinkOn = false;
  let light: CharacterLight | null = null;
  let disposed = false;
  let faces: { image: HTMLImageElement; blink: HTMLCanvasElement | null } | null = null;
  const neutral = viewer.cameraLight.color.clone();

  loadSkinImage(skin)
    .then((image) => {
      if (!disposed) faces = { image, blink: makeBlinkSkin(image) };
    })
    .catch((error: unknown) => logError(error, "3D 人物准备眨眼贴图"));

  const applyLight = (next: CharacterLight, flash: number) => {
    const preset = LIGHTS[next];
    if (light !== next) {
      light = next;
      viewer.cameraLight.position.set(...preset.pos);
      if (preset.tint) {
        const color = readCanvasColors(documentTheme(), {
          tint: `color-mix(in oklch, ${preset.tint} 55%, var(--sprite-flash))`,
        }).tint;
        const rgb = cssColorToRgb(color);
        if (rgb) viewer.cameraLight.color.setRGB(rgb[0], rgb[1], rgb[2], "srgb");
      } else {
        viewer.cameraLight.color.copy(neutral);
      }
    }
    viewer.cameraLight.intensity = preset.camera;
    viewer.globalLight.intensity = preset.global + flash * FLASH_GAIN;
  };

  const applyBlink = (on: boolean) => {
    if (!faces || on === blinkOn) return;
    const texture = viewer.playerObject.skin.map;
    const ctx = viewer.skinCanvas.getContext("2d");
    if (!texture || !ctx) return;
    blinkOn = on;
    const source = on && faces.blink ? faces.blink : faces.image;
    ctx.clearRect(8, 8, 8, 8);
    ctx.drawImage(source, 8, 8, 8, 8, 8, 8, 8, 8);
    texture.needsUpdate = true;
  };

  const apply = (out: CharacterOutput, k: number) => {
    const rig = rigFrame(out, performance.now());
    for (const key of RIG_KEYS) {
      const target = rig.joints[key];
      current[key] = primed ? current[key] + (target - current[key]) * k : target;
    }
    primed = true;
    const player = viewer.playerObject;
    const { skin: body } = player;
    body.head.rotation.set(current.headX, current.headY, current.headZ);
    body.rightArm.rotation.set(current.rightArmX, 0, current.rightArmZ);
    body.leftArm.rotation.set(current.leftArmX, 0, current.leftArmZ);
    body.rightLeg.rotation.set(current.rightLegX, 0, 0);
    body.leftLeg.rotation.set(current.leftLegX, 0, 0);
    player.position.set(current.playerX, current.playerY, 0);
    player.rotation.set(current.playerRotX, current.playerRotY + rig.spin, current.playerRotZ);
    player.scale.set(current.playerSX, current.playerSY, current.playerSX);
    applyLight(out.light, rig.flash);
    applyBlink(out.blink);
  };

  let lastAt = performance.now();

  // 由 useCharacter 唯一节拍统一驱动（活跃 60 FPS / 静置呼吸 24 FPS / 静驻 0 FPS），彻底消除与 skinview3d 的双 300Hz 循环并行
  const unsubscribe = driver.onFrame((out, live) => {
    if (viewer.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0.001, (now - lastAt) / 1000));
    lastAt = now;
    const k = live ? 1 - Math.exp(-dt * FOLLOW) : 1;
    apply(out, k);
    viewer.controls.update();
    viewer.render();
  });

  // 兼容接口保留空动画对象（不交由 skinview3d 内置无上限循环驱动）
  const animation = new mod.FunctionAnimation(() => {});

  return {
    animation,
    dispose() {
      disposed = true;
      unsubscribe();
    },
  };
}
