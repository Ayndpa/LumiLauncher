// 图标动作表（docs/DESIGN.md 第 6 节「图标动效导演」）。
//
// 每个图标三段：入场（鼠标划进来那一下，有力、带过冲，≤ 600 毫秒）→ 停留循环（还停在上面时一直慢慢动）
// → 离开时由导演从当前姿态弹簧回位（不写在这里）。按下的「压扁回弹」所有图标共用。
// 只动整个图标（svg 本身）；图标内部部件的悬停姿态仍由 global.css 的 .lumi-part-* 负责，两者叠加。
// 循环的第一帧要等于入场的最后一帧，接上时才不跳。

export interface IconClip {
  keyframes: Keyframe[];
  duration: number;
  /** 不写时：入场用 snap 弹簧曲线，循环用 ease-in-out */
  easing?: string;
}

export interface IconPreset {
  enter: IconClip;
  loop?: IconClip;
}

/** `none`：保留组件自己的悬停样子（标题栏前进后退、窗口三键已经有 CSS 动作） */
export type IconPresetEntry = IconPreset | "none";

const t = (transform: string): Keyframe => ({ transform });
const seq = (...transforms: string[]) => transforms.map(t);

const lift = (px: number): IconPreset => ({
  enter: {
    keyframes: seq("none", `translateY(-${px}px) scale(1.06)`, "translateY(0.5px)", "none"),
    duration: 440,
  },
  loop: { keyframes: seq("none", "translateY(-1.5px)", "none"), duration: 1600 },
});

const wiggle = (deg: number, duration = 460): IconPreset => ({
  enter: {
    keyframes: seq(
      "none",
      `rotate(-${deg}deg)`,
      `rotate(${deg * 0.6}deg)`,
      `rotate(-${deg * 0.3}deg)`,
      "none",
    ),
    duration,
  },
});

const spin = (enterDeg: number, loopMs: number): IconPreset => ({
  enter: {
    keyframes: seq("rotate(0deg)", `rotate(${enterDeg + 12}deg)`, `rotate(${enterDeg}deg)`),
    duration: 440,
  },
  loop: {
    keyframes: seq(`rotate(${enterDeg}deg)`, `rotate(${enterDeg + 360}deg)`),
    duration: loopMs,
    easing: "linear",
  },
});

const nudge = (x: number, y: number): IconPreset => ({
  enter: { keyframes: seq("none", `translate(${x}px, ${y}px)`, "none"), duration: 320 },
  loop: {
    keyframes: seq("translate(0, 0)", `translate(${x}px, ${y}px)`, "translate(0, 0)"),
    duration: 1000,
  },
});

const pop: IconPreset = {
  enter: { keyframes: seq("scale(1)", "scale(1.14)", "scale(0.97)", "none"), duration: 320 },
};

/** 没登记的图标：轻轻弹一下，不循环（每个图标都有反应，但不吵） */
export const DEFAULT_PRESET: IconPreset = pop;

export const ICON_PRESETS: Record<string, IconPresetEntry> = {
  // ── 自绘图标（LumiIcon，类名 lumi-kinetic-<名字>）──
  home: {
    enter: {
      keyframes: seq(
        "none",
        "translateY(-3px) scale(1.08)",
        "translateY(0.5px) scale(0.98)",
        "none",
      ),
      duration: 460,
    },
    loop: { keyframes: seq("none", "translateY(-1.5px)", "none"), duration: 1600 },
  },
  library: {
    enter: {
      keyframes: seq(
        "rotate(0deg)",
        "rotate(-10deg) translateY(-1px)",
        "rotate(4deg)",
        "rotate(0deg)",
      ),
      duration: 480,
    },
    loop: {
      keyframes: seq(
        "rotate(0deg)",
        "rotate(-4deg)",
        "rotate(0deg)",
        "rotate(3deg)",
        "rotate(0deg)",
      ),
      duration: 2400,
    },
  },
  discover: {
    enter: {
      keyframes: seq(
        "rotate(0deg) scale(1)",
        "rotate(25deg) scale(1.1)",
        "rotate(-12deg)",
        "rotate(5deg)",
        "rotate(0deg)",
      ),
      duration: 560,
    },
    loop: {
      keyframes: seq("rotate(0deg)", "rotate(10deg)", "rotate(-6deg)", "rotate(0deg)"),
      duration: 3000,
    },
  },
  add: {
    enter: {
      keyframes: seq(
        "rotate(0deg) scale(1)",
        "rotate(105deg) scale(1.12)",
        "rotate(90deg) scale(1)",
      ),
      duration: 420,
    },
    loop: {
      keyframes: seq(
        "rotate(90deg) scale(1)",
        "rotate(90deg) scale(1.1)",
        "rotate(90deg) scale(1)",
      ),
      duration: 1400,
    },
  },
  play: {
    enter: { keyframes: seq("none", "translateX(2px) scale(1.1)", "none"), duration: 360 },
    loop: { keyframes: seq("scale(1)", "scale(1.08)", "scale(1)"), duration: 1200 },
  },
  settings: spin(60, 8000),
  search: {
    enter: {
      keyframes: seq("none", "rotate(-14deg) translateX(-1px)", "rotate(8deg)", "none"),
      duration: 440,
    },
    loop: {
      keyframes: seq(
        "translate(0, 0)",
        "translate(1px, -1px)",
        "translate(0, -1.5px)",
        "translate(-1px, -1px)",
        "translate(0, 0)",
      ),
      duration: 2000,
      easing: "linear",
    },
  },
  download: {
    enter: {
      keyframes: seq("none", "translateY(-2px)", "translateY(2.5px)", "none"),
      duration: 420,
    },
    loop: { keyframes: seq("translateY(0)", "translateY(2px)", "translateY(0)"), duration: 900 },
  },
  sun: spin(45, 10000),
  moon: {
    enter: {
      keyframes: seq("rotate(0deg)", "rotate(-20deg)", "rotate(8deg)", "rotate(-4deg)"),
      duration: 520,
    },
    loop: { keyframes: seq("rotate(-4deg)", "rotate(6deg)", "rotate(-4deg)"), duration: 2600 },
  },
  coffee: wiggle(8, 420),

  // ── lucide 图标（类名 lucide-<名字>）──
  // 标题栏前进后退、窗口三键已有 CSS 悬停动作：按类名或 data-icon-still 跳过，见 presetFor 和导演
  x: {
    enter: { keyframes: seq("rotate(0deg)", "rotate(100deg)", "rotate(90deg)"), duration: 360 },
  },
  "chevron-right": nudge(2, 0),
  "chevron-left": nudge(-2, 0),
  "chevron-down": nudge(0, 2),
  "chevron-up": nudge(0, -2),
  "arrow-right": nudge(2, 0),
  "arrow-up": nudge(0, -2),
  plus: {
    enter: {
      keyframes: seq(
        "rotate(0deg) scale(1)",
        "rotate(105deg) scale(1.12)",
        "rotate(90deg) scale(1)",
      ),
      duration: 420,
    },
    loop: {
      keyframes: seq(
        "rotate(90deg) scale(1)",
        "rotate(90deg) scale(1.1)",
        "rotate(90deg) scale(1)",
      ),
      duration: 1400,
    },
  },
  "trash-2": {
    enter: {
      keyframes: seq("none", "rotate(-10deg) translateY(-1px)", "rotate(6deg)", "none"),
      duration: 420,
    },
    loop: {
      keyframes: seq("rotate(0deg)", "rotate(-6deg)", "rotate(5deg)", "rotate(0deg)"),
      duration: 900,
    },
  },
  "refresh-cw": spin(180, 1600),
  "rotate-ccw": {
    enter: { keyframes: seq("rotate(0deg)", "rotate(-200deg)", "rotate(-180deg)"), duration: 520 },
    loop: {
      keyframes: seq("rotate(-180deg)", "rotate(-540deg)"),
      duration: 1600,
      easing: "linear",
    },
  },
  "undo-2": wiggle(14),
  heart: {
    enter: {
      keyframes: seq("scale(1)", "scale(1.25)", "scale(0.95)", "scale(1.08)", "scale(1)"),
      duration: 500,
    },
    loop: {
      keyframes: seq("scale(1)", "scale(1.15)", "scale(1)", "scale(1.1)", "scale(1)"),
      duration: 1100,
    },
  },
  copy: { enter: { keyframes: seq("none", "translate(1.5px, -1.5px)", "none"), duration: 360 } },
  "external-link": {
    enter: {
      keyframes: seq("none", "translate(2px, -2px)", "translate(0.5px, -0.5px)"),
      duration: 360,
    },
    loop: {
      keyframes: seq(
        "translate(0.5px, -0.5px)",
        "translate(2px, -2px)",
        "translate(0.5px, -0.5px)",
      ),
      duration: 1100,
    },
  },
  folder: lift(2),
  "folder-open": lift(2),
  "folder-plus": lift(2),
  "folder-minus": lift(2),
  lock: wiggle(12),
  "lock-keyhole": wiggle(12),
  unlock: wiggle(12),
  pin: {
    enter: {
      keyframes: seq(
        "none",
        "translateY(-3px) rotate(-18deg)",
        "translateY(1px) rotate(4deg)",
        "none",
      ),
      duration: 520,
    },
  },
  sparkles: {
    enter: {
      keyframes: seq(
        "rotate(0deg) scale(1)",
        "rotate(18deg) scale(1.18)",
        "rotate(-6deg) scale(0.98)",
        "none",
      ),
      duration: 520,
    },
    loop: {
      keyframes: seq("rotate(0deg) scale(1)", "rotate(8deg) scale(1.1)", "rotate(0deg) scale(1)"),
      duration: 1600,
    },
  },
  "wand-2": wiggle(16),
  check: { enter: { keyframes: seq("scale(0.7)", "scale(1.18)", "none"), duration: 360 } },
  "circle-check": { enter: { keyframes: seq("scale(0.7)", "scale(1.18)", "none"), duration: 360 } },
  "circle-check-big": {
    enter: { keyframes: seq("scale(0.7)", "scale(1.18)", "none"), duration: 360 },
  },
  palette: {
    enter: {
      keyframes: seq("rotate(0deg)", "rotate(-18deg)", "rotate(8deg)", "rotate(0deg)"),
      duration: 480,
    },
    loop: { keyframes: seq("rotate(0deg)", "rotate(-6deg)", "rotate(0deg)"), duration: 2200 },
  },
  newspaper: wiggle(8, 400),
  "scroll-text": wiggle(8, 400),
  "notebook-pen": wiggle(8, 400),
  pencil: wiggle(10, 400),
  globe: {
    enter: {
      keyframes: seq("rotate(0deg)", "rotate(-20deg)", "rotate(8deg)", "rotate(0deg)"),
      duration: 520,
    },
    loop: {
      keyframes: seq("rotate(0deg)", "rotate(10deg)", "rotate(-10deg)", "rotate(0deg)"),
      duration: 3200,
    },
  },
  languages: wiggle(10),
  server: {
    enter: { keyframes: seq("none", "translateY(-1.5px)", "none"), duration: 320 },
    loop: { keyframes: [{ opacity: 1 }, { opacity: 0.6 }, { opacity: 1 }], duration: 1400 },
  },
  "hard-drive": lift(1.5),
  wifi: {
    enter: { keyframes: seq("none", "scale(1.1)", "none"), duration: 320 },
    loop: { keyframes: [{ opacity: 1 }, { opacity: 0.55 }, { opacity: 1 }], duration: 1400 },
  },
  shirt: wiggle(10),
  "gamepad-2": {
    enter: {
      keyframes: seq("none", "rotate(-10deg) scale(1.08)", "rotate(6deg)", "none"),
      duration: 420,
    },
    loop: {
      keyframes: seq("rotate(0deg)", "rotate(-4deg)", "rotate(4deg)", "rotate(0deg)"),
      duration: 1200,
    },
  },
  "sliders-horizontal": {
    enter: {
      keyframes: seq("none", "translateX(1.5px)", "translateX(-1px)", "none"),
      duration: 420,
    },
  },
  layers: lift(2.5),
  boxes: lift(2.5),
  box: lift(2.5),
  package: lift(2.5),
  archive: lift(2),
  images: { enter: { keyframes: seq("none", "rotate(-6deg) scale(1.08)", "none"), duration: 400 } },
  image: { enter: { keyframes: seq("none", "rotate(-6deg) scale(1.08)", "none"), duration: 400 } },
  "bar-chart-3": {
    enter: { keyframes: seq("none", "scaleY(1.15) translateY(-1px)", "none"), duration: 400 },
  },
  "chart-column": {
    enter: { keyframes: seq("none", "scaleY(1.15) translateY(-1px)", "none"), duration: 400 },
  },
  "link-2": wiggle(18, 420),
  unlink: wiggle(18, 420),
  "log-in": nudge(2, 0),
  "user-round": lift(1.5),
  "more-horizontal": { enter: { keyframes: seq("none", "scale(1.15)", "none"), duration: 300 } },
  "more-vertical": { enter: { keyframes: seq("none", "scale(1.15)", "none"), duration: 300 } },
  "list-todo": wiggle(6, 380),
  "file-down": {
    enter: { keyframes: seq("none", "translateY(-2px)", "translateY(2px)", "none"), duration: 420 },
    loop: { keyframes: seq("translateY(0)", "translateY(1.5px)", "translateY(0)"), duration: 900 },
  },
  upload: {
    enter: {
      keyframes: seq("none", "translateY(2px)", "translateY(-2.5px)", "none"),
      duration: 420,
    },
    loop: { keyframes: seq("translateY(0)", "translateY(-2px)", "translateY(0)"), duration: 900 },
  },
};

/** 自绘图标的全部名字（单测检查每个都登记了动作） */
export const LUMI_ICON_NAMES = [
  "home",
  "library",
  "discover",
  "add",
  "play",
  "settings",
  "search",
  "download",
  "sun",
  "moon",
  "coffee",
] as const;

/**
 * 从图标的类名认出它是谁：自绘图标看 `lumi-kinetic-<名字>`，lucide 看 `lucide-<名字>`。
 * 标题栏前进后退（lumi-icon-back / forward）、窗口三键（lumi-icon-min / close、窗口里的 square）用自己的 CSS，返回 none。
 */
export function presetFor(classList: Iterable<string>): IconPresetEntry {
  let lumi: string | null = null;
  let lucide: string | null = null;
  let chrome: "titlebar" | "window" | null = null;
  for (const cls of classList) {
    if (cls.startsWith("lumi-kinetic-")) lumi = cls.slice("lumi-kinetic-".length);
    else if (cls.startsWith("lucide-")) lucide = cls.slice("lucide-".length);
    else if (cls === "lumi-icon-back" || cls === "lumi-icon-forward") chrome = "titlebar";
    else if (cls === "lumi-icon-min" || cls === "lumi-icon-close" || cls === "lumi-icon-max")
      chrome = "window";
  }
  if (chrome) return "none";
  if (lumi && ICON_PRESETS[lumi]) return ICON_PRESETS[lumi] ?? DEFAULT_PRESET;
  if (lucide && ICON_PRESETS[lucide]) return ICON_PRESETS[lucide] ?? DEFAULT_PRESET;
  return DEFAULT_PRESET;
}
