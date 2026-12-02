import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { windowFinishMinimizeMock, minimizeMock, isMinimizedMock, closeMock } = vi.hoisted(() => ({
  windowFinishMinimizeMock: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  minimizeMock: vi.fn<() => Promise<void>>(() => Promise.resolve()),
  isMinimizedMock: vi.fn<() => Promise<boolean>>(() => Promise.resolve(true)),
  closeMock: vi.fn<() => Promise<void>>(() => Promise.resolve()),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    minimize: minimizeMock,
    isMinimized: isMinimizedMock,
    close: closeMock,
  }),
}));

vi.mock("@/lib/bindings", () => ({
  commands: {
    windowFinishMinimize: windowFinishMinimizeMock,
  },
}));

vi.mock("@/lib/report", () => ({
  logError: vi.fn(),
}));

import {
  attachWindowShell,
  getWindowMotion,
  markWindowMinimizedSilently,
  minimizeWindowWithMotion,
  triggerWindowRestore,
} from "./windowMotion";

interface FakeAnimation {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions | undefined;
  cancelled: boolean;
  finish: () => void;
  cancel: ReturnType<typeof vi.fn>;
  finished: Promise<unknown>;
}

function createFakeShell() {
  const animations: FakeAnimation[] = [];
  const style = { opacity: "" };
  const el = {
    style,
    animate: vi.fn((keyframes: Keyframe[] | PropertyIndexedKeyframes | null, options) => {
      let resolveFinished!: () => void;
      let rejectFinished!: (reason?: unknown) => void;
      const finished = new Promise<void>((resolve, reject) => {
        resolveFinished = resolve;
        rejectFinished = reject;
      });
      void finished.catch(() => undefined);
      const anim: FakeAnimation = {
        keyframes: Array.isArray(keyframes) ? keyframes : [],
        options: typeof options === "number" ? { duration: options } : options,
        cancelled: false,
        finish: () => {
          if (!anim.cancelled) resolveFinished();
        },
        cancel: vi.fn(() => {
          if (anim.cancelled) return;
          anim.cancelled = true;
          rejectFinished(new Error("cancelled"));
        }),
        finished,
      };
      animations.push(anim);
      return anim as unknown as Animation;
    }),
  } as unknown as HTMLElement;
  return { el, style, animations };
}

describe("windowMotion 纯渐隐渐入状态机", () => {
  const dataset: Record<string, string | undefined> = {};

  beforeEach(() => {
    vi.useFakeTimers();
    for (const key of Object.keys(dataset)) delete dataset[key];
    vi.stubGlobal("document", { documentElement: { dataset } });
    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      matchMedia: () => ({ matches: false }),
    });
    vi.stubGlobal("getComputedStyle", () => ({ opacity: "1" }));
    windowFinishMinimizeMock.mockClear();
    minimizeMock.mockClear();
    isMinimizedMock.mockReset().mockResolvedValue(true);
    closeMock.mockClear();
  });

  afterEach(() => {
    dataset.reduceMotion = "true";
    triggerWindowRestore(true);
    delete dataset.reduceMotion;
    attachWindowShell(null);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("最小化与还原仅动画纯 opacity（无 transform/filter 位移或模糊）", async () => {
    const { el, animations } = createFakeShell();
    attachWindowShell(el);

    const minPromise = minimizeWindowWithMotion(false);
    expect(getWindowMotion()).toBe("minimizing");
    expect(animations).toHaveLength(1);
    expect(animations[0]?.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);

    animations[0]?.finish();
    await minPromise;
    expect(getWindowMotion()).toBe("minimized");
    expect(windowFinishMinimizeMock).toHaveBeenCalledTimes(1);

    triggerWindowRestore(true);
    expect(getWindowMotion()).toBe("restoring");
    expect(animations).toHaveLength(2);
    expect(animations[1]?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);

    // 还原途中重复到达的 force 恢复事件不得打断正在播放的淡入
    triggerWindowRestore(true);
    expect(animations).toHaveLength(2);
    expect(animations[1]?.cancel).not.toHaveBeenCalled();

    animations[1]?.finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(getWindowMotion()).toBe("idle");
  });

  it("系统直接最小化时静默预置透明态，还原首帧零闪屏从 0 渐入", async () => {
    const { el, style, animations } = createFakeShell();
    attachWindowShell(el);

    markWindowMinimizedSilently();
    expect(getWindowMotion()).toBe("minimized");
    expect(style.opacity).toBe("0");

    triggerWindowRestore(true);
    expect(getWindowMotion()).toBe("restoring");
    expect(style.opacity).toBe("");
    expect(animations).toHaveLength(1);
    expect(animations[0]?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);

    animations[0]?.finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(getWindowMotion()).toBe("idle");
  });
});
