import type { ReactNode } from "react";

export type LumiIconName =
  | "home"
  | "library"
  | "discover"
  | "add"
  | "play"
  | "settings"
  | "search"
  | "download"
  | "sun"
  | "moon"
  | "coffee"
  | "palette";

/** 画在哪个网格上：20 给侧栏、大号开始游戏；16 给标题栏、设置、命令面板这些工具栏位置 */
export type LumiIconSize = 16 | 20;

interface Shape {
  /** 各部件（类名 lumi-part-*，图标动效导演按它们分别动）；`dot` 是要放进去的小光点 */
  layers: (dot: ReactNode) => ReactNode;
  dot?: [x: number, y: number];
}

/*
 * 像素对齐（docs/DESIGN.md 第 5 节「图标」）：
 * - 20 网格：线宽 2 个物理像素，直线落在整数坐标上（一条线正好盖满两列像素）；
 * - 16 网格：线宽 1 个物理像素，直线落在 .5 坐标上（正好盖满一列像素）；
 * 线宽由 --lumi-stroke-20 / --lumi-stroke-16 按屏幕和界面缩放换算（lib/iconStroke.ts），
 * 125%、150% 这类缩放下也落在整数个物理像素上。曲线、斜线本来就要抗锯齿，不强求。
 */
const SHAPES_20: Partial<Record<LumiIconName, Shape>> = {
  home: {
    layers: (dot) => (
      <g className="lumi-part-house">
        <g className="lumi-part-roof">
          <path d="M4 15v-5a6 6 0 0 1 12 0v5" />
        </g>
        <path className="lumi-part-base" d="M4 15a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1" />
        {dot}
      </g>
    ),
    dot: [10, 11],
  },
  library: {
    layers: (dot) => (
      <>
        <g className="lumi-part-back">
          <path d="M6 6H4a1 1 0 0 0-1 1v9" />
        </g>
        <g className="lumi-part-front">
          <path d="M10 3h5a2 2 0 0 1 2 2v11a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V6a3 3 0 0 1 3-3Z" />
          {dot}
        </g>
      </>
    ),
    dot: [13, 7],
  },
  discover: {
    layers: (dot) => (
      <>
        <g className="lumi-part-star">
          <path d="M10 3c.8 3.9 3.1 6.2 7 7-3.9.8-6.2 3.1-7 7-.8-3.9-3.1-6.2-7-7 3.9-.8 6.2-3.1 7-7Z" />
        </g>
        <g
          className="lumi-part-companion"
          style={{ strokeWidth: "calc(var(--lumi-stroke-20, 2px) * 0.75)" }}
        >
          <path d="M16 2.4Q16 4 17.6 4Q16 4 16 5.6Q16 4 14.4 4Q16 4 16 2.4Z" />
        </g>
        {dot}
      </>
    ),
    dot: [10, 10],
  },
  add: {
    layers: (dot) => (
      <>
        <g className="lumi-part-cross">
          <path className="lumi-part-arm-n" d="M10 3v4" />
          <path className="lumi-part-arm-s" d="M10 13v4" />
          <path className="lumi-part-arm-w" d="M3 10h4" />
          <path className="lumi-part-arm-e" d="M13 10h4" />
        </g>
        {dot}
      </>
    ),
    dot: [10, 10],
  },
  play: {
    layers: () => (
      <g className="lumi-part-primary">
        <path d="M6 4.8v10.4a1 1 0 0 0 1.5.9l8.2-5.2a1 1 0 0 0 0-1.8L7.5 3.9A1 1 0 0 0 6 4.8Z" />
      </g>
    ),
  },
};

const SHAPES_16: Record<LumiIconName, Shape> = {
  home: {
    layers: (dot) => (
      <g className="lumi-part-house">
        <g className="lumi-part-roof">
          <path d="M3.5 12.5V8a4.5 4.5 0 0 1 9 0v4.5" />
        </g>
        <path className="lumi-part-base" d="M3.5 12.5a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1" />
        {dot}
      </g>
    ),
    dot: [8, 9],
  },
  library: {
    layers: (dot) => (
      <>
        <g className="lumi-part-back">
          <path d="M4.5 5.5h-1a1 1 0 0 0-1 1v6" />
        </g>
        <g className="lumi-part-front">
          <path d="M8.5 2.5H12A1.5 1.5 0 0 1 13.5 4v8.5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-8a2 2 0 0 1 2-2Z" />
          {dot}
        </g>
      </>
    ),
    dot: [10.5, 5.5],
  },
  discover: {
    layers: (dot) => (
      <>
        <g className="lumi-part-star">
          <path d="M8 2c.7 3.3 2.7 5.3 6 6-3.3.7-5.3 2.7-6 6-.7-3.3-2.7-5.3-6-6 3.3-.7 5.3-2.7 6-6Z" />
        </g>
        <g className="lumi-part-companion">
          <path d="M13 1.8Q13 3 14.2 3Q13 3 13 4.2Q13 3 11.8 3Q13 3 13 1.8Z" />
        </g>
        {dot}
      </>
    ),
    dot: [8, 8],
  },
  add: {
    layers: (dot) => (
      <>
        <g className="lumi-part-cross">
          <path className="lumi-part-arm-n" d="M8.5 2.5V6" />
          <path className="lumi-part-arm-s" d="M8.5 11v3.5" />
          <path className="lumi-part-arm-w" d="M2.5 8.5H6" />
          <path className="lumi-part-arm-e" d="M11 8.5h3.5" />
        </g>
        {dot}
      </>
    ),
    dot: [8.5, 8.5],
  },
  play: {
    layers: () => (
      <g className="lumi-part-primary">
        <path d="M4.5 3.8v8.4a.8.8 0 0 0 1.2.7l6.6-4.2a.8.8 0 0 0 0-1.4L5.7 3.1a.8.8 0 0 0-1.2.7Z" />
      </g>
    ),
  },
  settings: {
    layers: () => (
      <>
        {/* 8 个齿的齿轮轮廓；正上下左右四个齿的平顶落在 .5 坐标上 */}
        <g className="lumi-part-gear">
          <path d="M7.29 4.27 L7.46 2.5 L9.54 2.5 L9.71 4.27 L10.63 4.65 L11.94 3.59 L13.41 5.06 L12.35 6.37 L12.73 7.29 L14.5 7.46 L14.5 9.54 L12.73 9.71 L12.35 10.63 L13.41 11.94 L11.94 13.41 L10.63 12.35 L9.71 12.73 L9.54 14.5 L7.46 14.5 L7.29 12.73 L6.37 12.35 L5.06 13.41 L3.59 11.94 L4.65 10.63 L4.27 9.71 L2.5 9.54 L2.5 7.46 L4.27 7.29 L4.65 6.37 L3.59 5.06 L5.06 3.59 L6.37 4.65Z" />
        </g>
        <circle className="lumi-part-hub" cx="8.5" cy="8.5" r="1.75" />
      </>
    ),
  },
  search: {
    layers: () => (
      <>
        <g className="lumi-part-lens">
          <circle cx="7" cy="7" r="4.5" />
          <path d="m10.5 10.5 3.5 3.5" />
        </g>
        <path className="lumi-part-glint" d="M5 7a2 2 0 0 1 2-2" />
      </>
    ),
  },
  download: {
    layers: () => (
      <>
        <g className="lumi-part-arrow">
          <path d="M8.5 2.5v8M5.5 7.5l3 3 3-3" />
        </g>
        <path className="lumi-part-tray" d="M2.5 10.5v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2" />
      </>
    ),
  },
  sun: {
    layers: () => (
      <>
        <circle className="lumi-part-core" cx="8.5" cy="8.5" r="2.75" />
        <g className="lumi-part-rays">
          <path d="M8.5 1.5V3M8.5 14v1.5M1.5 8.5H3M14 8.5h1.5M3.55 3.55l1.06 1.06M12.39 12.39l1.06 1.06M3.55 13.45l1.06-1.06M12.39 4.61l1.06-1.06" />
        </g>
      </>
    ),
  },
  moon: {
    layers: () => (
      <>
        <g className="lumi-part-crescent">
          <path d="M8 2a4 4 0 0 0 6 6 6 6 0 1 1-6-6Z" />
        </g>
        <g className="lumi-part-companion">
          <path d="M12.5 2Q12.5 3.3 13.8 3.3Q12.5 3.3 12.5 4.6Q12.5 3.3 11.2 3.3Q12.5 3.3 12.5 2Z" />
        </g>
      </>
    ),
  },
  palette: {
    layers: () => (
      <>
        <g className="lumi-part-board">
          <path d="M8 2.5a5.5 5.5 0 0 0 0 11c.8 0 1.2-.6 1-1.3l-.2-.5c-.3-.8.3-1.7 1.1-1.7h1.2a2.4 2.4 0 0 0 2.4-2.4C13.5 4.8 11 2.5 8 2.5Z" />
        </g>
        <g className="lumi-part-paints" fill="currentColor" stroke="none">
          <circle className="lumi-part-paint-1" cx="5.5" cy="7.5" r="1" />
          <circle className="lumi-part-paint-2" cx="7.5" cy="5" r="1" />
          <circle className="lumi-part-paint-3" cx="10.5" cy="5.5" r="1" />
        </g>
      </>
    ),
  },
  coffee: {
    layers: () => (
      <>
        <g className="lumi-part-cup">
          <path d="M2.5 6.5h8V10a3 3 0 0 1-3 3h-2a3 3 0 0 1-3-3Z" />
          <path d="M10.5 7.5h1a2 2 0 0 1 0 4h-1" />
        </g>
        <path className="lumi-part-steam-1" d="M4.5 4.5c-.5-.5-.5-1 0-1.5s.5-1 0-1.5" />
        <path className="lumi-part-steam-2" d="M6.5 4.5c-.5-.5-.5-1 0-1.5s.5-1 0-1.5" />
        <path className="lumi-part-steam-3" d="M8.5 4.5c-.5-.5-.5-1 0-1.5s.5-1 0-1.5" />
      </>
    ),
  },
};

/** 这个图标有没有 20 网格的版本（没有就画 16 网格版） */
export function hasGrid20(name: LumiIconName): boolean {
  return SHAPES_20[name] !== undefined;
}

/**
 * 微光的常用入口图标：按 20 / 16 像素网格分别画，线条对齐像素，静止时是锐利的矢量。
 * 每个图标拆成可独立动画的部件（lumi-part-*），动作写在 lib/iconMotion/presets.ts，由导演统一播放。
 * 选中时小光点外面画两圈纯矢量光晕（不用 drop-shadow 滤镜，滤镜会让图标走位图缓存、发糊）。
 */
export function LumiIcon({
  name,
  active = false,
  size = 16,
  className = "",
}: {
  name: LumiIconName;
  active?: boolean;
  size?: LumiIconSize;
  className?: string;
}) {
  const grid: LumiIconSize = size === 20 && SHAPES_20[name] ? 20 : 16;
  const shape = (grid === 20 ? SHAPES_20[name] : undefined) ?? SHAPES_16[name];
  const r = grid === 20 ? 1.5 : 1.15;
  const dot = shape.dot ? (
    <g className={`lumi-icon-dot ${active ? "text-accent" : ""}`} fill="currentColor" stroke="none">
      {active && (
        <>
          <circle cx={shape.dot[0]} cy={shape.dot[1]} r={r * 2.4} opacity="0.16" />
          <circle cx={shape.dot[0]} cy={shape.dot[1]} r={r * 1.65} opacity="0.3" />
        </>
      )}
      <circle cx={shape.dot[0]} cy={shape.dot[1]} r={r} />
    </g>
  ) : null;
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox={`0 0 ${grid} ${grid}`}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`lumi-icon lumi-kinetic-${name} shrink-0 overflow-visible ${className}`}
      style={{ strokeWidth: `var(--lumi-stroke-${grid}, ${grid === 20 ? 2 : 1}px)` }}
    >
      {shape.layers(dot)}
      {/* 平时看不见；每次点击由导演放一圈涟漪出去 */}
      <circle
        className="lumi-icon-ripple"
        cx={grid / 2}
        cy={grid / 2}
        r={grid * 0.46}
        style={{ strokeWidth: grid / 16 }}
      />
    </svg>
  );
}
