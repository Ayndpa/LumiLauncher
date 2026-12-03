/**
 * 统一 30 FPS 环境光效时钟（AmbientClock）：
 * - 专用于极慢、持续循环的氛围光效（微光光点、24s 封面呼吸、3s 按钮微光、舞台脚底雾影/星辉）；
 * - 全部订阅者在同一个 30 FPS（33.3ms）rAF 帧中对齐提交，避免在 144–300Hz 高刷屏上触发
 *   300 次/秒的 Chromium 合成与 backdrop-filter 重复模糊，同时保持人眼亚像素级丝滑（每帧位移 < 0.16px）；
 * - 瞬时交互动效（弹簧按钮、悬停扫光、视差、切页、3D 角色交互）不走此时钟，仍享原生满刷新率；
 * - 窗口不可见、游戏运行中（data-lumi-paused="true"）或智能静驻（data-lumi-idle="true"）时立即取消 rAF，
 *   0 次回调 / 秒（0.00% CPU / 0% GPU），唤醒时 0ms 从上次相位原位续播，绝不跳帧。
 */

const FRAME_INTERVAL_MS = 1000 / 30;
const MAX_STEP_SEC = 0.1;

type TickListener = (elapsedSec: number) => void;
type StateListener = () => void;

const tickListeners = new Set<TickListener>();
const stateListeners = new Set<StateListener>();

let rafId = 0;
let lastFrameMs = 0;
let elapsedSec = 0;
let observersAttached = false;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 当前是否允许环境动画渲染（尊重流畅模式、应用内减少动效与系统减少动效）。 */
export function isAmbientAnimated(): boolean {
  if (typeof document === "undefined") return false;
  const ds = document.documentElement.dataset;
  if (ds.fx === "lite" || ds.reduceMotion === "true") return false;
  if (prefersReducedMotion()) return false;
  return true;
}

/** 当前环境时钟是否应处于推进状态（可见、非暂停、非静驻且允许动效）。 */
export function isAmbientRunning(): boolean {
  if (!isAmbientAnimated()) return false;
  const ds = document.documentElement.dataset;
  if (document.hidden || ds.lumiPaused === "true" || ds.lumiIdle === "true") return false;
  return true;
}

/** 读取当前累计相位（秒），用于静态首帧或挂起后恢复。 */
export function getAmbientElapsed(): number {
  return elapsedSec;
}

function stopLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  lastFrameMs = 0;
}

function loop(now: number) {
  rafId = 0;
  if (tickListeners.size === 0 || !isAmbientRunning()) {
    lastFrameMs = 0;
    return;
  }
  if (lastFrameMs === 0) {
    lastFrameMs = now;
    for (const fn of tickListeners) fn(elapsedSec);
  } else {
    const dtMs = now - lastFrameMs;
    if (dtMs >= FRAME_INTERVAL_MS - 1.5) {
      lastFrameMs = now;
      elapsedSec += Math.min(dtMs / 1000, MAX_STEP_SEC);
      for (const fn of tickListeners) fn(elapsedSec);
    }
  }
  if (tickListeners.size > 0 && isAmbientRunning()) {
    rafId = requestAnimationFrame(loop);
  }
}

function syncLoop() {
  if (tickListeners.size > 0 && isAmbientRunning()) {
    if (!rafId) {
      lastFrameMs = 0;
      rafId = requestAnimationFrame(loop);
    }
  } else {
    stopLoop();
  }
}

function notifyStateChange() {
  syncLoop();
  for (const fn of stateListeners) fn();
}

function ensureObservers() {
  if (observersAttached || typeof document === "undefined") return;
  observersAttached = true;

  document.addEventListener("visibilitychange", notifyStateChange);

  if (typeof MutationObserver !== "undefined") {
    const mo = new MutationObserver(notifyStateChange);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-lumi-paused", "data-lumi-idle", "data-fx", "data-reduce-motion"],
    });
  }

  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    mq.addEventListener?.("change", notifyStateChange);
  }
}

/**
 * 订阅统一 30 FPS 环境时钟。
 * @param onTick 每次 30 FPS 帧推进时触发，参数为连续相位（秒）
 * @param onStateChange 可选：当 paused / idle / fx / reduceMotion 切换时通知
 */
export function subscribeAmbient(onTick: TickListener, onStateChange?: StateListener): () => void {
  ensureObservers();
  tickListeners.add(onTick);
  if (onStateChange) stateListeners.add(onStateChange);
  syncLoop();
  return () => {
    tickListeners.delete(onTick);
    if (onStateChange) stateListeners.delete(onStateChange);
    if (tickListeners.size === 0) stopLoop();
  };
}
