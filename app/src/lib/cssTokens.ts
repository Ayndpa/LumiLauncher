// 读 styles/tokens.css 的文本（测试里用 `?raw` 导入），拆成规则和声明。只给单测核对令牌用，界面代码不引用。
// 只认这个文件里出现的写法：顶层规则、@media / @supports 里套的规则、@property；不处理字符串里的花括号。

export interface CssRule {
  /** 选择器原文，多个选择器已拆开、去掉首尾空白 */
  selectors: string[];
  /** 套在哪些 @ 规则里（比如 "@media (prefers-reduced-motion: no-preference)"） */
  at: string[];
  /** 自定义属性和普通属性，按出现顺序 */
  declarations: [name: string, value: string][];
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** 按顶层的分号拆声明（括号里的分号、逗号不拆） */
function splitDeclarations(body: string): [string, string][] {
  const out: [string, string][] = [];
  let depth = 0;
  let start = 0;
  const push = (end: number) => {
    const text = body.slice(start, end).trim();
    start = end + 1;
    if (!text) return;
    const colon = text.indexOf(":");
    if (colon < 0) return;
    out.push([
      text.slice(0, colon).trim(),
      text
        .slice(colon + 1)
        .trim()
        .replace(/\s+/g, " "),
    ]);
  };
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === ";" && depth === 0) push(i);
  }
  push(body.length);
  return out;
}

export function parseCssRules(css: string): CssRule[] {
  const text = stripComments(css);
  const rules: CssRule[] = [];
  const walk = (source: string, at: string[]) => {
    let i = 0;
    while (i < source.length) {
      const open = source.indexOf("{", i);
      if (open < 0) break;
      const prelude = source.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < source.length && depth > 0) {
        if (source[j] === "{") depth++;
        else if (source[j] === "}") depth--;
        j++;
      }
      const body = source.slice(open + 1, j - 1);
      if (prelude.startsWith("@media") || prelude.startsWith("@supports")) {
        walk(body, [...at, prelude]);
      } else {
        rules.push({
          selectors: prelude.split(",").map((s) => s.trim().replace(/\s+/g, " ")),
          at,
          declarations: splitDeclarations(body),
        });
      }
      i = j;
    }
  };
  walk(text, []);
  return rules;
}

/** 某个选择器（比如 `[data-theme="dark"]`）上写的所有自定义属性：选择器列表里有它的规则都算 */
export function tokensFor(rules: CssRule[], selector: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const rule of rules) {
    if (rule.at.length > 0 || !rule.selectors.includes(selector)) continue;
    for (const [name, value] of rule.declarations) {
      if (name.startsWith("--")) out.set(name, value);
    }
  }
  return out;
}

/** 读 `oklch(91.4% 0.008 …)` 开头的亮度（0–1）和彩度；不是这种写法返回 null */
export function oklchLightness(value: string): { l: number; c: number } | null {
  const match = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)/.exec(value);
  if (!match) return null;
  const l = Number(match[1]) / (match[2] === "%" ? 100 : 1);
  return { l, c: Number(match[3]) };
}

/** 颜色值末尾的不透明度（`oklch(… / 0.55)` → 0.55）；没写就是 1 */
export function alphaOf(value: string): number {
  const match = value.match(/\/\s*([\d.]+)(%?)\s*\)\s*$/);
  if (!match) return 1;
  const n = Number(match[1]);
  return match[2] === "%" ? n / 100 : n;
}

/**
 * 几层半透明叠起来一共遮住了多少背后的世界（遮盖率）：1 − Π(1 − αᵢ)。
 * 非首页：整窗的纱（--backdrop-veil）+ 内容板的玻璃（--mat-panel-glass，高配档）。
 */
export function coverageOf(alphas: number[]): number {
  return 1 - alphas.reduce((rest, a) => rest * (1 - a), 1);
}
