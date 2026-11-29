import { getCurrentWindow } from "@tauri-apps/api/window";
import { commands } from "@/lib/bindings";

export type WindowMotionState = "idle" | "minimizing" | "minimized" | "closing" | "restoring";

let currentState: WindowMotionState = "idle";
let wasMinimized = false;
let pendingTimer: number | null = null;
let safetyTimer: number | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function clearTimers() {
  if (pendingTimer !== null) {
    window.clearTimeout(pendingTimer);
    pendingTimer = null;
  }
  if (safetyTimer !== null) {
    window.clearTimeout(safetyTimer);
    safetyTimer = null;
  }
}

function setState(next: WindowMotionState) {
  if (currentState === next) return;
  currentState = next;
  notify();
}

function shouldSkipMotion(): boolean {
  if (typeof document === "undefined") return true;
  const root = document.documentElement;
  if (root.dataset.fx === "lite" || root.dataset.reduceMotion === "true") {
    return true;
  }
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function finishNativeMinimize(win: ReturnType<typeof getCurrentWindow>): Promise<void> {
  return commands.windowFinishMinimize().catch(() => win.minimize());
}

export function subscribeWindowMotion(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWindowMotion(): WindowMotionState {
  return currentState;
}

/**
 * 鹰角风柔雾渐变虚化最小化：
 * 280ms 渐变虚化淡出 → 锁定在透明静息态防止还原第 0 帧闪屏 → 触发零 DWM 缩小的原生最小化。
 */
export function minimizeWindowWithMotion(): Promise<void> {
  if (currentState === "minimizing" || currentState === "minimized" || currentState === "closing") {
    return Promise.resolve();
  }
  const win = getCurrentWindow();
  clearTimers();
  if (shouldSkipMotion()) {
    wasMinimized = true;
    setState("idle");
    return finishNativeMinimize(win);
  }
  setState("minimizing");
  return new Promise((resolve, reject) => {
    pendingTimer = window.setTimeout(() => {
      pendingTimer = null;
      wasMinimized = true;
      setState("minimized");
      finishNativeMinimize(win).then(resolve, reject);
      // 兜底校验：若环境未真正最小化（如被系统取消），900ms 后自动还原防止停在透明态
      safetyTimer = window.setTimeout(() => {
        safetyTimer = null;
        if (currentState !== "minimized") return;
        win
          .isMinimized()
          .then((minimized) => {
            if (!minimized && currentState === "minimized") {
              triggerWindowRestore(true);
            }
          })
          .catch(() => {
            if (currentState === "minimized") {
              triggerWindowRestore(true);
            }
          });
      }, 900);
    }, 280);
  });
}

/** 240ms 柔雾渐变虚化淡出后关闭窗口（3A：直接退出 Lumi）。 */
export function closeWindowWithMotion(): Promise<void> {
  if (currentState === "closing") return Promise.resolve();
  const win = getCurrentWindow();
  clearTimers();
  if (shouldSkipMotion()) {
    return win.close();
  }
  setState("closing");
  return new Promise((resolve, reject) => {
    pendingTimer = window.setTimeout(() => {
      pendingTimer = null;
      win.close().then(resolve, reject);
    }, 240);
    safetyTimer = window.setTimeout(() => {
      safetyTimer = null;
      if (currentState === "closing") setState("idle");
    }, 420);
  });
}

/** 任务栏或托盘唤起窗口时，从透明虚化态 320ms 渐清晰绽放展开。 */
export function triggerWindowRestore(force = false): void {
  if (!force && !wasMinimized && currentState !== "minimized") return;
  wasMinimized = false;
  clearTimers();
  if (shouldSkipMotion()) {
    setState("idle");
    return;
  }
  setState("restoring");
  safetyTimer = window.setTimeout(() => {
    safetyTimer = null;
    if (currentState === "restoring") setState("idle");
  }, 330);
}
