import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getAmbientElapsed,
  isAmbientAnimated,
  isAmbientRunning,
  subscribeAmbient,
} from "./ambientClock";

describe("ambientClock", () => {
  const rafQueue: FrameRequestCallback[] = [];
  let nextId = 1;
  let dataset: Record<string, string | undefined> = {};

  beforeEach(() => {
    rafQueue.length = 0;
    nextId = 1;
    dataset = {};

    vi.stubGlobal("document", {
      hidden: false,
      documentElement: { dataset },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal("window", {
      matchMedia: () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    });
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return nextId++;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {
      rafQueue.length = 0;
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("throttles high-refresh frames to ~30 FPS and advances elapsed phase smoothly", () => {
    const ticks: number[] = [];
    const unsub = subscribeAmbient((t) => ticks.push(t));

    expect(isAmbientAnimated()).toBe(true);
    expect(isAmbientRunning()).toBe(true);
    expect(rafQueue.length).toBe(1);

    // 模拟 300Hz（每 3.33ms 一帧），跑 12 帧（~36.6ms）只应真正触发首帧 + 1 次推进
    let now = 1000;
    for (let i = 0; i < 12; i++) {
      const cb = rafQueue.shift();
      cb?.(now);
      now += 3.33;
    }

    expect(ticks.length).toBe(2);
    const [first, second] = ticks;
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (first !== undefined && second !== undefined) {
      expect(second - first).toBeGreaterThanOrEqual(0.03);
      expect(getAmbientElapsed()).toBe(second);
    }

    unsub();
    expect(rafQueue.length).toBe(0);
  });

  it("reports stopped when paused, idle, or lite mode is active", () => {
    dataset.lumiIdle = "true";
    expect(isAmbientRunning()).toBe(false);

    delete dataset.lumiIdle;
    dataset.lumiPaused = "true";
    expect(isAmbientRunning()).toBe(false);

    delete dataset.lumiPaused;
    dataset.fx = "lite";
    expect(isAmbientAnimated()).toBe(false);
    expect(isAmbientRunning()).toBe(false);
  });
});
