/*
 * Copyright (C) 2026 kokoa-77. All Rights Reserved.
 * Original Lumi cover emblems and artwork — excluded from GPL-3.0-only (see LICENSE §B and TRADEMARK.md).
 */
import { useId } from "react";
import type { InstanceSummary } from "@/lib/bindings";

export type CoverPaletteId =
  | "dusk"
  | "meadow"
  | "amber"
  | "amethyst"
  | "sakura"
  | "ocean"
  | "ember"
  | "frost";

export type CoverEmblemId =
  | "coffee"
  | "potion"
  | "honey"
  | "disc"
  | "grass"
  | "campfire"
  | "chest"
  | "lantern"
  | "compass"
  | "crystal"
  | "anvil"
  | "scroll"
  | "book"
  | "portal"
  | "sword"
  | "ender"
  | "redstone"
  | "cake"
  | "clock"
  | "axolotl";

export interface CoverPalette {
  id: CoverPaletteId;
  hue: number;
  chroma: number;
  /** 深底色（左上） */
  deep: string;
  /** 中景底色（右下） */
  mid: string;
  /** 微光高光色 */
  glow: string;
  /** 徽章亮面色 */
  accent: string;
}

export const COVER_PALETTES: readonly [CoverPalette, ...CoverPalette[]] = [
  {
    id: "dusk",
    hue: 238,
    chroma: 0.12,
    deep: "oklch(0.19 0.036 252)",
    mid: "oklch(0.29 0.068 238)",
    glow: "oklch(0.72 0.14 238)",
    accent: "oklch(0.86 0.08 238)",
  },
  {
    id: "meadow",
    hue: 155,
    chroma: 0.11,
    deep: "oklch(0.19 0.032 162)",
    mid: "oklch(0.29 0.064 155)",
    glow: "oklch(0.75 0.14 155)",
    accent: "oklch(0.88 0.08 155)",
  },
  {
    id: "amber",
    hue: 74,
    chroma: 0.12,
    deep: "oklch(0.2 0.028 62)",
    mid: "oklch(0.31 0.062 72)",
    glow: "oklch(0.79 0.14 78)",
    accent: "oklch(0.9 0.08 82)",
  },
  {
    id: "amethyst",
    hue: 294,
    chroma: 0.13,
    deep: "oklch(0.19 0.038 286)",
    mid: "oklch(0.29 0.072 294)",
    glow: "oklch(0.73 0.15 294)",
    accent: "oklch(0.88 0.08 294)",
  },
  {
    id: "sakura",
    hue: 350,
    chroma: 0.11,
    deep: "oklch(0.2 0.034 344)",
    mid: "oklch(0.31 0.066 350)",
    glow: "oklch(0.76 0.14 350)",
    accent: "oklch(0.9 0.07 350)",
  },
  {
    id: "ocean",
    hue: 200,
    chroma: 0.12,
    deep: "oklch(0.19 0.035 212)",
    mid: "oklch(0.3 0.068 200)",
    glow: "oklch(0.75 0.13 200)",
    accent: "oklch(0.88 0.07 200)",
  },
  {
    id: "ember",
    hue: 32,
    chroma: 0.13,
    deep: "oklch(0.2 0.034 24)",
    mid: "oklch(0.31 0.07 32)",
    glow: "oklch(0.75 0.15 38)",
    accent: "oklch(0.88 0.08 42)",
  },
  {
    id: "frost",
    hue: 218,
    chroma: 0.08,
    deep: "oklch(0.2 0.024 232)",
    mid: "oklch(0.31 0.044 218)",
    glow: "oklch(0.78 0.08 218)",
    accent: "oklch(0.9 0.04 218)",
  },
] as const;

export const COVER_EMBLEMS: readonly CoverEmblemId[] = [
  "coffee",
  "potion",
  "honey",
  "disc",
  "grass",
  "campfire",
  "chest",
  "lantern",
  "compass",
  "crystal",
  "anvil",
  "scroll",
  "book",
  "portal",
  "sword",
  "ender",
  "redstone",
  "cake",
  "clock",
  "axolotl",
] as const;

const FORGE_EMBLEM_POOL: readonly CoverEmblemId[] = [
  "anvil",
  "redstone",
  "sword",
  "portal",
  "crystal",
  "ender",
  "clock",
  "potion",
];

const FABRIC_EMBLEM_POOL: readonly CoverEmblemId[] = [
  "scroll",
  "book",
  "compass",
  "coffee",
  "honey",
  "disc",
  "axolotl",
  "lantern",
];

const VANILLA_EMBLEM_POOL: readonly CoverEmblemId[] = [
  "grass",
  "campfire",
  "chest",
  "cake",
  "lantern",
  "compass",
  "axolotl",
  "coffee",
  "disc",
  "clock",
];

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** 解析实例默认矢量封面预设（`<emblem>:<palette>`）；未设置时按实例 ID 与加载器稳定分配 */
export function resolveDefaultCover(
  instance: Pick<InstanceSummary, "id" | "loader" | "coverPreset">,
): {
  emblem: CoverEmblemId;
  palette: CoverPalette;
  isCustomPreset: boolean;
} {
  if (instance.coverPreset) {
    const [rawEmblem, rawPalette] = instance.coverPreset.split(":");
    const emblem = COVER_EMBLEMS.find((e) => e === rawEmblem);
    const palette = COVER_PALETTES.find((p) => p.id === rawPalette);
    if (emblem && palette) {
      return { emblem, palette, isCustomPreset: true };
    }
  }
  const h = hashString(instance.id);
  const palette = COVER_PALETTES[h % COVER_PALETTES.length] ?? COVER_PALETTES[0];
  const loaderLower = instance.loader?.toLowerCase() ?? "";
  // 根据加载器给一个自然偏置池，同时覆蓋全部 20 枚徽章并按哈希稳定分散
  const pool: readonly CoverEmblemId[] =
    loaderLower.includes("neoforge") || loaderLower.includes("forge")
      ? FORGE_EMBLEM_POOL
      : loaderLower.includes("fabric") ||
          loaderLower.includes("quilt") ||
          loaderLower.includes("babric")
        ? FABRIC_EMBLEM_POOL
        : VANILLA_EMBLEM_POOL;
  const emblem = pool[(h >>> 4) % pool.length] ?? "grass";
  return { emblem, palette, isCustomPreset: false };
}

const PIXEL_DARK = "oklch(0.16 0.03 255)";
const PIXEL_CREAM = "oklch(0.97 0.02 90)";

/** 精致原创 48×48 手绘像素风微光矢量徽章（20 枚） */
export function CoverEmblem({
  emblem,
  accent,
  glow,
  className = "size-12",
}: {
  emblem: CoverEmblemId;
  accent: string;
  glow: string;
  className?: string;
}) {
  switch (emblem) {
    case "coffee":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 升腾像素热气 */}
          <rect x="16" y="7" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.55" />
          <rect x="14" y="10" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.72" />
          <rect x="17" y="13" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.6" />
          <rect x="24" y="5" width="3" height="3" fill={accent} fillOpacity="0.65" />
          <rect x="26" y="8" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.82" />
          <rect x="23" y="11" width="3" height="4" fill={PIXEL_CREAM} fillOpacity="0.6" />
          {/* 马克杯把手 */}
          <rect x="31" y="23" width="6" height="3" fill={accent} />
          <rect x="35" y="25" width="3" height="7" fill={accent} fillOpacity="0.85" />
          <rect x="31" y="31" width="6" height="3" fill={accent} fillOpacity="0.7" />
          {/* 陶瓷杯身（多阶明暗） */}
          <rect x="11" y="20" width="21" height="17" fill={accent} />
          <rect x="11" y="20" width="4" height="17" fill={PIXEL_CREAM} fillOpacity="0.32" />
          <rect x="28" y="21" width="4" height="16" fill={PIXEL_DARK} fillOpacity="0.28" />
          <rect x="13" y="37" width="17" height="3" fill={PIXEL_DARK} fillOpacity="0.35" />
          {/* 奶泡顶层与浓缩咖啡边 */}
          <rect x="11" y="18" width="21" height="4" fill={PIXEL_CREAM} />
          <rect x="14" y="17" width="15" height="2" fill={PIXEL_CREAM} />
          <rect x="13" y="21" width="17" height="2" fill="oklch(0.45 0.08 52)" />
          <rect x="18" y="19" width="6" height="2" fill={glow} fillOpacity="0.75" />
          {/* 杯底碟影 */}
          <rect x="9" y="40" width="25" height="2" fill={accent} fillOpacity="0.5" />
        </svg>
      );

    case "potion":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 软木塞 */}
          <rect x="20" y="6" width="8" height="5" fill="oklch(0.68 0.09 68)" />
          <rect x="25" y="6" width="3" height="5" fill="oklch(0.50 0.08 58)" />
          {/* 玻璃瓶颈与瓶口 */}
          <rect x="17" y="11" width="14" height="3" fill={accent} />
          <rect x="19" y="14" width="10" height="4" fill={accent} fillOpacity="0.45" />
          {/* 玻璃烧瓶轮廓与透底 */}
          <rect x="14" y="18" width="20" height="3" fill={accent} fillOpacity="0.55" />
          <rect x="11" y="21" width="26" height="16" fill={PIXEL_DARK} fillOpacity="0.45" />
          <rect x="14" y="37" width="20" height="4" fill={PIXEL_DARK} fillOpacity="0.55" />
          <path
            d="M19 14h10v4h5v3h3v16h-3v4H14v-4h-3V21h3v-3h5v-4z"
            stroke={accent}
            strokeOpacity="0.88"
            strokeWidth="2"
          />
          {/* 魔药液体与液面 */}
          <rect x="13" y="25" width="22" height="12" fill={glow} />
          <rect x="15" y="36" width="18" height="3" fill={glow} fillOpacity="0.75" />
          <rect x="13" y="25" width="22" height="2" fill={PIXEL_CREAM} fillOpacity="0.72" />
          {/* 气泡与高光 */}
          <rect x="17" y="30" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.82" />
          <rect x="25" y="28" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.75" />
          <rect x="22" y="20" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.65" />
          <rect x="14" y="21" width="2" height="8" fill={PIXEL_CREAM} fillOpacity="0.5" />
        </svg>
      );

    case "honey":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 木盖 */}
          <rect x="15" y="7" width="18" height="4" fill="oklch(0.64 0.10 64)" />
          <rect x="14" y="11" width="20" height="3" fill="oklch(0.48 0.08 56)" />
          <rect x="17" y="8" width="8" height="2" fill="oklch(0.80 0.10 72)" />
          {/* 玻璃蜜罐体 */}
          <rect x="11" y="14" width="26" height="24" fill={accent} fillOpacity="0.22" />
          <rect x="14" y="38" width="20" height="3" fill={accent} fillOpacity="0.32" />
          {/* 琥珀金蜂蜜 */}
          <rect x="13" y="19" width="22" height="18" fill="oklch(0.76 0.16 74)" />
          <rect x="15" y="37" width="18" height="2" fill="oklch(0.62 0.15 58)" />
          <rect x="29" y="19" width="6" height="18" fill="oklch(0.64 0.15 60)" fillOpacity="0.7" />
          <rect x="13" y="19" width="22" height="3" fill="oklch(0.89 0.14 86)" />
          {/* 罐口流淌蜜滴 */}
          <rect x="16" y="14" width="16" height="5" fill="oklch(0.84 0.16 80)" />
          <rect x="18" y="19" width="4" height="6" fill="oklch(0.86 0.16 82)" />
          <rect x="25" y="19" width="4" height="9" fill="oklch(0.86 0.16 82)" />
          <rect x="26" y="28" width="2" height="2" fill="oklch(0.95 0.10 90)" />
          {/* 玻璃高光与边框 */}
          <rect x="14" y="21" width="2" height="11" fill={PIXEL_CREAM} fillOpacity="0.65" />
          <path
            d="M14 14h20v2h3v21h-3v3H14v-3h-3V16h3v-2z"
            stroke={accent}
            strokeOpacity="0.82"
            strokeWidth="1.6"
          />
        </svg>
      );

    case "disc":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 像素黑胶外盘 */}
          <rect x="15" y="7" width="18" height="34" fill="oklch(0.20 0.03 255)" />
          <rect x="10" y="10" width="28" height="28" fill="oklch(0.20 0.03 255)" />
          <rect x="7" y="15" width="34" height="18" fill="oklch(0.20 0.03 255)" />
          {/* 外缘微光描边 */}
          <rect x="15" y="7" width="18" height="2" fill={accent} fillOpacity="0.65" />
          <rect x="15" y="39" width="18" height="2" fill={accent} fillOpacity="0.38" />
          <rect x="7" y="15" width="2" height="18" fill={accent} fillOpacity="0.55" />
          <rect x="39" y="15" width="2" height="18" fill={accent} fillOpacity="0.38" />
          {/* 对角音轨高光 */}
          <rect x="12" y="12" width="5" height="2" fill={accent} fillOpacity="0.45" />
          <rect x="10" y="14" width="2" height="4" fill={accent} fillOpacity="0.45" />
          <rect x="15" y="15" width="4" height="2" fill={PIXEL_CREAM} fillOpacity="0.38" />
          <rect x="31" y="34" width="5" height="2" fill={accent} fillOpacity="0.35" />
          <rect x="36" y="30" width="2" height="4" fill={accent} fillOpacity="0.35" />
          {/* 彩色唱片标签与轴孔 */}
          <rect x="18" y="18" width="12" height="12" fill={glow} />
          <rect x="20" y="16" width="8" height="16" fill={glow} />
          <rect x="16" y="20" width="16" height="8" fill={glow} />
          <rect x="19" y="19" width="10" height="2" fill={PIXEL_CREAM} fillOpacity="0.55" />
          <rect x="22" y="22" width="4" height="4" fill={PIXEL_DARK} />
        </svg>
      );

    case "grass":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          {/* 等距方块三面基体 */}
          <polygon points="24,7 41,15.5 24,24 7,15.5" fill={glow} />
          <polygon points="24,7 41,15.5 24,24 7,15.5" fill={PIXEL_CREAM} fillOpacity="0.22" />
          <polygon points="7,15.5 24,24 24,41 7,32.5" fill="oklch(0.49 0.08 55)" />
          <polygon points="41,15.5 24,24 24,41 41,32.5" fill="oklch(0.36 0.07 55)" />
          {/* 顶面草坪像素斑点 */}
          <g shapeRendering="crispEdges">
            <rect x="18" y="12" width="4" height="2" fill={PIXEL_CREAM} fillOpacity="0.32" />
            <rect x="26" y="15" width="5" height="2" fill={accent} fillOpacity="0.45" />
            <rect x="20" y="17" width="4" height="2" fill={PIXEL_DARK} fillOpacity="0.16" />
            {/* 阶梯垂挂草皮 */}
            <path
              d="M7 15.5 L11 17.5 V22 H15 V19.5 L19 21.5 V26 H22 V23 L24 24 V27 H21 V29 H18 V26 H14 V24 H10 V22 H7 Z"
              fill={glow}
            />
            <path
              d="M24 24 L28 22 V25 H31 V20.5 L35 18.5 V23 H38 V17 L41 15.5 V20 H39 V24 H35 V26 H31 V28 H27 V26 H24 Z"
              fill={glow}
              fillOpacity="0.78"
            />
            {/* 泥土层像素斑点 */}
            <rect x="11" y="28" width="3" height="2" fill="oklch(0.38 0.07 52)" />
            <rect x="17" y="32" width="3" height="2" fill="oklch(0.58 0.08 60)" />
            <rect x="13" y="34" width="2" height="2" fill="oklch(0.34 0.06 50)" />
            <rect x="28" y="31" width="3" height="2" fill="oklch(0.48 0.08 55)" />
            <rect x="34" y="27" width="3" height="2" fill="oklch(0.28 0.05 48)" />
            <rect x="32" y="34" width="2" height="2" fill="oklch(0.46 0.07 54)" />
          </g>
          <path
            d="M24 7l17 8.5v17L24 41 7 32.5v-17L24 7z"
            stroke={accent}
            strokeOpacity="0.68"
            strokeWidth="1.4"
          />
        </svg>
      );

    case "campfire":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 漂浮火星 */}
          <rect x="17" y="8" width="2" height="2" fill="oklch(0.86 0.16 74)" />
          <rect x="29" y="6" width="2" height="2" fill="oklch(0.95 0.10 92)" />
          <rect x="32" y="13" width="2" height="2" fill="oklch(0.76 0.18 48)" />
          {/* 交叉橡木原木 */}
          <rect x="9" y="33" width="30" height="5" fill="oklch(0.42 0.07 54)" />
          <rect x="11" y="29" width="26" height="5" fill="oklch(0.50 0.08 58)" />
          <rect x="9" y="33" width="4" height="5" fill="oklch(0.74 0.09 75)" />
          <rect x="35" y="33" width="4" height="5" fill="oklch(0.68 0.08 70)" />
          <rect x="15" y="36" width="18" height="4" fill="oklch(0.32 0.05 50)" />
          {/* 余烬火床 */}
          <rect x="16" y="31" width="16" height="3" fill="oklch(0.66 0.21 34)" />
          {/* 多层阶梯像素火焰 */}
          <rect x="15" y="21" width="18" height="10" fill="oklch(0.68 0.20 42)" />
          <rect x="18" y="15" width="12" height="7" fill="oklch(0.68 0.20 42)" />
          <rect x="21" y="10" width="5" height="6" fill="oklch(0.74 0.19 52)" />
          <rect x="18" y="20" width="12" height="11" fill="oklch(0.82 0.17 72)" />
          <rect x="20" y="16" width="7" height="5" fill="oklch(0.85 0.16 78)" />
          <rect x="21" y="23" width="6" height="8" fill={PIXEL_CREAM} />
          <rect x="22" y="20" width="4" height="4" fill="oklch(0.95 0.10 92)" />
        </svg>
      );

    case "chest":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          {/* 等距宝箱三面 */}
          <polygon points="24,9 40,17 24,25 8,17" fill="oklch(0.72 0.11 66)" />
          <polygon points="8,17 24,25 24,40 8,32" fill="oklch(0.56 0.10 58)" />
          <polygon points="40,17 24,25 24,40 40,32" fill="oklch(0.41 0.08 54)" />
          <g shapeRendering="crispEdges">
            {/* 木板边框与箱盖缝隙 */}
            <polygon points="8,22 24,30 24,32 8,24" fill={PIXEL_DARK} fillOpacity="0.65" />
            <polygon points="40,22 24,30 24,32 40,24" fill={PIXEL_DARK} fillOpacity="0.72" />
            {/* 顶面高光木条 */}
            <rect x="20" y="13" width="8" height="2" fill={PIXEL_CREAM} fillOpacity="0.3" />
            {/* 铁质锁扣（跨过左正面箱盖缝隙） */}
            <rect x="14" y="22" width="4" height="7" fill="oklch(0.88 0.02 240)" />
            <rect x="15" y="25" width="2" height="3" fill={PIXEL_DARK} />
            <rect x="14" y="22" width="4" height="2" fill={PIXEL_CREAM} />
          </g>
          <path
            d="M24 9l16 8v15l-16 8-16-8V17l16-8z"
            stroke={accent}
            strokeOpacity="0.7"
            strokeWidth="1.5"
          />
        </svg>
      );

    case "lantern":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 铁链与挂环 */}
          <rect x="21" y="4" width="6" height="2" fill={accent} />
          <rect x="20" y="6" width="2" height="3" fill={accent} fillOpacity="0.8" />
          <rect x="26" y="6" width="2" height="3" fill={accent} fillOpacity="0.8" />
          {/* 铁质灯顶檐 */}
          <rect x="17" y="9" width="14" height="3" fill="oklch(0.35 0.04 250)" />
          <rect x="13" y="12" width="22" height="4" fill="oklch(0.28 0.04 250)" />
          <rect x="14" y="12" width="14" height="2" fill={accent} fillOpacity="0.75" />
          {/* 灯笼玻璃内芯与铁框 */}
          <rect x="14" y="16" width="20" height="19" fill={PIXEL_DARK} fillOpacity="0.65" />
          <rect x="17" y="18" width="14" height="15" fill={glow} />
          <rect x="19" y="20" width="10" height="11" fill="oklch(0.86 0.16 82)" />
          <rect x="21" y="22" width="6" height="7" fill={PIXEL_CREAM} />
          {/* 四角铁柱与横棂 */}
          <rect x="14" y="16" width="3" height="19" fill={accent} fillOpacity="0.85" />
          <rect x="31" y="16" width="3" height="19" fill={accent} fillOpacity="0.65" />
          <rect x="17" y="25" width="14" height="2" fill={PIXEL_DARK} fillOpacity="0.55" />
          {/* 厚重铁底座 */}
          <rect x="13" y="35" width="22" height="4" fill="oklch(0.28 0.04 250)" />
          <rect x="16" y="39" width="16" height="3" fill={accent} fillOpacity="0.75" />
        </svg>
      );

    case "compass":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          {/* 齿轮缺口表圈 */}
          <g shapeRendering="crispEdges">
            <rect x="21" y="5" width="6" height="3" fill={accent} />
            <rect x="21" y="40" width="6" height="3" fill={accent} fillOpacity="0.75" />
            <rect x="5" y="21" width="3" height="6" fill={accent} />
            <rect x="40" y="21" width="3" height="6" fill={accent} fillOpacity="0.75" />
            <rect x="10" y="10" width="4" height="4" fill={accent} fillOpacity="0.8" />
            <rect x="34" y="10" width="4" height="4" fill={accent} fillOpacity="0.65" />
            <rect x="10" y="34" width="4" height="4" fill={accent} fillOpacity="0.65" />
            <rect x="34" y="34" width="4" height="4" fill={accent} fillOpacity="0.5" />
          </g>
          <circle
            cx="24"
            cy="24"
            r="15"
            fill={PIXEL_DARK}
            fillOpacity="0.72"
            stroke={accent}
            strokeWidth="2.5"
          />
          <circle cx="24" cy="24" r="11" stroke={glow} strokeOpacity="0.35" strokeWidth="1.2" />
          {/* 方位指针 */}
          <polygon points="24,11 28.5,24 24,22 19.5,24" fill="oklch(0.66 0.22 25)" />
          <polygon points="24,37 28.5,24 24,26 19.5,24" fill={accent} fillOpacity="0.82" />
          <circle cx="24" cy="24" r="2.5" fill="oklch(0.88 0.14 85)" />
          {/* 玻璃镜面斜向反光 */}
          <path
            d="M14 19L19 14M14 24L24 14"
            stroke={PIXEL_CREAM}
            strokeOpacity="0.42"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case "crystal":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          {/* 左右侧簇小晶柱 */}
          <polygon points="12,18 16,24 12,35 8,24" fill={accent} fillOpacity="0.58" />
          <polygon points="12,18 16,24 12,26" fill={PIXEL_CREAM} fillOpacity="0.4" />
          <polygon points="36,15 40,22 36,34 32,22" fill={accent} fillOpacity="0.68" />
          <polygon points="36,15 40,22 36,24" fill={PIXEL_CREAM} fillOpacity="0.38" />
          {/* 主晶柱多面受光 */}
          <polygon points="24,5 33,19 24,42 15,19" fill={glow} />
          <polygon points="24,5 24,23 15,19" fill={PIXEL_CREAM} fillOpacity="0.55" />
          <polygon points="24,5 33,19 24,23" fill={accent} fillOpacity="0.82" />
          <polygon points="24,23 33,19 24,42" fill={PIXEL_DARK} fillOpacity="0.36" />
          {/* 像素星芒 */}
          <g shapeRendering="crispEdges">
            <rect x="29" y="9" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.85" />
            <rect x="13" y="11" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.7" />
          </g>
        </svg>
      );

    case "anvil":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 锻打火花 */}
          <rect x="21" y="8" width="2" height="2" fill="oklch(0.92 0.14 82)" />
          <rect x="28" y="6" width="2" height="2" fill={PIXEL_CREAM} />
          {/* 铁砧顶面与砧角 */}
          <rect x="7" y="13" width="33" height="6" fill="oklch(0.42 0.04 250)" />
          <rect x="10" y="19" width="27" height="3" fill="oklch(0.32 0.03 250)" />
          <rect x="9" y="13" width="29" height="2" fill={accent} />
          <rect x="16" y="13" width="14" height="2" fill={PIXEL_CREAM} fillOpacity="0.45" />
          {/* 砧腰 */}
          <rect x="18" y="22" width="12" height="7" fill="oklch(0.34 0.03 250)" />
          <rect x="18" y="22" width="4" height="7" fill={accent} fillOpacity="0.48" />
          {/* 阶梯底座 */}
          <rect x="12" y="29" width="24" height="4" fill="oklch(0.44 0.04 250)" />
          <rect x="9" y="33" width="30" height="5" fill={glow} fillOpacity="0.82" />
          <rect x="11" y="33" width="24" height="2" fill={PIXEL_CREAM} fillOpacity="0.32" />
        </svg>
      );

    case "scroll":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 羊皮纸卷面 */}
          <rect x="12" y="11" width="24" height="26" fill="oklch(0.88 0.05 84)" />
          <rect x="32" y="11" width="4" height="26" fill="oklch(0.72 0.06 76)" />
          {/* 上下木轴卷筒 */}
          <rect x="9" y="8" width="30" height="5" fill={glow} />
          <rect x="11" y="8" width="26" height="2" fill={PIXEL_CREAM} fillOpacity="0.45" />
          <rect x="9" y="35" width="30" height="5" fill={accent} />
          <rect x="7" y="9" width="2" height="3" fill="oklch(0.46 0.08 58)" />
          <rect x="39" y="9" width="2" height="3" fill="oklch(0.46 0.08 58)" />
          <rect x="7" y="36" width="2" height="3" fill="oklch(0.46 0.08 58)" />
          <rect x="39" y="36" width="2" height="3" fill="oklch(0.46 0.08 58)" />
          {/* 像素符文行 */}
          <rect x="16" y="17" width="12" height="2" fill="oklch(0.32 0.05 55)" />
          <rect x="16" y="22" width="14" height="2" fill="oklch(0.32 0.05 55)" />
          <rect x="16" y="27" width="8" height="2" fill="oklch(0.32 0.05 55)" />
          {/* 红色火漆封蜡 */}
          <rect x="27" y="26" width="6" height="6" fill="oklch(0.58 0.21 25)" />
          <rect x="28" y="27" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.6" />
        </svg>
      );

    case "book":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 硬皮封面与暗色书脊 */}
          <rect x="10" y="8" width="27" height="30" fill={accent} fillOpacity="0.88" />
          <rect x="10" y="8" width="5" height="30" fill={PIXEL_DARK} fillOpacity="0.42" />
          <rect x="15" y="10" width="20" height="22" fill={glow} fillOpacity="0.72" />
          {/* 书页切口 */}
          <rect x="12" y="32" width="25" height="6" fill={PIXEL_CREAM} />
          <rect x="12" y="34" width="23" height="2" fill="oklch(0.80 0.04 82)" />
          <rect x="10" y="37" width="27" height="2" fill={accent} />
          {/* 红色丝带书签 */}
          <rect x="28" y="35" width="4" height="7" fill="oklch(0.60 0.21 26)" />
          <rect x="29" y="40" width="2" height="2" fill="oklch(0.60 0.21 26)" />
          {/* 附魔四芒星纹 */}
          <rect x="23" y="15" width="2" height="10" fill={PIXEL_CREAM} />
          <rect x="19" y="19" width="10" height="2" fill={PIXEL_CREAM} />
          <rect x="22" y="18" width="4" height="4" fill={PIXEL_CREAM} />
        </svg>
      );

    case "portal":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 黑曜石边框（含紫色晶角） */}
          <rect x="10" y="6" width="28" height="36" fill="oklch(0.20 0.04 295)" />
          <rect x="10" y="6" width="5" height="5" fill="oklch(0.36 0.10 295)" />
          <rect x="33" y="6" width="5" height="5" fill="oklch(0.36 0.10 295)" />
          <rect x="10" y="37" width="5" height="5" fill="oklch(0.36 0.10 295)" />
          <rect x="33" y="37" width="5" height="5" fill="oklch(0.36 0.10 295)" />
          <rect x="16" y="7" width="16" height="2" fill={accent} fillOpacity="0.45" />
          {/* 传送门漩涡内芯 */}
          <rect x="15" y="11" width="18" height="26" fill="oklch(0.56 0.24 305)" />
          <rect x="17" y="13" width="14" height="22" fill={glow} fillOpacity="0.72" />
          {/* 像素漩涡纹 */}
          <rect x="17" y="14" width="6" height="3" fill="oklch(0.84 0.18 308)" />
          <rect x="21" y="17" width="8" height="3" fill={PIXEL_CREAM} fillOpacity="0.65" />
          <rect x="18" y="21" width="6" height="5" fill={PIXEL_CREAM} fillOpacity="0.82" />
          <rect x="24" y="23" width="7" height="3" fill="oklch(0.84 0.18 308)" />
          <rect x="19" y="28" width="9" height="3" fill="oklch(0.84 0.18 308)" />
          <rect x="22" y="32" width="7" height="3" fill={PIXEL_CREAM} fillOpacity="0.55" />
          {/* 飘散末地粒子 */}
          <rect x="6" y="14" width="2" height="2" fill="oklch(0.82 0.18 308)" />
          <rect x="40" y="29" width="2" height="2" fill="oklch(0.82 0.18 308)" />
        </svg>
      );

    case "sword":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 钻石/微光像素剑身（左下到右上对角） */}
          <rect x="34" y="8" width="6" height="6" fill={glow} />
          <rect x="37" y="8" width="3" height="3" fill={PIXEL_CREAM} />
          <rect x="30" y="12" width="6" height="6" fill={glow} />
          <rect x="26" y="16" width="6" height="6" fill={glow} />
          <rect x="22" y="20" width="6" height="6" fill={glow} />
          <rect x="18" y="24" width="6" height="6" fill={glow} />
          {/* 亮面刃脊 */}
          <rect x="30" y="12" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.72" />
          <rect x="26" y="16" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.72" />
          <rect x="22" y="20" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.72" />
          <rect x="18" y="24" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.72" />
          {/* 暗面背脊 */}
          <rect x="33" y="15" width="3" height="3" fill={PIXEL_DARK} fillOpacity="0.3" />
          <rect x="29" y="19" width="3" height="3" fill={PIXEL_DARK} fillOpacity="0.3" />
          <rect x="25" y="23" width="3" height="3" fill={PIXEL_DARK} fillOpacity="0.3" />
          {/* 十字护手 */}
          <rect x="12" y="25" width="4" height="4" fill={accent} />
          <rect x="15" y="28" width="5" height="5" fill={accent} />
          <rect x="19" y="32" width="4" height="4" fill={accent} fillOpacity="0.75" />
          {/* 皮革剑柄与配重球 */}
          <rect x="11" y="32" width="4" height="4" fill="oklch(0.45 0.07 55)" />
          <rect x="8" y="35" width="4" height="5" fill={accent} />
          <rect x="8" y="35" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.65" />
        </svg>
      );

    case "ender":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 周围漂浮微粒 */}
          <rect x="8" y="11" width="2" height="2" fill="oklch(0.76 0.22 310)" />
          <rect x="38" y="13" width="2" height="2" fill="oklch(0.76 0.22 310)" />
          <rect x="10" y="36" width="2" height="2" fill={glow} />
          <rect x="36" y="35" width="2" height="2" fill="oklch(0.76 0.22 310)" />
          {/* 末影之眼外球 */}
          <rect x="14" y="9" width="20" height="30" fill="oklch(0.32 0.09 175)" />
          <rect x="9" y="14" width="30" height="20" fill="oklch(0.32 0.09 175)" />
          <rect x="12" y="11" width="24" height="26" fill="oklch(0.42 0.12 172)" />
          <rect x="15" y="11" width="14" height="3" fill="oklch(0.68 0.15 170)" />
          {/* 翠绿虹膜 */}
          <rect x="15" y="16" width="18" height="16" fill="oklch(0.78 0.18 152)" />
          <rect x="17" y="14" width="14" height="20" fill="oklch(0.78 0.18 152)" />
          {/* 竖直瞳孔狭缝与高光 */}
          <rect x="22" y="15" width="4" height="18" fill={PIXEL_DARK} />
          <rect x="19" y="18" width="3" height="3" fill={PIXEL_CREAM} />
        </svg>
      );

    case "redstone":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 周围红石微粒与光晕 */}
          <rect x="17" y="9" width="14" height="12" fill="oklch(0.62 0.24 25)" fillOpacity="0.28" />
          <rect x="12" y="12" width="2" height="2" fill="oklch(0.76 0.22 28)" />
          <rect x="34" y="10" width="2" height="2" fill="oklch(0.86 0.16 55)" />
          <rect x="35" y="20" width="2" height="2" fill="oklch(0.72 0.22 26)" />
          <rect x="11" y="22" width="2" height="2" fill="oklch(0.72 0.22 26)" />
          {/* 红石火把发光头 */}
          <rect x="19" y="11" width="10" height="9" fill="oklch(0.58 0.24 25)" />
          <rect x="21" y="12" width="6" height="6" fill="oklch(0.76 0.22 30)" />
          <rect x="22" y="13" width="3" height="3" fill="oklch(0.95 0.08 65)" />
          {/* 橡木柄 */}
          <rect x="21" y="20" width="6" height="21" fill="oklch(0.54 0.08 60)" />
          <rect x="21" y="20" width="2" height="21" fill="oklch(0.68 0.09 66)" />
          <rect x="25" y="22" width="2" height="19" fill="oklch(0.38 0.06 54)" />
        </svg>
      );

    case "cake":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 顶面像素蜡烛 */}
          <rect x="23" y="8" width="2" height="3" fill="oklch(0.92 0.16 86)" />
          <rect x="23" y="11" width="2" height="4" fill="oklch(0.78 0.16 30)" />
          {/* 蛋糕海绵坯体 */}
          <rect x="9" y="21" width="30" height="17" fill="oklch(0.74 0.11 72)" />
          <rect x="31" y="21" width="8" height="17" fill="oklch(0.60 0.10 65)" />
          <rect x="11" y="36" width="26" height="3" fill="oklch(0.50 0.09 60)" />
          {/* 奶油糖霜顶层与垂坠糖边 */}
          <rect x="9" y="15" width="30" height="8" fill={PIXEL_CREAM} />
          <rect x="11" y="23" width="5" height="4" fill={PIXEL_CREAM} />
          <rect x="20" y="23" width="7" height="5" fill={PIXEL_CREAM} />
          <rect x="31" y="23" width="5" height="3" fill={PIXEL_CREAM} />
          {/* 鲜红像素草莓点缀 */}
          <rect x="12" y="15" width="5" height="4" fill="oklch(0.62 0.23 24)" />
          <rect x="13" y="16" width="2" height="1" fill={PIXEL_CREAM} fillOpacity="0.85" />
          <rect x="22" y="16" width="5" height="4" fill="oklch(0.62 0.23 24)" />
          <rect x="23" y="17" width="2" height="1" fill={PIXEL_CREAM} fillOpacity="0.85" />
          <rect x="31" y="15" width="5" height="4" fill="oklch(0.62 0.23 24)" />
          <rect x="32" y="16" width="2" height="1" fill={PIXEL_CREAM} fillOpacity="0.85" />
        </svg>
      );

    case "clock":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          {/* 黄金怀表顶环 */}
          <g shapeRendering="crispEdges">
            <rect x="21" y="5" width="6" height="4" fill="oklch(0.84 0.14 84)" />
            <rect x="23" y="6" width="2" height="2" fill={PIXEL_DARK} />
          </g>
          {/* 黄金表壳 */}
          <circle
            cx="24"
            cy="25"
            r="15"
            fill="oklch(0.76 0.14 80)"
            stroke="oklch(0.90 0.12 88)"
            strokeWidth="2"
          />
          <circle cx="24" cy="25" r="11" fill="oklch(0.24 0.06 260)" />
          {/* 白昼半圆与太阳 */}
          <path d="M13 25a11 11 0 0 1 22 0H13z" fill="oklch(0.74 0.12 230)" />
          <g shapeRendering="crispEdges">
            <rect x="21" y="17" width="6" height="5" fill="oklch(0.93 0.15 92)" />
            {/* 夜晚月牙与星点 */}
            <rect x="21" y="29" width="5" height="5" fill={PIXEL_CREAM} />
            <rect x="23" y="29" width="3" height="3" fill="oklch(0.24 0.06 260)" />
            <rect x="16" y="28" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.75" />
            <rect x="30" y="30" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.75" />
          </g>
          <circle cx="24" cy="25" r="2" fill="oklch(0.92 0.12 88)" />
        </svg>
      );

    case "axolotl":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          shapeRendering="crispEdges"
          className={className}
          aria-hidden
        >
          {/* 左右珊瑚羽状外鳃 */}
          <rect x="6" y="15" width="7" height="3" fill="oklch(0.66 0.20 354)" />
          <rect x="4" y="22" width="9" height="3" fill="oklch(0.60 0.21 350)" />
          <rect x="6" y="29" width="7" height="3" fill="oklch(0.66 0.20 354)" />
          <rect x="35" y="15" width="7" height="3" fill="oklch(0.66 0.20 354)" />
          <rect x="35" y="22" width="9" height="3" fill="oklch(0.60 0.21 350)" />
          <rect x="35" y="29" width="7" height="3" fill="oklch(0.66 0.20 354)" />
          {/* 粉嫩像素头部 */}
          <rect x="13" y="13" width="22" height="23" fill="oklch(0.86 0.10 355)" />
          <rect x="15" y="11" width="18" height="3" fill="oklch(0.90 0.08 356)" />
          <rect x="13" y="33" width="22" height="3" fill="oklch(0.75 0.11 352)" />
          {/* 萌系双眼与高光 */}
          <rect x="16" y="20" width="4" height="4" fill={PIXEL_DARK} />
          <rect x="28" y="20" width="4" height="4" fill={PIXEL_DARK} />
          <rect x="16" y="20" width="2" height="2" fill={PIXEL_CREAM} />
          <rect x="28" y="20" width="2" height="2" fill={PIXEL_CREAM} />
          {/* 脸颊红晕与呆萌微笑 */}
          <rect x="14" y="26" width="3" height="2" fill="oklch(0.72 0.16 355)" />
          <rect x="31" y="26" width="3" height="2" fill="oklch(0.72 0.16 355)" />
          <rect x="20" y="28" width="8" height="2" fill="oklch(0.56 0.12 350)" />
        </svg>
      );
  }
}

/**
 * 全幅微光矢量默认封面（16:9 完整景深画布）：
 * - 当实例还没有高清游戏截图或自定义大图时展示，彻底取代死板的「纯色+单字」或「64×64 糊底邮票」；
 * - 若有世界小图标采样出的 `worldHue`，优先继承该世界的色相（保留「随世界变色」灵魂），否则使用实例预设/稳定色板。
 */
export function InstanceDefaultCover({
  instance,
  bare = false,
  compact = false,
  worldHue,
  className = "",
}: {
  instance: Pick<InstanceSummary, "id" | "loader" | "coverPreset">;
  /** 实例页横幅只画背景光场，不画居中徽章（徽章放左边头像位） */
  bare?: boolean;
  /** 列表小缩略图模式 */
  compact?: boolean;
  /** 若有世界 64×64 图标采样出的色相且用户没指定预设，继承世界主色相 */
  worldHue?: number | null;
  className?: string;
}) {
  const uid = useId();
  const { emblem, palette, isCustomPreset } = resolveDefaultCover(instance);
  const terrainVariant = (hashString(instance.id) >>> 8) % 4;

  const useWorldTint = !isCustomPreset && worldHue != null;
  const deep = useWorldTint ? `oklch(0.2 0.038 ${worldHue})` : palette.deep;
  const mid = useWorldTint ? `oklch(0.31 0.068 ${worldHue})` : palette.mid;
  const glow = useWorldTint ? `oklch(0.75 0.14 ${worldHue})` : palette.glow;
  const accent = useWorldTint ? `oklch(0.88 0.08 ${worldHue})` : palette.accent;

  return (
    <div
      className={`relative size-full overflow-hidden ${className}`}
      style={{
        background: `linear-gradient(138deg, ${deep} 0%, ${mid} 100%)`,
      }}
    >
      {/* 4 种手绘微光地貌微场景：柔和大气渐变 + crispEdges 像素细节 */}
      <svg
        viewBox="0 0 360 202"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 size-full"
        aria-hidden
      >
        <defs>
          <radialGradient id={`glow-${uid}`} cx="50%" cy="44%" r="58%">
            <stop offset="0%" stopColor={glow} stopOpacity="0.36" />
            <stop offset="58%" stopColor={glow} stopOpacity="0.09" />
            <stop offset="100%" stopColor={glow} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`ridge-far-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={accent} stopOpacity="0.22" />
            <stop offset="100%" stopColor={deep} stopOpacity="0.45" />
          </linearGradient>
          <linearGradient id={`mist-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={accent} stopOpacity="0" />
            <stop offset="55%" stopColor={accent} stopOpacity="0.14" />
            <stop offset="100%" stopColor={deep} stopOpacity="0.58" />
          </linearGradient>
          <linearGradient id={`aurora-${uid}`} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={glow} stopOpacity="0" />
            <stop offset="32%" stopColor={glow} stopOpacity="0.34" />
            <stop offset="68%" stopColor={accent} stopOpacity="0.26" />
            <stop offset="100%" stopColor={accent} stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`moon-glow-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={PIXEL_CREAM} stopOpacity="0.34" />
            <stop offset="55%" stopColor={glow} stopOpacity="0.14" />
            <stop offset="100%" stopColor={glow} stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="360" height="202" fill={`url(#glow-${uid})`} />

        {terrainVariant === 0 && (
          /* 0 · 叠嶂雾岭 + 双阶梯像素云 + 非对称星点 */
          <>
            <path
              d="M0 136 Q58 112 128 130 T254 116 T360 128 V202 H0 Z"
              fill={`url(#ridge-far-${uid})`}
            />
            <rect x="0" y="132" width="360" height="32" fill={`url(#mist-${uid})`} />
            <path d="M0 156 Q88 138 184 152 T360 144 V202 H0 Z" fill={mid} fillOpacity="0.52" />
            <path d="M0 176 Q116 164 224 174 T360 168 V202 H0 Z" fill={deep} fillOpacity="0.68" />
            <g shapeRendering="crispEdges">
              {/* 左上像素积云 */}
              <rect x="44" y="42" width="36" height="6" fill={accent} fillOpacity="0.14" />
              <rect x="52" y="38" width="20" height="4" fill={PIXEL_CREAM} fillOpacity="0.2" />
              <rect x="38" y="46" width="48" height="4" fill={accent} fillOpacity="0.1" />
              {/* 右侧像素流云 */}
              <rect x="262" y="58" width="42" height="5" fill={accent} fillOpacity="0.14" />
              <rect x="274" y="54" width="22" height="4" fill={PIXEL_CREAM} fillOpacity="0.18" />
              <rect x="256" y="62" width="52" height="3" fill={accent} fillOpacity="0.09" />
              {/* 非对称像素星辰 */}
              <rect x="28" y="24" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.62" />
              <rect x="114" y="32" width="2" height="2" fill={accent} fillOpacity="0.52" />
              <rect x="218" y="22" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.72" />
              <rect x="219" y="20" width="1" height="7" fill={accent} fillOpacity="0.28" />
              <rect x="216" y="23" width="7" height="1" fill={accent} fillOpacity="0.28" />
              <rect x="326" y="34" width="2" height="2" fill={accent} fillOpacity="0.58" />
            </g>
          </>
        )}

        {terrainVariant === 1 && (
          /* 1 · 真三面受光等距浮空体素小岛 + 垂挂根须像素 */
          <>
            <path d="M0 176 Q180 158 360 176 V202 H0 Z" fill={`url(#mist-${uid})`} />
            {/* 左侧浮空小岛 */}
            <polygon points="62,118 96,132 62,146 28,132" fill={accent} fillOpacity="0.34" />
            <polygon points="28,132 62,146 62,158 28,144" fill={glow} fillOpacity="0.22" />
            <polygon points="96,132 62,146 62,158 96,144" fill={deep} fillOpacity="0.58" />
            {/* 右上浮空小岛 */}
            <polygon points="292,98 332,114 292,130 252,114" fill={accent} fillOpacity="0.38" />
            <polygon points="252,114 292,130 292,144 252,128" fill={glow} fillOpacity="0.24" />
            <polygon points="332,114 292,130 292,144 332,128" fill={deep} fillOpacity="0.62" />
            {/* 近景小浮石 */}
            <polygon points="222,152 246,162 222,172 198,162" fill={accent} fillOpacity="0.26" />
            <polygon points="198,162 222,172 222,180 198,170" fill={glow} fillOpacity="0.18" />
            <polygon points="246,162 222,172 222,180 246,170" fill={deep} fillOpacity="0.55" />
            <g shapeRendering="crispEdges">
              {/* 左岛苔藓垂挂与根须像素 */}
              <rect x="44" y="150" width="3" height="6" fill={glow} fillOpacity="0.32" />
              <rect x="58" y="156" width="3" height="10" fill={accent} fillOpacity="0.28" />
              <rect x="74" y="151" width="3" height="7" fill={deep} fillOpacity="0.5" />
              <rect x="52" y="172" width="2" height="2" fill={accent} fillOpacity="0.4" />
              {/* 右岛垂挂根须像素 */}
              <rect x="272" y="136" width="3" height="8" fill={glow} fillOpacity="0.32" />
              <rect x="288" y="142" width="4" height="12" fill={accent} fillOpacity="0.3" />
              <rect x="306" y="137" width="3" height="7" fill={deep} fillOpacity="0.52" />
              <rect x="290" y="160" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.45" />
              {/* 漂浮星尘与小碎石 */}
              <rect x="132" y="42" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.55" />
              <rect x="234" y="34" width="2" height="2" fill={accent} fillOpacity="0.6" />
              <rect x="338" y="54" width="2" height="2" fill={accent} fillOpacity="0.42" />
            </g>
          </>
        )}

        {terrainVariant === 2 && (
          /* 2 · 斜向流光极光丝带 + 散落 2×2 / 3×3 像素萤火虫 */
          <>
            <path
              d="M-12 152 C74 114, 152 138, 232 82 C284 46, 326 42, 372 24 L372 68 C316 88, 272 98, 218 134 C146 180, 66 158, -12 184 Z"
              fill={`url(#aurora-${uid})`}
            />
            <path
              d="M16 146 C94 116, 168 132, 246 82 C292 52, 330 46, 366 32"
              stroke={PIXEL_CREAM}
              strokeOpacity="0.2"
              strokeWidth="2.5"
              fill="none"
            />
            <path d="M0 176 Q110 164 232 174 T360 166 V202 H0 Z" fill={deep} fillOpacity="0.62" />
            <g shapeRendering="crispEdges">
              {/* 极光带像素微晶 */}
              <rect x="256" y="72" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.42" />
              <rect x="308" y="48" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.5" />
              {/* 2x2 / 3x3 发光像素萤火虫（外晕 + 亮芯） */}
              <rect x="34" y="138" width="5" height="5" fill={glow} fillOpacity="0.22" />
              <rect x="35" y="139" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.82" />
              <rect x="86" y="158" width="4" height="4" fill={glow} fillOpacity="0.24" />
              <rect x="87" y="159" width="2" height="2" fill={accent} fillOpacity="0.88" />
              <rect x="134" y="144" width="4" height="4" fill={glow} fillOpacity="0.2" />
              <rect x="135" y="145" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.72" />
              <rect x="228" y="152" width="5" height="5" fill={glow} fillOpacity="0.26" />
              <rect x="229" y="153" width="3" height="3" fill={PIXEL_CREAM} fillOpacity="0.86" />
              <rect x="282" y="130" width="4" height="4" fill={glow} fillOpacity="0.22" />
              <rect x="283" y="131" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.8" />
              <rect x="322" y="154" width="4" height="4" fill={glow} fillOpacity="0.24" />
              <rect x="323" y="155" width="2" height="2" fill={accent} fillOpacity="0.82" />
            </g>
          </>
        )}

        {terrainVariant === 3 && (
          /* 3 · 阶梯像素松橡林剪影 + 柔光像素弯月 */
          <>
            <rect x="0" y="134" width="360" height="48" fill={`url(#mist-${uid})`} />
            <circle cx="294" cy="44" r="32" fill={`url(#moon-glow-${uid})`} />
            <g shapeRendering="crispEdges">
              {/* 像素弯月 */}
              <rect x="286" y="32" width="12" height="3" fill={PIXEL_CREAM} fillOpacity="0.88" />
              <rect x="283" y="35" width="7" height="3" fill={PIXEL_CREAM} fillOpacity="0.92" />
              <rect x="281" y="38" width="6" height="10" fill={PIXEL_CREAM} fillOpacity="0.94" />
              <rect x="283" y="48" width="7" height="3" fill={PIXEL_CREAM} fillOpacity="0.88" />
              <rect x="286" y="51" width="12" height="3" fill={PIXEL_CREAM} fillOpacity="0.82" />
              <rect x="298" y="35" width="4" height="2" fill={accent} fillOpacity="0.55" />
              <rect x="298" y="49" width="4" height="2" fill={accent} fillOpacity="0.55" />
              {/* 左天际疏星 */}
              <rect x="44" y="34" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.65" />
              <rect x="92" y="52" width="2" height="2" fill={accent} fillOpacity="0.5" />
              <rect x="148" y="28" width="2" height="2" fill={PIXEL_CREAM} fillOpacity="0.55" />
              {/* 远景像素松林（半透明剪影） */}
              <path
                d="M0 176 H18 V162 H24 V152 H30 V162 H36 V176 H66 V158 H74 V146 H82 V158 H90 V176 H244 V156 H254 V142 H264 V156 H274 V176 H308 V160 H318 V148 H328 V160 H338 V176 H360 V202 H0 Z"
                fill={mid}
                fillOpacity="0.48"
              />
              {/* 近景阶梯松树与圆冠橡树 */}
              <path
                d="M0 184 H12 V170 H18 V158 H24 V148 H30 V158 H36 V170 H42 V184 H56 V168 H64 V162 H80 V168 H88 V184 H116 V172 H122 V160 H128 V172 H134 V184 H230 V170 H238 V164 H254 V170 H262 V184 H284 V168 H290 V154 H296 V144 H302 V154 H308 V168 H314 V184 H334 V172 H342 V162 H350 V172 H360 V202 H0 Z"
                fill={deep}
                fillOpacity="0.72"
              />
              {/* 受月光边缘提亮 */}
              <rect x="294" y="144" width="4" height="10" fill={accent} fillOpacity="0.2" />
              <rect x="238" y="164" width="16" height="2" fill={accent} fillOpacity="0.16" />
              <rect x="64" y="162" width="16" height="2" fill={accent} fillOpacity="0.14" />
            </g>
          </>
        )}
      </svg>

      {!bare && (
        <div className="relative grid size-full place-items-center">
          <div
            className="grid place-items-center rounded-pill p-2.5 transition-transform duration-(--motion-enter) ease-out group-hover:scale-105"
            style={{
              background: `radial-gradient(circle, color-mix(in oklch, ${glow} 22%, transparent) 0%, transparent 72%)`,
            }}
          >
            <CoverEmblem
              emblem={emblem}
              accent={accent}
              glow={glow}
              className={compact ? "size-8" : "size-13"}
            />
          </div>
        </div>
      )}
    </div>
  );
}
