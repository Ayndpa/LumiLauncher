/// <reference types="node" />
// 令牌分层的门禁（docs/DESIGN.md 第 5 节「令牌四层」）：改 tokens.css 时守住这几条，改好的不会再丢。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { alphaOf, coverageOf, parseCssRules, tokensFor } from "@/lib/cssTokens";

// 测试环境不处理 CSS（`?raw` 会读成空串），直接读文件
const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

const rules = parseCssRules(css);
const LIGHT = '[data-theme="light"]';
const DARK = '[data-theme="dark"]';
const light = tokensFor(rules, LIGHT);
const dark = tokensFor(rules, DARK);
const root = tokensFor(rules, ":root");

describe("tokens.css 四层", () => {
  it("浅色、深色两块写的变量完全一致", () => {
    const onlyLight = [...light.keys()].filter((name) => !dark.has(name));
    const onlyDark = [...dark.keys()].filter((name) => !light.has(name));
    expect(onlyLight, "只在浅色里写了").toEqual([]);
    expect(onlyDark, "只在深色里写了").toEqual([]);
  });

  it("主题块只写语义层和材质层，基础层只在 :root", () => {
    const base =
      /^--(r|z|motion|icon|font|press|control-h|nav-beam-w|accent-[lch]|day-h|night-h)\b/;
    for (const name of [...light.keys(), ...dark.keys()]) {
      expect(base.test(name), `${name} 是基础层，应该写在 :root`).toBe(false);
    }
    for (const name of [
      "--r-panel",
      "--z-dialog",
      "--motion-page",
      "--accent-h",
      "--press-scale",
      "--press-scale-wide",
    ]) {
      expect(root.has(name), `${name} 应该在 :root`).toBe(true);
    }
  });

  it("依赖主色的变量都写在带 .accent-scope 的块里（局部换主色时整套跟着重算）", () => {
    for (const rule of rules) {
      const themed = rule.selectors.some((s) => s.startsWith("[data-theme"));
      if (!themed) continue;
      const scoped = rule.selectors.some((s) => s.endsWith(".accent-scope"));
      for (const [name, value] of rule.declarations) {
        if (!name.startsWith("--") || !/var\(--accent/.test(value)) continue;
        expect(scoped, `${rule.selectors.join(", ")} 里的 ${name} 用了主色，要挪到主色派生块`).toBe(
          true,
        );
      }
    }
  });

  it("组件层的选中、移到令牌两种主题同一份，并且在局部换主色的区域重算", () => {
    const component = rules.find(
      (rule) =>
        rule.selectors.includes("[data-theme]") &&
        rule.selectors.includes("[data-theme] .accent-scope"),
    );
    const names = component?.declarations.map(([name]) => name) ?? [];
    for (const name of ["--sel-bg", "--sel-fg", "--sel-edge", "--hover-bg", "--nav-beam"]) {
      expect(names, name).toContain(name);
    }
  });

  it("圆角只有五档加像素头像和同心内层", () => {
    const radii = [...root.keys()].filter((name) => name.startsWith("--r-")).sort();
    expect(radii).toEqual(
      [
        "--r-badge",
        "--r-dialog",
        "--r-panel",
        "--r-panel-inner",
        "--r-pill",
        "--r-pixel",
        "--r-row",
      ].sort(),
    );
  });

  it("删掉的旧令牌不再回来", () => {
    const gone = [
      "--motion-overlay",
      "--motion-ritual",
      "--motion-spring-sheet",
      "--specular-top-strong",
      "--z-backdrop",
      "--control-track",
      "--control-thumb-active",
      "--glass-hud",
      "--surface-hud",
      "--shadow-recessed",
      "--shadow-dialog",
      "--shadow-floating-glow",
      "--r-dialog-inner",
      "--r-control",
      "--r-cta",
      "--r-icon",
      "--r-tag",
      "--r-inner",
      "--r-item",
      "--hero-tint",
      "--mat-edge-shade",
      "--surface-elevated",
      "--shadow-card-hover",
    ];
    for (const name of gone) {
      expect(css.includes(`${name}:`), `${name} 已经删掉了`).toBe(false);
    }
  });

  it("global.css 零死 @keyframes（所有关键帧定义均有消费方）", () => {
    const globalCss = readFileSync(new URL("./global.css", import.meta.url), "utf8");
    const defined = [...globalCss.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1] ?? "");
    const bodyWithoutDefs = globalCss.replace(/@keyframes\s+[\w-]+\s*\{[\s\S]*?\n\}/g, "");
    const unused = defined.filter((name) => !new RegExp(`\\b${name}\\b`).test(bodyWithoutDefs));
    expect(unused, "存在未被引用的死 @keyframes").toEqual([]);
  });
});

describe("材质层（3.4）", () => {
  // 非首页内容板底色保持适当不透明度，兼顾可读性与背景景深
  it.each([
    ["浅色", light],
    ["深色", dark],
  ])("%s非首页的遮盖率落在 70–78%%", (_name, theme) => {
    const veil = alphaOf(theme.get("--backdrop-veil") ?? "");
    const panel = alphaOf(theme.get("--mat-panel-glass") ?? "");
    const coverage = coverageOf([veil, panel]);
    expect(coverage).toBeGreaterThanOrEqual(0.7);
    expect(coverage).toBeLessThanOrEqual(0.78);
  });

  it("首页不再整幅压色：没有 --hero-tint，托字的纱只在局部（lumi-hero-scrim）", () => {
    expect(css.includes("--hero-tint")).toBe(false);
    for (const theme of [light, dark]) {
      expect(theme.has("--hero-scrim-text")).toBe(true);
      expect(theme.has("--hero-scrim-edge")).toBe(true);
    }
  });

  it("凸起的材质发丝边上亮下暗，凹槽反过来", () => {
    for (const theme of [light, dark]) {
      for (const mat of ["float", "panel", "card"]) {
        expect(theme.has(`--mat-${mat}-edge-top`), `--mat-${mat}-edge-top`).toBe(true);
        expect(theme.has(`--mat-${mat}-edge-bottom`), `--mat-${mat}-edge-bottom`).toBe(true);
      }
      expect(theme.has("--mat-well-edge-top")).toBe(true);
      expect(theme.has("--mat-well-edge-bottom")).toBe(true);
    }
  });
});
