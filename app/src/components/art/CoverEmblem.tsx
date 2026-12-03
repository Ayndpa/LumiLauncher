/*
 * Copyright (C) 2026 kokoa-77. All Rights Reserved.
 * Original Lumi cover emblems and artwork — excluded from GPL-3.0-only (see LICENSE §B and TRADEMARK.md).
 */
import type { CoverEmblemId } from "./coverPresets";

const PIXEL_DARK = "oklch(0.16 0.03 255)";
export const PIXEL_CREAM = "oklch(0.97 0.02 90)";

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
