// 3D 人物（skinview3d）的姿态表：把大脑的输出换算成各关节的目标角度（弧度，纯函数，可单测）。
// skinview3d 的约定：左臂 rotation.z 正数向外抬、右臂负数向外抬；手臂、腿 rotation.x 负数向前；
// 头 rotation.x 正数低头、rotation.y 正数朝画面右边看（人物面朝镜头时）。

import type { CharacterOutput } from "./brain";

export const RIG_KEYS = [
  "headX",
  "headY",
  "headZ",
  "rightArmX",
  "rightArmZ",
  "leftArmX",
  "leftArmZ",
  "rightLegX",
  "leftLegX",
  "playerX",
  "playerY",
  "playerRotX",
  "playerRotY",
  "playerRotZ",
  "playerSX",
  "playerSY",
] as const;
export type RigKey = (typeof RIG_KEYS)[number];

export interface Rig3D {
  /** 需要平滑过渡的关节 */
  joints: Record<RigKey, number>;
  /** 不做平滑、直接加上去的转圈角（彩蛋转一圈；平滑会在结束时倒着转回去） */
  spin: number;
  /** 闪白（苦力怕彩蛋、雷雨）：渲染端换算成环境光的亮度 */
  flash: number;
}

const BASE_ARM_Z = Math.PI * 0.02;

function envelope(p: number) {
  const smooth = (x: number) => x * x * (3 - 2 * x);
  if (p < 0.25) return smooth(p / 0.25);
  if (p > 0.75) return smooth(Math.max(0, (1 - p) / 0.25));
  return 1;
}

const DURATION: Partial<Record<CharacterOutput["pose"], number>> = {
  wave: 1200,
  hop: 560,
  spin: 700,
  creeper: 900,
  stretch: 2200,
  scratch: 1800,
  map: 2200,
};

export function rigFrame(out: CharacterOutput, clock: number): Rig3D {
  const j: Record<RigKey, number> = {
    headX: 0,
    headY: 0,
    headZ: 0,
    rightArmX: 0,
    rightArmZ: -BASE_ARM_Z,
    leftArmX: 0,
    leftArmZ: BASE_ARM_Z,
    rightLegX: 0,
    leftLegX: 0,
    playerX: 0,
    playerY: 0,
    playerRotX: 0,
    playerRotY: 0,
    playerRotZ: 0,
    playerSX: 1,
    playerSY: 1,
  };
  let spin = 0;
  let flash = 0;
  const t = out.poseElapsed;
  const p = Math.min(1, t / (DURATION[out.pose] ?? 1000));
  const sec = clock / 1000;

  // 呼吸
  const breath = Math.cos(sec * 2);
  j.leftArmZ += breath * 0.03;
  j.rightArmZ -= breath * 0.03;
  j.headX += Math.sin(sec * 2) * 0.015;

  switch (out.pose) {
    case "curious": {
      j.headZ = (out.gaze.yaw >= 0 ? -1 : 1) * 0.14;
      j.leftArmZ += 0.06;
      j.rightArmZ -= 0.06;
      break;
    }
    case "wave": {
      j.leftArmZ = 2.5 + Math.sin(p * Math.PI * 2 * 2.5) * 0.35;
      j.headZ = 0.08;
      break;
    }
    case "hop": {
      const air = 4 * p * (1 - p);
      j.playerY = 6 * air;
      const landing = p < 0.14 || p > 0.86;
      j.playerSX = landing ? 1.05 : 0.98;
      j.playerSY = landing ? 0.93 : 1.04;
      if (!landing) {
        j.leftArmZ = 0.65;
        j.rightArmZ = -0.65;
      }
      break;
    }
    case "spin": {
      const eased = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      spin = eased * Math.PI * 2;
      j.playerY = 4 * 4 * p * (1 - p);
      j.leftArmZ = 0.5;
      j.rightArmZ = -0.5;
      break;
    }
    case "creeper": {
      const swell = p < 0.9 ? p / 0.9 : 0;
      const jitter = Math.sin(t * 0.09) * 0.02 * swell;
      j.playerSX = 1 + 0.12 * swell + jitter;
      j.playerSY = 1 + 0.12 * swell - jitter;
      flash = p > 0.5 && p < 0.92 ? (Math.sin(t / 55) > 0 ? 1 : 0.2) : 0;
      break;
    }
    case "charge": {
      j.playerY = -1.2;
      j.playerSY = 0.95;
      j.playerRotX = 0.12;
      j.leftArmX = 0.55;
      j.rightArmX = 0.55;
      j.headX = -0.1;
      break;
    }
    case "run": {
      const phase = sec * 14;
      j.leftLegX = Math.cos(phase + Math.PI) * 1.1;
      j.rightLegX = Math.cos(phase) * 1.1;
      j.leftArmX = Math.cos(phase) * 1.2;
      j.rightArmX = Math.cos(phase + Math.PI) * 1.2;
      j.playerY = Math.abs(Math.cos(phase)) * 0.9;
      j.playerRotX = 0.08;
      break;
    }
    case "sit": {
      j.leftLegX = -Math.PI / 2;
      j.rightLegX = -Math.PI / 2;
      j.playerY = -10;
      j.leftArmX = -0.55;
      j.rightArmX = -0.55;
      j.headX = 0.32;
      break;
    }
    case "sign": {
      j.leftArmX = -Math.PI * 0.92 + Math.sin(sec * Math.PI * 2 * 0.6) * 0.06;
      j.headZ = 0.05;
      break;
    }
    case "stretch": {
      const e = envelope(p);
      j.leftArmX = -Math.PI * 0.95 * e;
      j.rightArmX = -Math.PI * 0.95 * e;
      j.playerSY = 1 + 0.02 * e;
      j.headX = -0.18 * e;
      break;
    }
    case "lookAround": {
      j.playerRotY = out.gaze.yaw * 0.15;
      break;
    }
    case "scratch": {
      const e = envelope(p);
      j.rightArmX = -2.5 * e;
      j.rightArmZ = -0.5 * e + Math.sin(sec * Math.PI * 2 * 5) * 0.15 * e;
      j.headZ = -0.12 * e;
      break;
    }
    case "map": {
      const e = envelope(p);
      j.leftArmX = -1.1 * e;
      j.rightArmX = -1.1 * e;
      j.leftArmZ = BASE_ARM_Z - 0.25 * e;
      j.rightArmZ = -BASE_ARM_Z + 0.25 * e;
      j.headX = 0.5 * e;
      break;
    }
    default:
      break;
  }

  // 视线：头转 70%，身子跟 30%；人物本身侧身朝画面左边，鼠标进来时先往镜头这边转一点
  if (out.pose !== "sit" && out.pose !== "map") {
    const yaw = Math.max(
      -0.75,
      Math.min(0.75, out.gaze.yaw * 0.55 + (out.gaze.yaw === 0 ? 0 : 0.2)),
    );
    j.headY += yaw * 0.7;
    j.playerRotY += yaw * 0.3;
    j.headX += out.gaze.pitch * 0.35;
  }

  // 连点冲量
  j.playerX += out.shake.x * 30;
  j.playerRotZ += out.shake.rot;
  j.playerSX *= out.shake.sx;
  j.playerSY *= out.shake.sy;

  if (out.lightning) flash = Math.max(flash, 0.7);
  return { joints: j, spin, flash };
}
