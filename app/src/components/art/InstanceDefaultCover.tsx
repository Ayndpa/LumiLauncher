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
  | "lantern"
  | "grass"
  | "compass"
  | "crystal"
  | "anvil"
  | "scroll"
  | "book"
  | "portal";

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
  "lantern",
  "grass",
  "compass",
  "crystal",
  "anvil",
  "scroll",
  "book",
  "portal",
] as const;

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
  // 根据加载器给一个自然偏置池，同时仍按哈希分散，避免同加载器实例长得一模一样
  const pool: readonly CoverEmblemId[] =
    loaderLower.includes("neoforge") || loaderLower.includes("forge")
      ? ["anvil", "lantern", "crystal", "portal"]
      : loaderLower.includes("fabric") ||
          loaderLower.includes("quilt") ||
          loaderLower.includes("babric")
        ? ["scroll", "lantern", "compass", "book"]
        : ["grass", "lantern", "compass", "crystal"];
  const emblem = pool[(h >>> 4) % pool.length] ?? "lantern";
  return { emblem, palette, isCustomPreset: false };
}

/** 精致原创 48×48 等距体素/微光意象矢量徽章 */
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
    case "lantern":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          <path d="M20 7h8v3h-8z" fill={accent} fillOpacity="0.85" />
          <path d="M22 4h4v3h-4z" fill={accent} fillOpacity="0.65" />
          <path d="M16 10h16l3 4H13l3-4z" fill={accent} fillOpacity="0.9" />
          <rect
            x="13"
            y="14"
            width="22"
            height="22"
            rx="2.5"
            fill="#0d1322"
            fillOpacity="0.55"
            stroke={accent}
            strokeWidth="2"
          />
          <rect x="17.5" y="18" width="13" height="14" rx="1.5" fill={glow} />
          <rect x="20.5" y="20.5" width="7" height="9" rx="1" fill="#fffbeb" fillOpacity="0.92" />
          <path d="M14 36h20l-2 4H16l-2-4z" fill={accent} fillOpacity="0.9" />
        </svg>
      );
    case "grass":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          <polygon points="24,7 41,16 24,25 7,16" fill={glow} />
          <polygon points="24,7 41,16 24,25 7,16" fill="#ffffff" fillOpacity="0.22" />
          <polygon points="7,16 24,25 24,41 7,32" fill={accent} fillOpacity="0.52" />
          <polygon points="41,16 24,25 24,41 41,32" fill={accent} fillOpacity="0.32" />
          <path
            d="M7 16l17 9 17-9v6l-5 2-4-2-4 3-4-2-4 2-4-3-4 2-5-2v-6z"
            fill={glow}
            fillOpacity="0.9"
          />
          <path
            d="M24 7l17 9v16l-17 9-17-9V16l17-9z"
            stroke={accent}
            strokeOpacity="0.7"
            strokeWidth="1.5"
          />
        </svg>
      );
    case "compass":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          <circle
            cx="24"
            cy="24"
            r="16"
            fill="#0d1322"
            fillOpacity="0.45"
            stroke={accent}
            strokeWidth="2"
          />
          <circle
            cx="24"
            cy="24"
            r="11.5"
            stroke={accent}
            strokeOpacity="0.35"
            strokeWidth="1.2"
            strokeDasharray="2 3"
          />
          <polygon points="24,11 28.5,24 24,21.5 19.5,24" fill={glow} />
          <polygon points="24,37 28.5,24 24,26.5 19.5,24" fill={accent} fillOpacity="0.55" />
          <circle cx="24" cy="24" r="2.5" fill="#ffffff" />
        </svg>
      );
    case "crystal":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          <polygon points="24,6 34,20 24,42 14,20" fill={glow} fillOpacity="0.88" />
          <polygon points="24,6 34,20 24,24" fill="#ffffff" fillOpacity="0.42" />
          <polygon points="24,6 14,20 24,24" fill={accent} fillOpacity="0.5" />
          <polygon points="24,24 34,20 24,42" fill="#0b1020" fillOpacity="0.28" />
          <polygon points="36,12 40,18 36,26 32,18" fill={accent} fillOpacity="0.55" />
          <polygon points="12,15 15,20 12,27 9,20" fill={accent} fillOpacity="0.45" />
        </svg>
      );
    case "anvil":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          <path d="M9 15h30l-3 7H12l-3-7z" fill={accent} fillOpacity="0.92" />
          <path d="M12 15h24v2.5H12z" fill="#ffffff" fillOpacity="0.35" />
          <path d="M18 22h12l2 7H16l2-7z" fill={accent} fillOpacity="0.6" />
          <path d="M11 29h26l3 7H8l3-7z" fill={glow} fillOpacity="0.85" />
          <path
            d="M13 31.5h22"
            stroke="#ffffff"
            strokeOpacity="0.35"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case "scroll":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          <rect
            x="13"
            y="9"
            width="22"
            height="30"
            rx="3.5"
            fill={accent}
            fillOpacity="0.25"
            stroke={accent}
            strokeWidth="2"
          />
          <rect x="10" y="9" width="28" height="6" rx="3" fill={glow} fillOpacity="0.9" />
          <rect x="10" y="33" width="28" height="6" rx="3" fill={accent} fillOpacity="0.85" />
          <path
            d="M18 20h12M18 25h9"
            stroke="#ffffff"
            strokeOpacity="0.85"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );
    case "book":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          <path
            d="M11 11.5A3.5 3.5 0 0 1 14.5 8H36v29H14.5A3.5 3.5 0 0 0 11 40.5v-29z"
            fill={accent}
            fillOpacity="0.32"
            stroke={accent}
            strokeWidth="2"
          />
          <path
            d="M11 36.5A3.5 3.5 0 0 1 14.5 33H36v7H14.5A3.5 3.5 0 0 1 11 36.5z"
            fill={glow}
            fillOpacity="0.85"
          />
          <path
            d="M24 14l2 4.5 4.5 2-4.5 2-2 4.5-2-4.5-4.5-2 4.5-2 2-4.5z"
            fill="#fffbeb"
            fillOpacity="0.92"
          />
        </svg>
      );
    case "portal":
      return (
        <svg viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
          <rect
            x="12"
            y="7"
            width="24"
            height="34"
            rx="3"
            fill="#0d1322"
            fillOpacity="0.6"
            stroke={accent}
            strokeWidth="3.5"
          />
          <rect x="16.5" y="11.5" width="15" height="25" rx="1.5" fill={glow} fillOpacity="0.82" />
          <path
            d="M20 17c4 2 4 6 0 8s-4 6 0 8M28 15c-4 2-4 6 0 8s4 6 0 8"
            stroke="#ffffff"
            strokeOpacity="0.65"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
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
  const terrainVariant = hashString(instance.id) % 4;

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
      {/* 3.0 程序化 OKLCH 4 种差异化体素地貌：告别单调泥褐与全员同山脊 */}
      <svg
        viewBox="0 0 360 202"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 size-full"
        aria-hidden
      >
        <defs>
          <radialGradient id={`glow-${uid}`} cx="50%" cy="44%" r="58%">
            <stop offset="0%" stopColor={glow} stopOpacity="0.38" />
            <stop offset="56%" stopColor={glow} stopOpacity="0.1" />
            <stop offset="100%" stopColor={glow} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`horizon-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={accent} stopOpacity="0.2" />
            <stop offset="100%" stopColor={deep} stopOpacity="0.65" />
          </linearGradient>
          <pattern id={`dots-${uid}`} width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="0.9" fill={accent} fillOpacity="0.12" />
          </pattern>
        </defs>

        <rect width="360" height="202" fill={`url(#dots-${uid})`} />
        <rect width="360" height="202" fill={`url(#glow-${uid})`} />

        {terrainVariant === 0 && (
          /* 0 · 阶梯山脊 */
          <>
            <path
              d="M0 156 L42 156 L42 142 L84 142 L84 150 L124 150 L124 130 L168 130 L168 144 L222 144 L222 126 L266 126 L266 142 L316 142 L316 150 L360 150 L360 202 L0 202 Z"
              fill={`url(#horizon-${uid})`}
            />
            <path
              d="M0 176 L72 176 L72 164 L144 164 L144 172 L228 172 L228 160 L300 160 L300 170 L360 170 L360 202 L0 202 Z"
              fill={deep}
              fillOpacity="0.45"
            />
          </>
        )}
        {terrainVariant === 1 && (
          /* 1 · 浮空岛群 */
          <>
            <path d="M28 132 H96 V142 H82 V150 H44 V142 H28 Z" fill={`url(#horizon-${uid})`} />
            <path d="M248 118 H332 V128 H316 V138 H266 V128 H248 Z" fill={`url(#horizon-${uid})`} />
            <path
              d="M114 162 H246 V174 H224 V184 H136 V174 H114 Z"
              fill={accent}
              fillOpacity="0.16"
            />
            <path d="M0 184 Q180 164 360 182 V202 H0 Z" fill={deep} fillOpacity="0.48" />
          </>
        )}
        {terrainVariant === 2 && (
          /* 2 · 等距方塔 */
          <>
            <path
              d="M0 170 H36 V122 H62 V170 H92 V146 H114 V170 H248 V136 H274 V112 H302 V152 H328 V170 H360 V202 H0 Z"
              fill={`url(#horizon-${uid})`}
            />
            <path d="M0 180 H120 V172 H240 V180 H360 V202 H0 Z" fill={deep} fillOpacity="0.46" />
          </>
        )}
        {terrainVariant === 3 && (
          /* 3 · 极光地平线 */
          <>
            <path
              d="M0 132 C85 104, 175 148, 265 118 C312 102, 342 110, 360 116 V202 H0 Z"
              fill={`url(#horizon-${uid})`}
            />
            <path d="M0 164 C95 148, 210 176, 360 152 V202 H0 Z" fill={deep} fillOpacity="0.46" />
          </>
        )}

        {/* 微光星点 */}
        <circle cx="54" cy="42" r="1.6" fill={accent} fillOpacity="0.58" />
        <circle cx="96" cy="70" r="1.1" fill={accent} fillOpacity="0.38" />
        <circle cx="274" cy="36" r="1.8" fill={accent} fillOpacity="0.62" />
        <circle cx="312" cy="66" r="1.2" fill={accent} fillOpacity="0.4" />
        <circle cx="242" cy="84" r="1" fill={accent} fillOpacity="0.35" />
      </svg>

      {!bare && (
        <div className="relative grid size-full place-items-center">
          <div
            className="grid place-items-center rounded-full p-2.5 transition-transform duration-(--motion-enter) ease-out group-hover:scale-105"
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
