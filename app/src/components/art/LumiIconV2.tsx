import type { ReactNode } from "react";

/*
 * 图标系统 v2 样张（3.4 阶段 4）：Minecraft 拟物 + 一颗「微光点」作签名，先画首页、实例库（翻开的书）、药水瓶三个，
 * 在开发版设计系统页里和旧图标并排看；风格定了再出全套、替换 LumiIcon。
 *
 * 像素对齐（docs/DESIGN.md 第 5 节「图标」）：
 * - 20 网格：线宽 2 个物理像素（--lumi-stroke-20），直线落在整数坐标上，一条线正好盖满两列像素；
 * - 16 网格：线宽 1 个物理像素（--lumi-stroke-16），直线落在 .5 坐标上，以 8 为中轴（32px 按钮的正中）；
 * - 两条平行线之间至少空 1 个像素，不糊成一块；曲线、斜线本来就要抗锯齿，不强求。
 * 部件（lumi-part-*）由图标动效导演按 lib/iconMotion/presets.ts 里的 `v2-<名字>` 播放，每个图标最多 3 个部件在动；
 * 平时看不见的部件（烟、喷出的那一团、正在翻的那一页）透明度是 0，只在动作里出现。
 * 实例库试过箱子（拟物感不够）、书架（太重），最后用用户自己的主意：从侧面看的翻开的书（V 字）。
 */

export type LumiIconV2Name = "home" | "library" | "lab";
export type LumiIconV2Size = 16 | 20;

export const LUMI_ICON_V2_NAMES: readonly LumiIconV2Name[] = ["home", "library", "lab"];

interface Shape {
  layers: (dot: ReactNode) => ReactNode;
  /** 微光点的圆心 */
  dot: [x: number, y: number];
}

/** 平时看不见、只在动作里冒出来的小团（烟、喷出的气） */
function Wisp({ part, cx, cy, r }: { part: string; cx: number; cy: number; r: number }) {
  return (
    <circle
      className={`lumi-part-${part}`}
      cx={cx}
      cy={cy}
      r={r}
      fill="currentColor"
      stroke="none"
      opacity="0"
    />
  );
}

const SHAPES: Record<LumiIconV2Size, Record<LumiIconV2Name, Shape>> = {
  20: {
    // 首页：方块小屋（人字屋顶 + 烟囱），窗里亮一颗微光点
    home: {
      layers: (dot) => (
        <>
          <g className="lumi-part-roof">
            <path d="M2 10 10 3l8 7" />
            <path d="M14 6.5v-3" />
          </g>
          <path d="M4 9v7a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V9" />
          <Wisp part="smoke" cx={14} cy={1.5} r={1.1} />
          {dot}
        </>
      ),
      dot: [10, 13],
    },
    // 实例库：从侧面看的一本翻开的书，从书脊那一点张开成 V 字，每边一条封面、一条书页；微光落在 V 的正中间。
    // 翻动的那一页平时看不见（和右边书页叠在一起），动作里绕书脊从右翻到左，扫过微光
    library: {
      layers: (dot) => (
        <>
          <path d="M10 14.5 2.5 8M10 14.5 4.5 5" />
          <path d="m10 14.5 7.5-6.5M10 14.5 15.5 5" />
          <path className="lumi-part-page" d="M10 14.5 15.5 5" opacity="0" />
          {dot}
        </>
      ),
      dot: [10, 9],
    },
    // 实验室：圆底长颈药水瓶，瓶里的气泡就是微光
    lab: {
      layers: (dot) => (
        <>
          <path d="M7 3h6" />
          <path d="M8 3v4.5a5 5 0 1 0 4 0V3" />
          <circle
            className="lumi-part-bubble"
            cx={12.25}
            cy={11}
            r={1}
            fill="currentColor"
            stroke="none"
          />
          <Wisp part="puff" cx={10} cy={0.5} r={1.5} />
          {dot}
        </>
      ),
      dot: [9, 13.75],
    },
  },
  16: {
    home: {
      layers: (dot) => (
        <>
          <g className="lumi-part-roof">
            <path d="M1.5 9 8 3l6.5 6" />
            <path d="M11.5 6V3.5" />
          </g>
          <path d="M3.5 7.5v5a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-5" />
          <Wisp part="smoke" cx={11.5} cy={1.6} r={0.85} />
          {dot}
        </>
      ),
      dot: [8, 10.5],
    },
    library: {
      layers: (dot) => (
        <>
          <path d="M8 12 2 6.5M8 12 3.5 4" />
          <path d="m8 12 6-5.5M8 12l4.5-8" />
          <path className="lumi-part-page" d="m8 12 4.5-8" opacity="0" />
          {dot}
        </>
      ),
      dot: [8, 6.75],
    },
    lab: {
      layers: (dot) => (
        <>
          <path d="M5.5 2.5h5" />
          <path d="M6.5 2.5V6a4 4 0 1 0 3 0V2.5" />
          <circle
            className="lumi-part-bubble"
            cx={9.75}
            cy={8.75}
            r={0.75}
            fill="currentColor"
            stroke="none"
          />
          <Wisp part="puff" cx={8} cy={0.6} r={1.1} />
          {dot}
        </>
      ),
      dot: [7.25, 10.75],
    },
  },
};

/**
 * v2 图标：20 网格给侧栏、标题栏、按钮主图标，16 网格给行内、列表、菜单。
 * 选中时微光点外面画两圈纯矢量光晕（不用 drop-shadow 滤镜，滤镜会让图标走位图缓存、发糊）。
 */
export function LumiIconV2({
  name,
  active = false,
  size = 16,
  className = "",
}: {
  name: LumiIconV2Name;
  active?: boolean;
  size?: LumiIconV2Size;
  className?: string;
}) {
  const shape = SHAPES[size][name];
  const r = size === 20 ? 1.5 : 1.15;
  const [cx, cy] = shape.dot;
  const dot = (
    <g className={`lumi-icon-dot ${active ? "text-accent" : ""}`} fill="currentColor" stroke="none">
      {active && (
        <>
          <circle cx={cx} cy={cy} r={r * 2.4} opacity="0.16" />
          <circle cx={cx} cy={cy} r={r * 1.65} opacity="0.3" />
        </>
      )}
      <circle cx={cx} cy={cy} r={r} />
    </g>
  );
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`lumi-icon lumi-kinetic-v2-${name} shrink-0 overflow-visible ${className}`}
      style={{ strokeWidth: `var(--lumi-stroke-${size}, ${size === 20 ? 2 : 1}px)` }}
    >
      {shape.layers(dot)}
      {/* 平时看不见；每次点击由导演放一圈涟漪出去 */}
      <circle
        className="lumi-icon-ripple"
        cx={size / 2}
        cy={size / 2}
        r={size * 0.46}
        style={{ strokeWidth: size / 16 }}
      />
    </svg>
  );
}
