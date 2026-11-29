// 导出图片（分享卡、周报卡、成长相册）在画布上画，画布不认识 CSS 变量。
// 这里在页面里放一个看不见的探针元素，按导出图选的深色 / 浅色挂上 data-theme，
// 让浏览器把令牌（tokens.css 里的 --share-* / --report-* / --export-* 等）算成真正的颜色再交给画布。
// 这样组件里不写颜色字面量，换配色只改 tokens.css。

export type CanvasTheme = "dark" | "light";

/** 当前界面用的是深色还是浅色 */
export function documentTheme(): CanvasTheme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/**
 * 把一组 CSS 颜色表达式（可以是 `var(--x)`、`color-mix(...)`）按指定主题算成画布能用的颜色字符串。
 * 算不出来的（令牌没定义）会得到透明色，不会抛错。
 */
export function readCanvasColors<K extends string>(
  theme: CanvasTheme,
  expressions: Record<K, string>,
): Record<K, string> {
  const host = document.createElement("div");
  host.dataset.theme = theme;
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:fixed;left:-9999px;top:0;visibility:hidden;pointer-events:none";
  const probe = document.createElement("span");
  host.append(probe);
  document.body.append(host);
  try {
    const out = {} as Record<K, string>;
    for (const key of Object.keys(expressions) as K[]) {
      probe.style.color = "";
      probe.style.color = expressions[key];
      out[key] = getComputedStyle(probe).color;
    }
    return out;
  } finally {
    host.remove();
  }
}
