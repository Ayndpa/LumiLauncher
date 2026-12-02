import { getCurrentWindow } from "@tauri-apps/api/window";
import { commands } from "@/lib/bindings";
import { logError } from "@/lib/report";

export type WindowMotionState = "idle" | "minimizing" | "minimized" | "closing" | "restoring";

/**
 * 窗口纯粹原位渐隐 / 渐入（最小化、还原、关闭）。
 *
 * 只驱动整窗 GPU 合成层不透明度（opacity: 1 ↔ 0），零位移、零缩放、零模糊，稳锁高刷 120Hz+：
 * - 每次过渡都从当前实时透明度平滑接续，淡出途中取消或再点任务栏会原路柔和淡回；
 * - 已经处于还原淡入途中时忽略重复到达的系统恢复/聚焦事件，绝不中途打断重播；
 * - 收到系统直接最小化通知（如 Win11 任务栏左键）时立即静默置透明，确保下次还原第 0 帧零闪屏。
 */

const MINIMIZE_MS = 220;
const RESTORE_MS = 260;
const CLOSE_MS = 190;
/** 剩下的路再短也至少用这么久，避免一闪而过 */
const MIN_MS = 70;
const EASE_AWAY = "cubic-bezier(0.4, 0, 0.2, 1)";
const EASE_BACK = "cubic-bezier(0.22, 1, 0.36, 1)";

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
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function finishNativeMinimize(win: ReturnType<typeof getCurrentWindow>): Promise<void> {
  return commands.windowFinishMinimize().catch(() => win.minimize());
}

/** 读出窗口外壳此刻的不透明度（动画进行中读到的就是当前帧） */
function readOpacity(): number {
  if (!shell) return 1;
  const inline = shell.style.opacity;
  if (inline !== "") {
    const parsed = Number.parseFloat(inline);
    if (Number.isFinite(parsed)) return Math.min(1, Math.max(0, parsed));
  }
  const opacity = Number.parseFloat(getComputedStyle(shell).opacity);
  return Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
}

/** 从当前（或指定）不透明度平滑过渡到目标；被新过渡打断时返回 false */
function animateOpacity(
  targetOpacity: number,
  fullMs: number,
  easing: string,
  fromOverride?: number,
): Promise<boolean> {
  if (!shell) return Promise.resolve(true);
  const from = fromOverride ?? readOpacity();
  animation?.cancel();
  animation = null;
  // 清除静默透明内联样式，由 WAAPI 从第 0 帧无缝接管
  if (shell.style.opacity !== "") {
    shell.style.opacity = "";
  }
  const distance = Math.min(1, Math.abs(targetOpacity - from));
  const own = shell.animate([{ opacity: from }, { opacity: targetOpacity }], {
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

/** 回到常态后去掉动画与内联透明样式，不留多余合成状态 */
function settleAtRest() {
  animation?.cancel();
  animation = null;
  if (shell && shell.style.opacity !== "") {
    shell.style.opacity = "";
  }
}

/** 兜底：若系统未真正进入最小化（或状态已恢复），900ms 后自动淡回，绝不停在透明态 */
function armMinimizedSafety(win: ReturnType<typeof getCurrentWindow>, own: number) {
  safetyTimer = window.setTimeout(() => {
    safetyTimer = null;
    if (currentState !== "minimized" || own !== generation) return;
    win
      .isMinimized()
      .then((minimized) => {
        if (!minimized && currentState === "minimized" && own === generation) {
          triggerWindowRestore(true);
        }
      })
      .catch((error: unknown) => {
        logError(error, "检查窗口是否已最小化");
        if (currentState === "minimized" && own === generation) {
          triggerWindowRestore(true);
        }
      });
  }, 900);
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
 * 纯原位渐隐淡出后最小化。`fromTaskbar`：系统命令触发的请求——淡出途中再来一次即取消并原路淡回。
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
  return animateOpacity(0, MINIMIZE_MS, EASE_AWAY).then((done) => {
    if (!done || own !== generation) return;
    wasMinimized = true;
    setState("minimized");
    armMinimizedSafety(win, own);
    return finishNativeMinimize(win);
  });
}

/**
 * 窗口经由系统直接最小化（如 Win11 任务栏左键直接触发 `ShowWindowAsync`）时调用：
 * 立即将静息画布预置为透明，避免下次唤起首帧先闪出 100% 不透明画面再跳回 0 渐入。
 */
export function markWindowMinimizedSilently(): void {
  if (currentState === "minimizing" || currentState === "minimized" || currentState === "closing") {
    return;
  }
  clearSafety();
  const own = ++generation;
  if (shouldSkipMotion()) {
    settleAtRest();
    wasMinimized = true;
    setState("idle");
    return;
  }
  animation?.cancel();
  animation = null;
  if (shell) {
    shell.style.opacity = "0";
  }
  wasMinimized = true;
  setState("minimized");
  armMinimizedSafety(getCurrentWindow(), own);
}

/** 纯原位渐隐淡出后关闭窗口（直接退出 Lumi） */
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
  return animateOpacity(0, CLOSE_MS, EASE_AWAY).then((done) => {
    if (!done || own !== generation) return;
    return win.close();
  });
}

/** 任务栏、托盘唤起窗口，或淡出被取消时：从当前不透明度纯粹渐入回 1 */
export function triggerWindowRestore(force = false): void {
  const prevState = currentState;
  // 已在渐入途中时直接放行，绝不被紧随其后的重复系统事件打断重播
  if (prevState === "restoring") return;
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
  const currentOpacity = readOpacity();
  const fromOverride =
    prevState === "minimized"
      ? 0
      : prevState !== "minimizing" && prevState !== "closing" && currentOpacity > 0.92
        ? 0
        : currentOpacity;
  setState("restoring");
  void animateOpacity(1, RESTORE_MS, EASE_BACK, fromOverride).then((done) => {
    if (!done || own !== generation) return;
    settleAtRest();
    setState("idle");
  });
}
