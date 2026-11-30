// 自绘图标的线宽（docs/DESIGN.md 第 5 节「图标」）：让线宽永远是整数个物理像素。
// 20 网格目标 2 个物理像素、16 网格目标 1 个；屏幕缩放（Windows 125%、150%）或界面缩放（设置里 85%–125%，
// 用的是 WebView 缩放，会改 devicePixelRatio）变了就重新算，写到根元素的 --lumi-stroke-20 / --lumi-stroke-16。

/** 在这个缩放比例下，`base` 个物理像素宽的线要写多少 CSS 像素（四舍五入到整数个物理像素，正好 .5 时取小的） */
export function strokeFor(base: number, dpr: number): number {
  const ratio = dpr > 0 ? dpr : 1;
  const physical = Math.max(1, Math.round(base * ratio - 0.001));
  return physical / ratio;
}

export function installIconStroke(): () => void {
  let query: MediaQueryList | null = null;
  const apply = () => {
    const dpr = window.devicePixelRatio || 1;
    const root = document.documentElement.style;
    root.setProperty("--lumi-stroke-20", `${strokeFor(2, dpr)}px`);
    root.setProperty("--lumi-stroke-16", `${strokeFor(1, dpr)}px`);
  };
  // 缩放比例一变，这个媒体查询就不再成立：重算并换一个新的查询盯着
  const onChange = () => {
    apply();
    watch();
  };
  const watch = () => {
    query?.removeEventListener("change", onChange);
    query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    query.addEventListener("change", onChange);
  };
  apply();
  watch();
  return () => {
    query?.removeEventListener("change", onChange);
  };
}
