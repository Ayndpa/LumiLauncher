// 首页压暗 / 发白检查（Lumi 3.4 阶段 2「首页的纱重做」）：拿封面原图和首页截图逐区域比亮度、彩度、明暗反差。
//
//   node scripts/visual/hero-check.mjs --original <封面.png> --shot <首页截图.png> [--json]
//
// 原图按首页的排法还原：铺满窗口（object-cover）再放大 1.045 居中裁切，缩到截图同样大小后逐区域统计。
// 两张都要是 PNG（截图矩阵、窗口截图本来就是；封面是 JPEG 时先自己转一下）。
// 「画面中间」一行和原图的差应在 5% 以内（不合格时退出码为 1）；整幅、底部、侧栏那几行包含托字的纱，
// 本来就会暗一些，只列出来看（用户 2026-11-30 定：左下托世界名那团保持现在的大小）。
import { readFileSync } from "node:fs";
import { decodePng } from "./matrix.mjs";

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const originalPath = arg("--original");
const shotPath = arg("--shot");
if (!originalPath || !shotPath) {
  console.error("用法：node scripts/visual/hero-check.mjs --original <封面.png> --shot <首页截图.png> [--json]");
  process.exit(2);
}

const original = decodePng(readFileSync(originalPath));
const shot = decodePng(readFileSync(shotPath));
if (!original || !shot) {
  console.error("读不了 PNG：两张都要是 8 位 PNG");
  process.exit(2);
}
const W = shot.width;
const H = shot.height;

// 首页的排法：object-cover 铺满，外层再 scale(1.045)，都以中心为原点
const cover = Math.max(W / original.width, H / original.height) * 1.045;
const offsetX = (W - original.width * cover) / 2;
const offsetY = (H - original.height * cover) / 2;
function sourceAt(x, y) {
  const sx = Math.min(original.width - 1, Math.max(0, Math.floor((x - offsetX) / cover)));
  const sy = Math.min(original.height - 1, Math.max(0, Math.floor((y - offsetY) / cover)));
  const i = (sy * original.width + sx) * 4;
  return [original.rgba[i], original.rgba[i + 1], original.rgba[i + 2]];
}
function shotAt(x, y) {
  const i = (y * W + x) * 4;
  return [shot.rgba[i], shot.rgba[i + 1], shot.rgba[i + 2]];
}

const toLinear = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
function oklab(r, g, b) {
  const R = toLinear(r);
  const G = toLinear(g);
  const B = toLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** 一块区域的亮度 L、彩度 C、明暗反差（L 的标准差），都乘 100 */
function stats(get, [x0, y0, x1, y1]) {
  let n = 0;
  let sumL = 0;
  let sumL2 = 0;
  let sumC = 0;
  for (let y = Math.round(y0 * H); y < Math.round(y1 * H); y += 2) {
    for (let x = Math.round(x0 * W); x < Math.round(x1 * W); x += 2) {
      const [L, a, b] = oklab(...get(x, y));
      sumL += L;
      sumL2 += L * L;
      sumC += Math.hypot(a, b);
      n++;
    }
  }
  const mean = sumL / n;
  return {
    L: mean * 100,
    C: (sumC / n) * 100,
    S: Math.sqrt(Math.max(0, sumL2 / n - mean * mean)) * 100,
  };
}

// 区域按窗口比例给（左、上、右、下），避开世界名和开始游戏本身
const REGIONS = [
  ["画面中间", [0.33, 0.25, 0.67, 0.56], true],
  ["整幅", [0, 0, 1, 1], false],
  ["底部中间", [0.38, 0.7, 0.7, 1], false],
  ["侧栏那一条", [0, 0.12, 0.05, 0.7], false],
  ["标题栏那一条", [0.33, 0, 0.67, 0.05], false],
];

const rows = REGIONS.map(([name, box, strict]) => {
  const a = stats(sourceAt, box);
  const b = stats(shotAt, box);
  const dL = (b.L - a.L) / a.L;
  const dC = a.C > 0.5 ? (b.C - a.C) / a.C : 0;
  return { name, strict, original: a, shot: b, dL, dC, ok: !strict || (Math.abs(dL) <= 0.05 && Math.abs(dC) <= 0.05) };
});

if (args.includes("--json")) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  const f = (v) => v.toFixed(1).padStart(5);
  const pct = (v) => `${v >= 0 ? "+" : ""}${(v * 100).toFixed(0)}%`.padStart(5);
  console.log("区域 | 原图 亮度 / 彩度 / 反差 | 首页 亮度 / 彩度 / 反差 | 亮度差 彩度差");
  for (const r of rows) {
    console.log(
      `${r.name.padEnd(7, "　")}|${f(r.original.L)}${f(r.original.C)}${f(r.original.S)} |${f(r.shot.L)}${f(r.shot.C)}${f(r.shot.S)} | ${pct(r.dL)} ${pct(r.dC)}${r.strict ? (r.ok ? "  ✓" : "  ✗ 超过 5%") : ""}`,
    );
  }
}
process.exitCode = rows.every((r) => r.ok) ? 0 : 1;
