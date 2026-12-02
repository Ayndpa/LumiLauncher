let cachedReduceMotion = false;
let subscribed = false;

function ensureSubscribed() {
  if (subscribed || typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return;
  }
  subscribed = true;
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  cachedReduceMotion = mq.matches;
  const onChange = (event: MediaQueryListEvent) => {
    cachedReduceMotion = event.matches;
  };
  mq.addEventListener("change", onChange);
}

/** 缓存系统 prefers-reduced-motion 结果，避免 60/120fps 动画循环每帧调用 matchMedia()。 */
export function prefersReducedMotion(): boolean {
  ensureSubscribed();
  return cachedReduceMotion;
}
