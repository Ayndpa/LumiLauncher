// 2D 木偶的姿态表：把大脑的输出换算成每个部位的旋转、位移（纯函数，可单测）。
// 坐标：皮肤像素（全身 16×32）；角度：度，正数顺时针（CSS 的方向）。
// 正面看，玩家的右手在画面左边：右手向外抬是顺时针（+），左手向外抬是逆时针（−）。

import type { PuppetPart } from "@/lib/skin2d";
import type { CharacterOutput } from "./brain";

export interface PartPose {
  rot: number;
  tx: number;
  ty: number;
  sx: number;
  sy: number;
}

export interface PuppetFrame {
  parts: Record<PuppetPart, PartPose>;
  /** 整个人（绕脚底中心） */
  figure: PartPose;
  /** 苦力怕彩蛋的白闪（0…1） */
  flash: number;
  /** 看地图时手里那张地图（0…1） */
  map: number;
}

const rest = (): PartPose => ({ rot: 0, tx: 0, ty: 0, sx: 1, sy: 1 });

/** 0→1→保持→0 的包络：前 25% 抬起、后 25% 放下 */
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

/**
 * @param out 大脑这一帧的输出
 * @param clock 毫秒，给循环类动作（呼吸、奔跑）用
 */
export function puppetFrame(out: CharacterOutput, clock: number): PuppetFrame {
  const parts: Record<PuppetPart, PartPose> = {
    head: rest(),
    body: rest(),
    rightArm: rest(),
    leftArm: rest(),
    rightLeg: rest(),
    leftLeg: rest(),
  };
  const figure = rest();
  let flash = 0;
  let map = 0;
  const t = out.poseElapsed;
  const p = Math.min(1, t / (DURATION[out.pose] ?? 1000));
  const sec = clock / 1000;

  // 呼吸（所有姿态的底子）
  const breath = Math.sin(sec * ((Math.PI * 2) / 3.2));
  parts.body.ty = breath * 0.15;
  parts.head.ty = breath * 0.25;
  parts.rightArm.rot = 1.5 + breath * 1.2;
  parts.leftArm.rot = -1.5 - breath * 1.2;

  switch (out.pose) {
    case "curious": {
      const side = out.gaze.yaw >= 0 ? 1 : -1;
      parts.head.rot = side * 7;
      figure.rot = side * 1.5;
      parts.rightArm.rot = 4;
      parts.leftArm.rot = -4;
      break;
    }
    case "wave": {
      parts.leftArm.rot = -150 + Math.sin(p * Math.PI * 2 * 2.5) * 18;
      parts.head.rot = -5;
      figure.rot = -1;
      break;
    }
    case "hop": {
      const air = 4 * p * (1 - p);
      figure.ty = -6 * air;
      if (p < 0.14 || p > 0.86) {
        figure.sx = 1.06;
        figure.sy = 0.93;
      } else {
        figure.sx = 0.97;
        figure.sy = 1.04;
        parts.rightArm.rot = 35;
        parts.leftArm.rot = -35;
      }
      break;
    }
    case "spin": {
      figure.sx = Math.cos(p * Math.PI * 2);
      figure.ty = -4 * 4 * p * (1 - p);
      parts.rightArm.rot = 25;
      parts.leftArm.rot = -25;
      break;
    }
    case "creeper": {
      const swell = p < 0.9 ? p / 0.9 : 0;
      const jitter = Math.sin(t * 0.09) * 0.02 * swell;
      figure.sx = 1 + 0.12 * swell + jitter;
      figure.sy = 1 + 0.12 * swell - jitter;
      flash = p > 0.5 && p < 0.92 ? (Math.sin(t / 55) > 0 ? 0.85 : 0.15) : 0;
      parts.rightArm.rot = 0;
      parts.leftArm.rot = 0;
      break;
    }
    case "charge": {
      figure.ty = 1.2;
      figure.sy = 0.94;
      figure.sx = 1.03;
      parts.rightArm.rot = 14;
      parts.leftArm.rot = -14;
      parts.head.ty = 0.6;
      break;
    }
    case "run": {
      const phase = sec * Math.PI * 2 * 2.6;
      const swing = Math.sin(phase);
      parts.rightLeg.rot = swing * 26;
      parts.leftLeg.rot = -swing * 26;
      parts.rightArm.rot = -swing * 30 + 4;
      parts.leftArm.rot = swing * 30 - 4;
      figure.ty = -Math.abs(Math.sin(phase)) * 0.8;
      figure.rot = 2;
      break;
    }
    case "sit": {
      // 腿朝向镜头：从胯往下压扁；整个人往下坐
      parts.rightLeg.sy = 0.45;
      parts.leftLeg.sy = 0.45;
      figure.ty = 6.4;
      parts.rightArm.rot = -8;
      parts.leftArm.rot = 8;
      parts.head.ty = 0.5;
      parts.head.rot = -4;
      break;
    }
    case "sign": {
      parts.leftArm.rot = -160 + Math.sin(sec * Math.PI * 2 * 0.6) * 4;
      parts.head.rot = -3;
      break;
    }
    case "stretch": {
      const e = envelope(p);
      parts.rightArm.rot = 170 * e;
      parts.leftArm.rot = -170 * e;
      figure.sy = 1 + 0.03 * e;
      parts.head.ty -= 0.3 * e;
      parts.head.rot = Math.sin(p * Math.PI) * 4;
      break;
    }
    case "lookAround": {
      figure.rot = out.gaze.yaw * 1.5;
      break;
    }
    case "scratch": {
      const e = envelope(p);
      parts.rightArm.rot = 150 * e + Math.sin(sec * Math.PI * 2 * 5) * 8 * e;
      parts.head.rot = 6 * e;
      break;
    }
    case "map": {
      const e = envelope(p);
      parts.rightArm.rot = -22 * e;
      parts.leftArm.rot = 22 * e;
      parts.head.ty += 0.6 * e;
      map = e;
      break;
    }
    default:
      break;
  }

  // 夜里右手举着火把：手往外抬一点（举牌、挥手这类用左手的动作不受影响）
  if (
    out.item === "torch" &&
    (out.pose === "idle" || out.pose === "curious" || out.pose === "lookAround")
  ) {
    parts.rightArm.rot += 16;
  }

  // 视线：头往鼠标那边偏一点、歪一点
  parts.head.tx += out.gaze.yaw * 0.7;
  parts.head.ty += out.gaze.pitch * 0.35;
  parts.head.rot += out.gaze.yaw * 3;

  // 连点冲量：整个人晃、压扁
  figure.tx += out.shake.x * 30;
  figure.rot += (out.shake.rot * 180) / Math.PI;
  figure.sx *= out.shake.sx;
  figure.sy *= out.shake.sy;

  return { parts, figure, flash, map };
}

/** 各部位的关节（16×32 画布上的百分比位置） */
export function jointOrigin(part: PuppetPart, arm: number): string {
  switch (part) {
    case "head":
      return "50% 25%";
    case "body":
      return "50% 62.5%";
    case "rightArm":
      return `${((4 - arm / 2) / 16) * 100}% ${(9 / 32) * 100}%`;
    case "leftArm":
      return `${((12 + arm / 2) / 16) * 100}% ${(9 / 32) * 100}%`;
    case "rightLeg":
      return "37.5% 62.5%";
    case "leftLeg":
      return "62.5% 62.5%";
  }
}
