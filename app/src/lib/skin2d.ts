// 按皮肤文件的像素画 2D 人物：账号弹层的人物、头像、流畅模式下的换皮肤预览都用它。
// 画在很小的画布上（头 8×8、全身 16×32），再用 CSS 放大、像素不糊（image-rendering: pixelated）。
// 皮肤贴图的格子位置是 Minecraft 公开的格式（64×64 新格式、64×32 老格式）。

import type { SkinModel } from "./bindings";

export type Side = "front" | "back";

/** 一块贴图：从皮肤的 (sx, sy) 取 w×h，画到人物的 (dx, dy)；`mirror` 左右翻（老格式的左手左脚用右边的翻过来） */
interface Piece {
  sx: number;
  sy: number;
  w: number;
  h: number;
  dx: number;
  dy: number;
  mirror?: boolean;
  /** 外层（帽子、外套、袖子、裤子），只有 64×64 的新格式有（帽子两种都有） */
  overlay?: boolean;
}

const cache = new Map<string, Promise<HTMLImageElement>>();

/** 读皮肤图片（同一张只读一次） */
export function loadSkinImage(url: string): Promise<HTMLImageElement> {
  let found = cache.get(url);
  if (!found) {
    found = new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("皮肤图片读不出来"));
      image.src = url;
    });
    cache.set(url, found);
    // 只留最近的几张（切账号来回看几张就够）
    if (cache.size > 16) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
  }
  return found;
}

/** 全身的贴图块（人物画布 16×32：头 8、身体 12、腿 12） */
function bodyPieces(model: SkinModel, side: Side, legacy: boolean): Piece[] {
  const arm = model === "slim" ? 3 : 4;
  if (side === "front") {
    // 正面：玩家的右手在画面左边
    return [
      { sx: 8, sy: 8, w: 8, h: 8, dx: 4, dy: 0 },
      { sx: 40, sy: 8, w: 8, h: 8, dx: 4, dy: 0, overlay: true },
      { sx: 20, sy: 20, w: 8, h: 12, dx: 4, dy: 8 },
      { sx: 20, sy: 36, w: 8, h: 12, dx: 4, dy: 8, overlay: true },
      { sx: 44, sy: 20, w: arm, h: 12, dx: 4 - arm, dy: 8 },
      { sx: 44, sy: 36, w: arm, h: 12, dx: 4 - arm, dy: 8, overlay: true },
      legacy
        ? { sx: 44, sy: 20, w: arm, h: 12, dx: 12, dy: 8, mirror: true }
        : { sx: 36, sy: 52, w: arm, h: 12, dx: 12, dy: 8 },
      { sx: 52, sy: 52, w: arm, h: 12, dx: 12, dy: 8, overlay: true },
      { sx: 4, sy: 20, w: 4, h: 12, dx: 4, dy: 20 },
      { sx: 4, sy: 36, w: 4, h: 12, dx: 4, dy: 20, overlay: true },
      legacy
        ? { sx: 4, sy: 20, w: 4, h: 12, dx: 8, dy: 20, mirror: true }
        : { sx: 20, sy: 52, w: 4, h: 12, dx: 8, dy: 20 },
      { sx: 4, sy: 52, w: 4, h: 12, dx: 8, dy: 20, overlay: true },
    ];
  }
  // 背面：玩家的右手在画面右边
  const armBack = 44 + arm + 4;
  return [
    { sx: 24, sy: 8, w: 8, h: 8, dx: 4, dy: 0 },
    { sx: 56, sy: 8, w: 8, h: 8, dx: 4, dy: 0, overlay: true },
    { sx: 32, sy: 20, w: 8, h: 12, dx: 4, dy: 8 },
    { sx: 32, sy: 36, w: 8, h: 12, dx: 4, dy: 8, overlay: true },
    { sx: armBack, sy: 20, w: arm, h: 12, dx: 12, dy: 8 },
    { sx: armBack, sy: 36, w: arm, h: 12, dx: 12, dy: 8, overlay: true },
    legacy
      ? { sx: armBack, sy: 20, w: arm, h: 12, dx: 4 - arm, dy: 8, mirror: true }
      : { sx: 36 + arm + 4, sy: 52, w: arm, h: 12, dx: 4 - arm, dy: 8 },
    { sx: 52 + arm + 4, sy: 52, w: arm, h: 12, dx: 4 - arm, dy: 8, overlay: true },
    { sx: 12, sy: 20, w: 4, h: 12, dx: 8, dy: 20 },
    { sx: 12, sy: 36, w: 4, h: 12, dx: 8, dy: 20, overlay: true },
    legacy
      ? { sx: 12, sy: 20, w: 4, h: 12, dx: 4, dy: 20, mirror: true }
      : { sx: 28, sy: 52, w: 4, h: 12, dx: 4, dy: 20 },
    { sx: 12, sy: 52, w: 4, h: 12, dx: 4, dy: 20, overlay: true },
  ];
}

function drawPieces(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  pieces: Piece[],
  legacy: boolean,
) {
  ctx.imageSmoothingEnabled = false;
  for (const piece of pieces) {
    // 老格式只有帽子这一层外层（y < 32）
    if (piece.overlay && legacy && piece.sy >= 32) continue;
    if (piece.mirror) {
      ctx.save();
      ctx.translate(piece.dx + piece.w, piece.dy);
      ctx.scale(-1, 1);
      ctx.drawImage(image, piece.sx, piece.sy, piece.w, piece.h, 0, 0, piece.w, piece.h);
      ctx.restore();
    } else {
      ctx.drawImage(
        image,
        piece.sx,
        piece.sy,
        piece.w,
        piece.h,
        piece.dx,
        piece.dy,
        piece.w,
        piece.h,
      );
    }
  }
}

/** 全身画到 16×32 的画布上 */
export function drawBody(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  model: SkinModel,
  side: Side,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = 16;
  canvas.height = 32;
  ctx.clearRect(0, 0, 16, 32);
  const legacy = image.naturalHeight < 64;
  drawPieces(ctx, image, bodyPieces(model, side, legacy), legacy);
}

/** 头（脸 + 帽子那层）画到 8×8 的画布上 */
export function drawHead(canvas: HTMLCanvasElement, image: HTMLImageElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = 8;
  canvas.height = 8;
  ctx.clearRect(0, 0, 8, 8);
  drawPieces(
    ctx,
    image,
    [
      { sx: 8, sy: 8, w: 8, h: 8, dx: 0, dy: 0 },
      { sx: 40, sy: 8, w: 8, h: 8, dx: 0, dy: 0, overlay: true },
    ],
    image.naturalHeight < 64,
  );
}

/** 测试用：某一面要从皮肤的哪些位置取（只看位置，不画） */
export function piecesFor(model: SkinModel, side: Side, legacy: boolean) {
  return bodyPieces(model, side, legacy);
}

// ---- 首页 2D 木偶：按部位拆开画，各自绕关节转 ----

export type PuppetPart = "head" | "body" | "rightArm" | "leftArm" | "rightLeg" | "leftLeg";
export const PUPPET_PARTS: PuppetPart[] = [
  "head",
  "body",
  "rightArm",
  "leftArm",
  "rightLeg",
  "leftLeg",
];

/** 正面全身按部位分组（每组：本体 + 外层；位置仍是 16×32 画布上的位置） */
export function partPieces(
  model: SkinModel,
  side: Side,
  legacy: boolean,
): Record<PuppetPart, Piece[]> {
  const all = bodyPieces(model, side, legacy);
  return {
    head: all.slice(0, 2),
    body: all.slice(2, 4),
    rightArm: all.slice(4, 6),
    leftArm: all.slice(6, 8),
    rightLeg: all.slice(8, 10),
    leftLeg: all.slice(10, 12),
  };
}

/** 一个部位画到 16×32 的画布上（其余地方透明，几块画布叠在一起就是全身） */
export function drawPart(
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  pieces: Piece[],
  legacy: boolean,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = 16;
  canvas.height = 32;
  ctx.clearRect(0, 0, 16, 32);
  drawPieces(ctx, source, pieces, legacy);
}

/**
 * 闭眼：脸是 8×8 的 RGBA（行优先）。眼睛在第 4 行（有的皮肤是 4、5 两行）。
 * 眼睛那几行换成眉下那一行的颜色；两行的眼睛在下面那行、原来是眼睛的格子上画一道最深的颜色当睫毛线。
 * 原地改 `face`，返回闭了几行（0 表示认不出眼睛、没改）。
 */
export function closeEyes(face: Uint8ClampedArray): number {
  const at = (x: number, y: number) => (y * 8 + x) * 4;
  const diff = (x: number, y1: number, y2: number) => {
    const a = at(x, y1);
    const b = at(x, y2);
    return (
      Math.abs((face[a] ?? 0) - (face[b] ?? 0)) +
      Math.abs((face[a + 1] ?? 0) - (face[b + 1] ?? 0)) +
      Math.abs((face[a + 2] ?? 0) - (face[b + 2] ?? 0))
    );
  };
  const rowDiff = (y1: number, y2: number) => {
    let sum = 0;
    for (let x = 0; x < 8; x++) sum += diff(x, y1, y2);
    return sum;
  };
  // 第 4 行和上一行几乎一样：这张皮肤的眼睛不在常规位置，不动它
  if (rowDiff(4, 3) < 60) return 0;
  const rows = rowDiff(4, 5) < rowDiff(5, 6) ? [4, 5] : [4];
  const bottom = rows[rows.length - 1] ?? 4;
  // 原来是眼睛的格子（和眉下那一行差得多）、以及其中最深的颜色
  const eye: boolean[] = [];
  let darkest = -1;
  let darkLum = Number.POSITIVE_INFINITY;
  for (let x = 0; x < 8; x++) {
    const isEye = rows.some((y) => diff(x, y, 3) > 90);
    eye.push(isEye);
    for (const y of rows) {
      const i = at(x, y);
      const lum = (face[i] ?? 0) * 0.3 + (face[i + 1] ?? 0) * 0.59 + (face[i + 2] ?? 0) * 0.11;
      if (isEye && lum < darkLum) {
        darkLum = lum;
        darkest = i;
      }
    }
  }
  // 一行的眼睛：直接盖成眼皮（经典的眨眼）；两行的才在下面那行留一道睫毛线
  const lash =
    rows.length > 1 && darkest >= 0 ? Array.from(face.slice(darkest, darkest + 4)) : null;
  for (let x = 0; x < 8; x++) {
    const lid = Array.from(face.slice(at(x, 3), at(x, 3) + 4));
    for (const y of rows) face.set(lid, at(x, y));
    if (lash && eye[x]) face.set(lash, at(x, bottom));
  }
  return rows.length;
}

/** 生成一张闭眼的皮肤（只改脸那一层；帽子层盖住眼睛的皮肤看起来不变，正好） */
export function makeBlinkSkin(image: HTMLImageElement): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  const face = ctx.getImageData(8, 8, 8, 8);
  if (closeEyes(face.data) === 0) return null;
  ctx.putImageData(face, 8, 8);
  return canvas;
}
