// 图标动效导演（docs/DESIGN.md 第 6 节）：全局只装一次，用事件委托统一播放所有图标的动作。
//
// 鼠标划进一个能点的东西（按钮、链接、页签、菜单项……）：里面的图标先播入场（带过冲），
// 接着在停留期间播循环；移开时从「当前姿态」弹簧回位（不是从头跳回去）。按下时叠一个压扁回弹。
// 键盘聚焦（:focus-visible）和悬停一样。组件里不写任何图标 hover 动画，零 React 重渲染。
// 流畅模式、减少动效下什么都不播（只剩颜色变化）；游戏运行或窗口失焦时不播循环。
import { DEFAULT_PRESET, type IconClip, type IconPreset, presetFor } from "./presets";

/** 能触发图标动作的「宿主」 */
const HOST =
  'button, a[href], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], [data-icon-host]';
/** 宿主太大（整张卡片）时不让卡片里的图标一起动，除非显式标了 data-icon-host */
const MAX_HOST_WIDTH = 360;
const MAX_HOST_HEIGHT = 80;
/** 一个宿主里最多带动几个图标 */
const MAX_ICONS = 3;
const BACK_MS = 420;
const PRESS: IconClip = {
  keyframes: [
    { transform: "scale(1)" },
    { transform: "scale(0.86)" },
    { transform: "scale(1.05)" },
    { transform: "scale(1)" },
  ],
  duration: 260,
};

interface Running {
  enter?: Animation;
  loop?: Animation;
  back?: Animation;
}

const running = new Map<SVGElement, Running>();
const activeHosts = new Set<Element>();
let easingCache: { snap: string; silky: string } | null = null;

function easings() {
  if (!easingCache) {
    const style = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string) =>
      style.getPropertyValue(name).trim() || fallback;
    easingCache = {
      snap: read("--motion-spring-snap", "cubic-bezier(0.22, 1, 0.36, 1)"),
      silky: read("--motion-spring-silky", "cubic-bezier(0.22, 1, 0.36, 1)"),
    };
  }
  return easingCache;
}

function motionAllowed(): boolean {
  const ds = document.documentElement.dataset;
  if (ds.fx !== "rich" || ds.reduceMotion === "true") return false;
  return !matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function loopsAllowed(): boolean {
  return document.documentElement.dataset.lumiPaused !== "true";
}

function hostOf(node: EventTarget | null): Element | null {
  if (!(node instanceof Element)) return null;
  const host = node.closest(HOST);
  if (!host || host.closest("[data-icon-still]")) return null;
  if ((host as HTMLButtonElement).disabled || host.getAttribute("aria-disabled") === "true") {
    return null;
  }
  if (!host.hasAttribute("data-icon-host")) {
    const rect = host.getBoundingClientRect();
    if (rect.width > MAX_HOST_WIDTH || rect.height > MAX_HOST_HEIGHT) return null;
  }
  return host;
}

/** 宿主里「属于它自己」的图标（不算嵌在里面另一个可点元素里的） */
function iconsOf(host: Element): { svg: SVGElement; preset: IconPreset }[] {
  const out: { svg: SVGElement; preset: IconPreset }[] = [];
  for (const svg of host.querySelectorAll<SVGElement>("svg")) {
    if (out.length >= MAX_ICONS) break;
    if (svg.closest(HOST) !== host || svg.closest("[data-icon-still]")) continue;
    // 只认 lucide 和自绘图标；插画、头像里的 svg 不动
    const classes = svg.classList;
    const isIcon =
      classes.contains("lucide") || [...classes].some((c) => c.startsWith("lumi-kinetic-"));
    if (!isIcon) continue;
    const entry = presetFor(classes);
    if (entry === "none") continue;
    out.push({ svg, preset: entry ?? DEFAULT_PRESET });
  }
  return out;
}

function currentTransform(svg: SVGElement): string {
  const value = getComputedStyle(svg).transform;
  return value && value !== "none" ? value : "none";
}

function stop(svg: SVGElement): Running {
  const state = running.get(svg) ?? {};
  state.enter?.cancel();
  state.loop?.cancel();
  state.back?.cancel();
  return {};
}

function play(svg: SVGElement, preset: IconPreset) {
  // 从现在的样子起步（还在回位途中又划进来时不跳）
  const from = currentTransform(svg);
  stop(svg);
  const keyframes = preset.enter.keyframes.map((frame, index) =>
    index === 0 && from !== "none" && "transform" in frame ? { ...frame, transform: from } : frame,
  );
  const enter = svg.animate(keyframes, {
    duration: preset.enter.duration,
    easing: preset.enter.easing ?? easings().snap,
    fill: "forwards",
  });
  const state: Running = { enter };
  running.set(svg, state);
  enter.finished
    .then(() => {
      if (running.get(svg) !== state || !preset.loop || !loopsAllowed()) return;
      const host = svg.closest(HOST);
      if (!host || !activeHosts.has(host)) return;
      state.loop = svg.animate(preset.loop.keyframes, {
        duration: preset.loop.duration,
        easing: preset.loop.easing ?? "ease-in-out",
        iterations: Number.POSITIVE_INFINITY,
      });
    })
    .catch(() => undefined);
}

function settle(svg: SVGElement) {
  const state = running.get(svg);
  if (!state) return;
  const from = currentTransform(svg);
  const fromOpacity = getComputedStyle(svg).opacity;
  stop(svg);
  const back = svg.animate(
    [
      { transform: from, opacity: fromOpacity },
      { transform: "none", opacity: 1 },
    ],
    { duration: BACK_MS, easing: easings().silky },
  );
  const next: Running = { back };
  running.set(svg, next);
  back.finished
    .then(() => {
      if (running.get(svg) === next) running.delete(svg);
    })
    .catch(() => undefined);
}

function enterHost(host: Element) {
  if (activeHosts.has(host)) return;
  activeHosts.add(host);
  if (!motionAllowed()) return;
  for (const { svg, preset } of iconsOf(host)) play(svg, preset);
}

function leaveHost(host: Element) {
  if (!activeHosts.delete(host)) return;
  for (const svg of host.querySelectorAll<SVGElement>("svg")) {
    if (running.has(svg)) settle(svg);
  }
}

function press(host: Element) {
  if (!motionAllowed()) return;
  for (const { svg } of iconsOf(host)) {
    // composite: add —— 叠在入场 / 循环上面，不打断它们
    svg.animate(PRESS.keyframes, {
      duration: PRESS.duration,
      easing: easings().snap,
      composite: "add",
    });
  }
}

/** 装上导演；返回卸载函数（App 卸载时调用） */
export function installIconMotion(): () => void {
  const onOver = (event: PointerEvent) => {
    const host = hostOf(event.target);
    if (!host) return;
    if (event.relatedTarget instanceof Node && host.contains(event.relatedTarget)) return;
    enterHost(host);
  };
  const onOut = (event: PointerEvent) => {
    const target = event.target instanceof Element ? event.target.closest(HOST) : null;
    if (!target || !activeHosts.has(target)) return;
    if (event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return;
    // 键盘焦点还在上面时不回位
    if (target.matches(":focus-visible")) return;
    leaveHost(target);
  };
  const onFocusIn = (event: FocusEvent) => {
    const host = hostOf(event.target);
    if (host?.matches(":focus-visible")) enterHost(host);
  };
  const onFocusOut = (event: FocusEvent) => {
    const target = event.target instanceof Element ? event.target.closest(HOST) : null;
    if (target && activeHosts.has(target) && !target.matches(":hover")) leaveHost(target);
  };
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const host = hostOf(event.target);
    if (host) press(host);
  };
  // 宿主被拆掉（切页、关弹窗）时 pointerout 不会来：定期清掉已经不在页面上的
  const sweep = window.setInterval(() => {
    for (const host of activeHosts) {
      if (!host.isConnected) activeHosts.delete(host);
    }
    for (const [svg, state] of running) {
      if (!svg.isConnected) {
        state.enter?.cancel();
        state.loop?.cancel();
        state.back?.cancel();
        running.delete(svg);
      }
    }
  }, 2000);
  // 游戏开始运行 / 窗口失焦：停掉所有循环（回到静止姿态）
  const pauseWatcher = new MutationObserver(() => {
    if (loopsAllowed()) return;
    for (const [svg, state] of running) {
      if (state.loop) settle(svg);
    }
  });
  pauseWatcher.observe(document.documentElement, { attributeFilter: ["data-lumi-paused"] });

  document.addEventListener("pointerover", onOver, true);
  document.addEventListener("pointerout", onOut, true);
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("focusout", onFocusOut, true);
  document.addEventListener("pointerdown", onDown, true);
  return () => {
    document.removeEventListener("pointerover", onOver, true);
    document.removeEventListener("pointerout", onOut, true);
    document.removeEventListener("focusin", onFocusIn, true);
    document.removeEventListener("focusout", onFocusOut, true);
    document.removeEventListener("pointerdown", onDown, true);
    window.clearInterval(sweep);
    pauseWatcher.disconnect();
    for (const svg of running.keys()) stop(svg);
    running.clear();
    activeHosts.clear();
  };
}
