// 图标的线宽（docs/DESIGN.md 第 5 节「图标」）：让线宽永远是整数个物理像素。
// 屏幕缩放（Windows 125%、150%）或界面缩放（设置里 85%–125%，用的是 WebView 缩放，会改 devicePixelRatio）
// 变了就重新算，写到根元素的几个变量上：
// - --lumi-stroke-20：20 / 24 网格（侧栏、标题栏、按钮主图标、大入口），物理线宽 round(1.9 × dpr)；
// - --lumi-stroke-16：16 / 12 网格（行内、列表、菜单、角标），物理线宽 max(1, round(1.25 × dpr))；
// - --lumi-stroke-hair：一根物理像素（窗口三键的 10×10 矢量，跟 Windows 自己的一样细）。
// 100% 和 200% 每根直线都能落满整列像素；125%、150% 一个 CSS 像素不是整数个物理像素，线宽是整数了，
// 但线的位置有相位差，做不到每根都对齐（曲线、斜线本来就要抗锯齿）。

export type StrokeGrid = 12 | 16 | 20 | 24;

/** 每种网格目标多少「CSS 像素当量」的线宽（乘上缩放比例再取整成物理像素） */
const TARGET: Record<StrokeGrid, number> = { 12: 1.25, 16: 1.25, 20: 1.9, 24: 1.9 };

/** 在这个缩放比例下，这种网格的线宽要写多少 CSS 像素（整数个物理像素，至少 1 个） */
export function strokeFor(grid: StrokeGrid, dpr: number): number {
  const ratio = dpr > 0 ? dpr : 1;
  const physical = Math.max(1, Math.round(TARGET[grid] * ratio));
  return physical / ratio;
}

/** 一根物理像素有多少 CSS 像素 */
export function hairlineFor(dpr: number): number {
  return 1 / (dpr > 0 ? dpr : 1);
}

/** 写到 CSS 变量里的值：最多 4 位小数（1.6667px 这种，浏览器会按物理像素取整） */
function px(value: number): string {
  return `${Number(value.toFixed(4))}px`;
}

export function installIconStroke(): () => void {
  let query: MediaQueryList | null = null;
  const apply = () => {
    const dpr = window.devicePixelRatio || 1;
    const root = document.documentElement.style;
    root.setProperty("--lumi-stroke-20", px(strokeFor(20, dpr)));
    root.setProperty("--lumi-stroke-16", px(strokeFor(16, dpr)));
    root.setProperty("--lumi-stroke-hair", px(hairlineFor(dpr)));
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
