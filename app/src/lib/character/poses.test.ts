import { describe, expect, it } from "vitest";
import type { CharacterOutput, CharacterPose } from "./brain";
import { RIG_KEYS, rigFrame } from "./pose3d";
import { puppetFrame } from "./puppet2d";

const POSES: CharacterPose[] = [
  "idle",
  "curious",
  "wave",
  "hop",
  "spin",
  "creeper",
  "charge",
  "run",
  "sit",
  "sign",
  "stretch",
  "lookAround",
  "scratch",
  "map",
];

function out(pose: CharacterPose, patch: Partial<CharacterOutput> = {}): CharacterOutput {
  return {
    pose,
    gaze: { yaw: 0.4, pitch: -0.2 },
    blink: false,
    item: null,
    particles: null,
    light: "day",
    lightning: false,
    energy: 0,
    shake: { x: 0, rot: 0, sx: 1, sy: 1 },
    poseElapsed: 300,
    ...patch,
  };
}

describe("姿态表", () => {
  it("每个姿态在 2D、3D 都给出有限的数", () => {
    for (const pose of POSES) {
      for (const elapsed of [0, 150, 600, 1900, 5000]) {
        const frame = puppetFrame(out(pose, { poseElapsed: elapsed }), elapsed + 1234);
        for (const part of Object.values(frame.parts)) {
          for (const value of Object.values(part)) expect(Number.isFinite(value), pose).toBe(true);
        }
        const rig = rigFrame(out(pose, { poseElapsed: elapsed }), elapsed + 1234);
        for (const key of RIG_KEYS)
          expect(Number.isFinite(rig.joints[key]), `${pose} ${key}`).toBe(true);
      }
    }
  });

  it("转圈：角度单调走完一整圈，结束时回到 0（不会倒着转回去）", () => {
    const angles = [0, 140, 280, 420, 560, 699].map(
      (t) => rigFrame(out("spin", { poseElapsed: t }), 0).spin,
    );
    for (let i = 1; i < angles.length; i++)
      expect(angles[i]).toBeGreaterThanOrEqual(angles[i - 1] ?? 0);
    expect(angles.at(-1)).toBeCloseTo(Math.PI * 2, 1);
    expect(rigFrame(out("idle"), 0).spin).toBe(0);
  });

  it("坐下：2D 整个人往下、腿压扁；3D 腿朝前、人往下", () => {
    const flat = puppetFrame(out("sit"), 0);
    expect(flat.figure.ty).toBeGreaterThan(4);
    expect(flat.parts.leftLeg.sy).toBeLessThan(0.6);
    const rig = rigFrame(out("sit"), 0);
    expect(rig.joints.leftLegX).toBeCloseTo(-Math.PI / 2);
    expect(rig.joints.playerY).toBeLessThan(-5);
  });

  it("挥手用画面右边那只手（玩家的左手），往外抬", () => {
    expect(puppetFrame(out("wave"), 0).parts.leftArm.rot).toBeLessThan(-100);
    expect(rigFrame(out("wave"), 0).joints.leftArmZ).toBeGreaterThan(2);
  });

  it("夜里拿火把时右手往外抬；雷雨闪光带出闪白", () => {
    const plain = puppetFrame(out("idle"), 0).parts.rightArm.rot;
    const torch = puppetFrame(out("idle", { item: "torch" }), 0).parts.rightArm.rot;
    expect(torch - plain).toBeCloseTo(16);
    expect(rigFrame(out("idle", { lightning: true }), 0).flash).toBeGreaterThan(0.5);
  });
});
