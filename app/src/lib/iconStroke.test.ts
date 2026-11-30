import { describe, expect, it } from "vitest";
import { hairlineFor, type StrokeGrid, strokeFor } from "./iconStroke";

/** [缩放比例, 20 / 24 网格的物理线宽, 16 / 12 网格的物理线宽]（docs/DESIGN.md 第 5 节「图标」查表） */
const TABLE: [dpr: number, wide: number, narrow: number][] = [
  [1, 2, 1],
  [1.25, 2, 2],
  [1.5, 3, 2],
  [1.75, 3, 2],
  [2, 4, 3],
  // 界面缩放 85% / 90% 叠在 100% 屏幕上
  [0.85, 2, 1],
  [0.9, 2, 1],
];

describe("图标线宽", () => {
  it("按缩放比例查表：线宽永远是整数个物理像素", () => {
    for (const [dpr, wide, narrow] of TABLE) {
      for (const grid of [20, 24] as StrokeGrid[]) {
        expect(strokeFor(grid, dpr) * dpr, `${grid} 网格 @${dpr}`).toBeCloseTo(wide, 6);
      }
      for (const grid of [16, 12] as StrokeGrid[]) {
        expect(strokeFor(grid, dpr) * dpr, `${grid} 网格 @${dpr}`).toBeCloseTo(narrow, 6);
      }
    }
  });

  it("100% 时 20 网格 2px、16 网格 1px；150% 时 16 网格不再细到 0.667px", () => {
    expect(strokeFor(20, 1)).toBe(2);
    expect(strokeFor(16, 1)).toBe(1);
    expect(strokeFor(16, 1.5)).toBeCloseTo(4 / 3, 6);
    expect(strokeFor(20, 1.25)).toBeCloseTo(1.6, 6);
  });

  it("CSS 像素当量不偏离目标太多（看起来不会忽粗忽细）", () => {
    for (const [dpr] of TABLE) {
      expect(strokeFor(20, dpr)).toBeGreaterThanOrEqual(1.6);
      expect(strokeFor(20, dpr)).toBeLessThanOrEqual(2.36);
      expect(strokeFor(16, dpr)).toBeGreaterThanOrEqual(1);
      expect(strokeFor(16, dpr)).toBeLessThanOrEqual(1.6);
    }
  });

  it("发丝线是一根物理像素；缩放比例拿不到时按 1 算", () => {
    expect(hairlineFor(1.5) * 1.5).toBeCloseTo(1, 6);
    expect(strokeFor(20, 0)).toBe(2);
    expect(hairlineFor(0)).toBe(1);
  });
});
