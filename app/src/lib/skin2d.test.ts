import { describe, expect, it } from "vitest";
import { closeEyes, PUPPET_PARTS, partPieces, piecesFor } from "./skin2d";

describe("2D 人物的贴图位置", () => {
  it("正面：玩家的右手在画面左边，经典 4 像素宽、纤细 3 像素宽", () => {
    const classic = piecesFor("classic", "front", false);
    const slim = piecesFor("slim", "front", false);
    const rightArm = (pieces: typeof classic) => pieces.find((p) => p.sx === 44 && p.sy === 20);
    expect(rightArm(classic)).toMatchObject({ w: 4, dx: 0, dy: 8 });
    expect(rightArm(slim)).toMatchObject({ w: 3, dx: 1, dy: 8 });
  });

  it("老格式（64×32）没有左手左脚，用右边的翻过来", () => {
    const legacy = piecesFor("classic", "front", true);
    const mirrored = legacy.filter((p) => p.mirror);
    expect(mirrored).toHaveLength(2);
    expect(mirrored.map((p) => [p.sx, p.dx])).toEqual([
      [44, 12],
      [4, 8],
    ]);
  });

  it("背面取的是背面那一格：纤细手臂的背面在 x = 51", () => {
    const back = piecesFor("slim", "back", false);
    expect(back.find((p) => p.sy === 20 && p.dx === 12)).toMatchObject({ sx: 51, w: 3 });
    expect(back.find((p) => p.sy === 8 && !p.overlay)).toMatchObject({ sx: 24, dx: 4 });
  });

  it("每一块都在 16×32 的画布里", () => {
    for (const model of ["classic", "slim"] as const) {
      for (const side of ["front", "back"] as const) {
        for (const piece of piecesFor(model, side, false)) {
          expect(piece.dx).toBeGreaterThanOrEqual(0);
          expect(piece.dx + piece.w).toBeLessThanOrEqual(16);
          expect(piece.dy + piece.h).toBeLessThanOrEqual(32);
        }
      }
    }
  });

  it("木偶按部位拆开：六个部位各两块，合起来正好是全身", () => {
    const parts = partPieces("slim", "front", false);
    const flat = PUPPET_PARTS.flatMap((part) => parts[part]);
    expect(flat).toEqual(piecesFor("slim", "front", false));
    expect(parts.rightArm[0]).toMatchObject({ sx: 44, dx: 1 });
    expect(parts.leftLeg[0]).toMatchObject({ dx: 8, dy: 20 });
  });
});

/** 8×8 的脸：皮肤色打底，第 3 行眉下色，眼睛画在指定的行 */
function face(eyeRows: number[]) {
  const data = new Uint8ClampedArray(8 * 8 * 4);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const i = (y * 8 + x) * 4;
      const brow = y === 3;
      data.set(brow ? [220, 180, 150, 255] : [230, 190, 160, 255], i);
      if (eyeRows.includes(y) && (x === 1 || x === 2 || x === 5 || x === 6)) {
        data.set(x === 2 || x === 5 ? [40, 60, 160, 255] : [250, 250, 250, 255], i);
      }
    }
  }
  return data;
}
const px = (data: Uint8ClampedArray, x: number, y: number) =>
  Array.from(data.slice((y * 8 + x) * 4, (y * 8 + x) * 4 + 4));

describe("眨眼的闭眼贴图", () => {
  it("一行眼睛：整行盖成眉下的颜色（经典眨眼，闭上后和睁眼一定不一样）", () => {
    const data = face([4]);
    expect(closeEyes(data)).toBe(1);
    for (const x of [0, 1, 2, 3, 5, 6]) expect(px(data, x, 4)).toEqual([220, 180, 150, 255]);
  });

  it("两行眼睛（二次元皮肤常见）：两行都闭上，睫毛线在下面那行", () => {
    const data = face([4, 5]);
    expect(closeEyes(data)).toBe(2);
    expect(px(data, 2, 4)).toEqual([220, 180, 150, 255]);
    expect(px(data, 2, 5)).toEqual([40, 60, 160, 255]);
    expect(px(data, 0, 5)).toEqual([220, 180, 150, 255]);
  });

  it("第 4 行认不出眼睛时不改", () => {
    const data = face([]);
    // 第 3 行也设成和第 4 行一样
    for (let x = 0; x < 8; x++) data.set([230, 190, 160, 255], (3 * 8 + x) * 4);
    const before = Array.from(data);
    expect(closeEyes(data)).toBe(0);
    expect(Array.from(data)).toEqual(before);
  });
});
