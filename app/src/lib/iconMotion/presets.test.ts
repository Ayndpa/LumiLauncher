import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRESET,
  ICON_PRESETS,
  type IconPreset,
  LUMI_ICON_NAMES,
  presetFor,
} from "./presets";

const IDENTITY =
  /^(none|rotate\(0deg\)( scale\(1\))?|scale\(1\)|translate\(0, 0\)|translate[XY]\(0\))$/;

/** 两个 transform 是否「看起来一样」（各种写法的恒等变换算同一个） */
function same(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return a === b;
  if (IDENTITY.test(a) && IDENTITY.test(b)) return true;
  return a.replace(/\s+/g, " ") === b.replace(/\s+/g, " ");
}

const presets = Object.entries(ICON_PRESETS).filter(
  (entry): entry is [string, IconPreset] => entry[1] !== "none",
);

describe("图标动作表", () => {
  it("每个自绘图标都登记了动作", () => {
    for (const name of LUMI_ICON_NAMES) {
      expect(ICON_PRESETS[name], name).toBeDefined();
    }
  });

  it("入场是一次性交互动效，不超过 600 毫秒（docs/DESIGN.md 第 6 节）", () => {
    for (const [name, preset] of [...presets, ["default", DEFAULT_PRESET] as const]) {
      expect(preset.enter.duration, name).toBeLessThanOrEqual(600);
      expect(preset.enter.keyframes.length, name).toBeGreaterThanOrEqual(2);
    }
  });

  it("循环从入场的最后一帧接上，不跳", () => {
    for (const [name, preset] of presets) {
      if (!preset.loop) continue;
      const first = preset.loop.keyframes[0];
      if (!first || !("transform" in first)) continue; // 只闪透明度的循环不管姿态
      const last = preset.enter.keyframes.at(-1);
      expect(
        same(last?.transform, first.transform),
        `${name}: ${last?.transform} → ${first.transform}`,
      ).toBe(true);
      expect(
        same(preset.loop.keyframes.at(-1)?.transform, first.transform) ||
          preset.loop.easing === "linear",
        name,
      ).toBe(true);
    }
  });

  it("按类名认出图标；标题栏前进后退、窗口按钮保留自己的 CSS", () => {
    expect(presetFor(["lumi-kinetic-settings", "size-4"])).toBe(ICON_PRESETS.settings);
    expect(presetFor(["lucide", "lucide-trash-2"])).toBe(ICON_PRESETS["trash-2"]);
    expect(presetFor(["lucide", "lucide-some-new-icon"])).toBe(DEFAULT_PRESET);
    expect(presetFor(["lucide", "lucide-chevron-left", "lumi-icon-back"])).toBe("none");
    expect(presetFor(["lucide", "lucide-x", "lumi-icon-close"])).toBe("none");
  });
});
