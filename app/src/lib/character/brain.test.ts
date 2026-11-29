import { describe, expect, it } from "vitest";
import { CharacterBrain, type CharacterInput, IDLE_CLIPS, ONE_SHOT_MS } from "./brain";

/** 可复现的伪随机（线性同余） */
function seeded(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function input(now: number, patch: Partial<CharacterInput> = {}): CharacterInput {
  return {
    now,
    pointer: null,
    hovered: false,
    activity: "idle",
    world: null,
    reduced: false,
    ...patch,
  };
}

/** 按 16 毫秒一帧从 from 跑到 to，返回每帧输出 */
function run(brain: CharacterBrain, from: number, to: number, patch: Partial<CharacterInput> = {}) {
  const frames = [];
  for (let t = from; t <= to; t += 16) frames.push(brain.update(input(t, patch)));
  return frames;
}

describe("人物大脑", () => {
  it("待机每 8–12 秒插一段小动作，相邻两段不重复", () => {
    const brain = new CharacterBrain(seeded(3));
    const frames = run(brain, 0, 90_000);
    const clips: string[] = [];
    let prev = "idle";
    frames.forEach((frame) => {
      if (frame.pose !== prev && frame.pose !== "idle") clips.push(frame.pose);
      prev = frame.pose;
    });
    expect(clips.length).toBeGreaterThanOrEqual(5);
    for (const clip of clips) expect(IDLE_CLIPS).toContain(clip);
    for (let i = 1; i < clips.length; i++) expect(clips[i]).not.toBe(clips[i - 1]);
    // 第一段不会早于 8 秒
    const first = frames.findIndex((frame) => frame.pose !== "idle");
    expect(first * 16).toBeGreaterThanOrEqual(8000);
  });

  it("眨眼 3–6 秒一次、每次约 120 毫秒", () => {
    const brain = new CharacterBrain(seeded(11));
    const frames = run(brain, 0, 60_000);
    const starts: number[] = [];
    frames.forEach((frame, i) => {
      if (frame.blink && !frames[i - 1]?.blink) starts.push(i * 16);
    });
    expect(starts.length).toBeGreaterThanOrEqual(10);
    expect(starts.length).toBeLessThanOrEqual(30); // 含偶尔连眨
    const longest = Math.max(
      ...frames.reduce<number[]>((runs, frame, i) => {
        if (!frame.blink) return runs;
        if (frames[i - 1]?.blink) runs[runs.length - 1] = (runs.at(-1) ?? 0) + 16;
        else runs.push(16);
        return runs;
      }, []),
    );
    expect(longest).toBeLessThanOrEqual(144);
  });

  it("鼠标划上来先挥手，4 秒内再划上来不重复挥手", () => {
    const brain = new CharacterBrain(seeded(1));
    run(brain, 0, 500);
    const hover = run(brain, 516, 1000, { hovered: true });
    expect(hover[0]?.pose).toBe("wave");
    run(brain, 1016, 3000, { hovered: true });
    const after = run(brain, 3016, 3500, { hovered: true });
    expect(after.at(-1)?.pose).toBe("curious");
    run(brain, 3516, 3600);
    const again = run(brain, 3616, 3700, { hovered: true });
    expect(again[0]?.pose).toBe("curious"); // 冷却中
    run(brain, 3716, 6000);
    const later = run(brain, 6016, 6100, { hovered: true });
    expect(later[0]?.pose).toBe("wave");
  });

  it("点一下跳一下；连点到满能量出彩蛋，转圈和苦力怕轮流", () => {
    const brain = new CharacterBrain(seeded(5));
    run(brain, 0, 200);
    brain.click(216);
    expect(brain.update(input(232)).pose).toBe("hop");
    expect(brain.update(input(232 + (ONE_SHOT_MS.hop ?? 0))).pose).not.toBe("hop");

    const fresh = new CharacterBrain(seeded(5));
    let t = 0;
    for (let i = 0; i < 5; i++) {
      t += 60;
      fresh.click(t);
      fresh.update(input(t));
    }
    expect(fresh.update(input(t + 16)).pose).toBe("spin");
    t += 2000;
    run(fresh, t - 1984, t);
    for (let i = 0; i < 5; i++) {
      t += 60;
      fresh.click(t);
      fresh.update(input(t));
    }
    expect(fresh.update(input(t + 16)).pose).toBe("creeper");
  });

  it("连点能量每秒衰减 2，带出晃动；能量归零时不晃", () => {
    const brain = new CharacterBrain(seeded(2));
    brain.update(input(0));
    brain.click(0);
    brain.click(10);
    const hot = brain.update(input(16));
    expect(hot.energy).toBeGreaterThan(1.9);
    expect(hot.energy).toBeLessThanOrEqual(2);
    const frames = run(brain, 32, 1500);
    expect(frames.at(-1)?.energy).toBe(0);
    expect(frames.at(-1)?.shake).toEqual({ x: 0, rot: 0, sx: 1, sy: 1 });
  });

  it("跟着启动器状态：启动时先蓄力再跑，游戏中坐下打盹，下载时举牌", () => {
    const brain = new CharacterBrain(seeded(4));
    const launching = run(brain, 0, 1000, { activity: "launching" });
    expect(launching[0]?.pose).toBe("charge");
    expect(launching.at(-1)?.pose).toBe("run");
    const playing = brain.update(input(1016, { activity: "playing" }));
    expect(playing).toMatchObject({ pose: "sit", particles: "zzz", blink: true });
    expect(brain.update(input(1032, { activity: "downloading" })).pose).toBe("sign");
    // 忙的时候点击、悬停不打断
    brain.click(1048);
    expect(brain.update(input(1064, { activity: "downloading", hovered: true })).pose).toBe("sign");
  });

  it("跟着世界：夜里拿火把，下雨有雨滴，雷雨偶尔一闪", () => {
    const brain = new CharacterBrain(seeded(9));
    const night = brain.update(input(0, { world: { timeOfDay: "night", weather: "clear" } }));
    expect(night).toMatchObject({ item: "torch", light: "night", particles: null });
    const day = brain.update(input(16, { world: { timeOfDay: "day", weather: "rain" } }));
    expect(day).toMatchObject({ item: null, particles: "rain" });
    const storm = run(brain, 32, 30_000, { world: { timeOfDay: "dusk", weather: "thunder" } });
    const flashes = storm.filter((frame, i) => frame.lightning && !storm[i - 1]?.lightning);
    expect(flashes.length).toBeGreaterThanOrEqual(1);
    expect(flashes.length).toBeLessThanOrEqual(5);
  });

  it("视线跟着鼠标并钳在 -1…1；减少动效时不动、不眨眼", () => {
    const brain = new CharacterBrain(seeded(6));
    const look = brain.update(input(0, { pointer: { x: 3, y: -0.5 } }));
    expect(look.gaze.yaw).toBe(1);
    expect(look.gaze.pitch).toBeCloseTo(-0.3);
    const calm = run(brain, 16, 20_000, { reduced: true, pointer: { x: 1, y: 1 } });
    for (const frame of calm) {
      expect(frame.pose).toBe("idle");
      expect(frame.blink).toBe(false);
      expect(frame.gaze).toEqual({ yaw: 0, pitch: 0 });
    }
  });

  it("单次动作的进度从它自己的起点算（连点每次从头跳）", () => {
    const brain = new CharacterBrain(seeded(8));
    brain.update(input(0));
    brain.click(100);
    expect(brain.update(input(300)).poseElapsed).toBe(200);
    brain.click(400);
    expect(brain.update(input(450)).poseElapsed).toBe(50);
  });
});
