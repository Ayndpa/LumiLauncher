/*
 * Copyright (C) 2026 kokoa-77. All Rights Reserved.
 * Original Lumi cover palettes and emblem presets — excluded from GPL-3.0-only (see LICENSE §B and TRADEMARK.md).
 */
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
