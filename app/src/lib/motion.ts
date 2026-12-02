// 动效令牌的 JS 版本，和 styles/tokens.css 保持一致。组件里只许用这里的值。
import type { Transition } from "motion/react";

/** 时长（秒） */
export const duration = {
  press: 0.1,
  toggle: 0.18,
  overlay: 0.22,
  enter: 0.26,
  page: 0.34,
  ritual: 0.36,
  /** 昼夜虹膜：起步柔、收尾长，配一圈柔和的边（lib/interactions.ts）；600 太慢、360 是「假快感」，用户定 450 */
  iris: 0.45,
} as const;

/** 缓动曲线 */
export const ease = {
  out: [0.22, 1, 0.36, 1],
  in: [0.4, 0, 1, 1],
  inOut: [0.65, 0, 0.35, 1],
  /** 切页与大面积缩放专用柔和曲线：起步柔不假快、中段稳稳铺开、尾段绵长落位 */
  smooth: [0.22, 0.88, 0.32, 1],
  /**
   * 昼夜虹膜（正弦缓出）：圆的面积按半径平方长，这条曲线让面积接近匀速铺开、起步柔、收尾长，
   * 不会像强缓出那样一下冲满（原来 360ms 的「假快感」），也不会中段炸开
   */
  iris: [0.39, 0.575, 0.565, 1],
} as const;

/** 六档命名物理弹簧（保留 snappy / gentle 兼容别名） */
export const spring = {
  snap: { type: "spring", stiffness: 560, damping: 36, mass: 0.85 },
  silky: { type: "spring", stiffness: 300, damping: 32, mass: 1.0 },
  magnetic: { type: "spring", stiffness: 220, damping: 20, mass: 0.6 },
  float: { type: "spring", stiffness: 140, damping: 22, mass: 1.1 },
  ritual: { type: "spring", stiffness: 380, damping: 26, mass: 1.0 },
  sheet: { type: "spring", stiffness: 420, damping: 38, mass: 0.95 },
  // 向下兼容别名
  gentle: { type: "spring", stiffness: 300, damping: 32, mass: 1.0 },
  snappy: { type: "spring", stiffness: 560, damping: 36, mass: 0.85 },
} as const satisfies Record<string, Transition>;

/** 对数交错延迟上限：保证列表再长也不让后续条目傻等 */
export function staggerDelay(index: number): number {
  return Math.min(Math.max(0, index) * 0.028, 0.18);
}

/** 路由层级深度：首页 0，平级列表 1，详情页 2。用于判断下钻与返回方向。 */
export type RouteDirection = "peer" | "forward" | "back";

export function routeDepth(pathname: string): number {
  return pathname.split("/").filter(Boolean).length;
}

export function routeDirection(from: string, to: string): RouteDirection {
  const fromDepth = routeDepth(from);
  const toDepth = routeDepth(to);
  if (fromDepth === 0 || toDepth === 0 || fromDepth === toDepth) return "peer";
  return toDepth > fromDepth ? "forward" : "back";
}

/**
 * 页面切换：使用完整 transform 驱动合成器缩放与位移，起步柔和不假快，退场首帧立即阻断点击。
 */
export const pageVariants = (reduceMotion: boolean | null) => ({
  initial: (direction: RouteDirection = "peer") => ({
    opacity: 0,
    transform: reduceMotion
      ? "none"
      : direction === "forward"
        ? "translateX(24px) scale(0.98)"
        : direction === "back"
          ? "translateX(-24px) scale(0.98)"
          : "translateY(14px) scale(0.96)",
  }),
  animate: {
    opacity: 1,
    transform: "none",
    transition: reduceMotion ? { duration: 0 } : { duration: 0.38, ease: ease.smooth },
  },
  exit: (direction: RouteDirection = "peer") => ({
    opacity: 0,
    pointerEvents: "none" as const,
    transform: reduceMotion
      ? "none"
      : direction === "forward"
        ? "translateX(-12px) scale(0.985)"
        : direction === "back"
          ? "translateX(12px) scale(0.985)"
          : "scale(0.98)",
    transition: {
      duration: direction === "peer" ? 0.2 : duration.toggle,
      ease: ease.in,
    },
  }),
});

/** 保留旧函数签名，供单测与静态调用便捷使用。 */
export const pageTransition = (
  reduceMotion: boolean | null,
  direction: RouteDirection = "peer",
) => {
  const variants = pageVariants(reduceMotion);
  return {
    initial: variants.initial(direction),
    animate: variants.animate,
    exit: variants.exit(direction),
  };
};
