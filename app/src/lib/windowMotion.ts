import { getCurrentWindow } from "@tauri-apps/api/window";
import { commands } from "@/lib/bindings";
import { logError } from "@/lib/report";

export type WindowMotionState = "idle" | "minimizing" | "minimized" | "closing" | "restoring";

/**
 * 窗口的柔雾淡出 / 淡入（最小化、还原、关闭）。
 *
 * 每次过渡都从「现在看到的样子」接着动（读出当前的透明度、缩放、模糊），不从关键帧开头重播：
 * 还原播到一半又最小化、最小化淡出途中又点任务栏，都会从当前位置平滑转向，不跳帧、不卡住。
 * 剩下的路越短，用的时间越短。淡出途中再点一次任务栏 = 取消，原路淡回（和 Rust 端兜底的取消一致）。
 */

interface Visual {
  opacity: number;
  scale: number;
  blur: number;
}

const REST: Visual = { opacity: 1, scale: 1, blur: 0 };
const MINIMIZED: Visual = { opacity: 0, scale: 0.972, blur: 5.5 };
const CLOSED: Visual = { opacity: 0, scale: 0.976, blur: 4.5 };

const MINIMIZE_MS = 280;
const RESTORE_MS = 320;
const CLOSE_MS = 240;
/** 剩下的路再短也至少用这么久，避免一闪而过 */
const MIN_MS = 90;
const EASE_AWAY = "cubic-bezier(0.32, 0, 0.2, 1)";
const EASE_BACK = "cubic-bezier(0.16, 1, 0.3, 1)";

let currentState: WindowMotionState = "idle";
let wasMinimized = false;
let safetyTimer: number | null = null;
/** 每开始一次过渡加一；旧过渡的回调发现代号变了就什么都不做 */
let generation = 0;
let shell: HTMLElement | null = null;
let animation: Animation | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function clearSafety() {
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

/** 读出窗口外壳此刻的样子（动画进行中读到的就是动画当前帧） */
function readVisual(): Visual {
  if (!shell) return REST;
  const style = getComputedStyle(shell);
  const opacity = Number.parseFloat(style.opacity);
  const scale =
    style.transform && style.transform !== "none" ? new DOMMatrixReadOnly(style.transform).a : 1;
  const blur = /blur\(([\d.]+)px\)/.exec(style.filter)?.[1];
  return {
    opacity: Number.isFinite(opacity) ? opacity : 1,
    scale: Number.isFinite(scale) ? scale : 1,
    blur: blur ? Number.parseFloat(blur) : 0,
  };
}

function frame(v: Visual): Keyframe {
  // 窗口级过渡允许虚化：只在最小化 / 还原 / 关闭这一瞬间，整窗一层，不常驻 // ui-allow: runtime-blur
  return { opacity: v.opacity, transform: `scale(${v.scale})`, filter: `blur(${v.blur}px)` };
}

/** 从当前样子（或指定起点）动到目标；被新的过渡打断时返回 false */
function animateTo(
  target: Visual,
  fullMs: number,
  easing: string,
  fromOverride?: Visual,
): Promise<boolean> {
  if (!shell) return Promise.resolve(true);
  const from = fromOverride ?? readVisual();
  animation?.cancel();
  const distance = Math.min(1, Math.abs(target.opacity - from.opacity));
  const own = shell.animate([frame(from), frame(target)], {
    duration: Math.max(MIN_MS, Math.round(fullMs * distance)),
    easing,
    fill: "forwards",
  });
  animation = own;
  return own.finished.then(
    () => animation === own,
    () => false,
  );
}

/** 回到常态后去掉动画留下的样式（不留 transform / filter，免得多一层合成） */
function settleAtRest() {
  animation?.cancel();
  animation = null;
}

/** AppShell 把最外层的窗口外壳交给这里 */
export function attachWindowShell(element: HTMLElement | null): void {
  if (shell && shell !== element) settleAtRest();
  shell = element;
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
 * 柔雾淡出后最小化。`fromTaskbar`：任务栏点击来的请求——淡出途中再来一次就是「取消」，原路淡回。
 */
export function minimizeWindowWithMotion(fromTaskbar = false): Promise<void> {
  if (currentState === "minimizing" && fromTaskbar) {
    triggerWindowRestore(true);
    return Promise.resolve();
  }
  if (currentState === "minimizing" || currentState === "minimized" || currentState === "closing") {
    return Promise.resolve();
  }
  const win = getCurrentWindow();
  clearSafety();
  const own = ++generation;
  if (shouldSkipMotion()) {
    settleAtRest();
    wasMinimized = true;
    setState("idle");
    return finishNativeMinimize(win);
  }
  setState("minimizing");
  return animateTo(MINIMIZED, MINIMIZE_MS, EASE_AWAY).then((done) => {
    if (!done || own !== generation) return;
    wasMinimized = true;
    setState("minimized");
    // 兜底：系统没有真的最小化（被取消）时，900ms 后淡回来，不停在透明态
    safetyTimer = window.setTimeout(() => {
      safetyTimer = null;
      if (currentState !== "minimized" || own !== generation) return;
      win
        .isMinimized()
        .then((minimized) => {
          if (!minimized && currentState === "minimized") triggerWindowRestore(true);
        })
        .catch((error: unknown) => {
          logError(error, "检查窗口是否已最小化");
          if (currentState === "minimized") triggerWindowRestore(true);
        });
    }, 900);
    return finishNativeMinimize(win);
  });
}

/** 柔雾淡出后关闭窗口（直接退出 Lumi） */
export function closeWindowWithMotion(): Promise<void> {
  if (currentState === "closing") return Promise.resolve();
  const win = getCurrentWindow();
  clearSafety();
  const own = ++generation;
  if (shouldSkipMotion()) {
    return win.close();
  }
  setState("closing");
  safetyTimer = window.setTimeout(() => {
    safetyTimer = null;
    // 关闭被拦下（比如还有任务在跑、弹了确认）：淡回来
    if (currentState === "closing" && own === generation) triggerWindowRestore(true);
  }, CLOSE_MS + 420);
  return animateTo(CLOSED, CLOSE_MS, EASE_AWAY).then((done) => {
    if (!done || own !== generation) return;
    return win.close();
  });
}

/** 任务栏、托盘唤起窗口，或淡出被取消时：从当前样子柔雾渐清晰回来 */
export function triggerWindowRestore(force = false): void {
  const prevState = currentState;
  if (
    !force &&
    !wasMinimized &&
    prevState !== "minimized" &&
    prevState !== "minimizing" &&
    prevState !== "closing"
  ) {
    return;
  }
  wasMinimized = false;
  clearSafety();
  const own = ++generation;
  if (shouldSkipMotion()) {
    settleAtRest();
    setState("idle");
    return;
  }
  // 若窗口经由 Windows 11 任务栏直接最小化（未经过前端淡出），还原瞬间当前不透明度仍为 1；
  // 此时显式从 MINIMIZED 态起播柔雾渐入，确保每次任务栏唤起都有完整的鹰角风淡入动画。
  const currentVisual = readVisual();
  const fromOverride =
    prevState !== "minimizing" && prevState !== "closing" && currentVisual.opacity > 0.92
      ? MINIMIZED
      : undefined;
  setState("restoring");
  void animateTo(REST, RESTORE_MS, EASE_BACK, fromOverride).then((done) => {
    if (!done || own !== generation) return;
    settleAtRest();
    setState("idle");
  });
}
