import { AnimatePresence, animate, motion, useMotionValue } from "motion/react";
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { type MatTone, matToneOf } from "@/lib/matTone";

type Side = "right" | "bottom" | "top";

/**
 * 鼠标停一会儿（或键盘聚焦）弹出名字。只给只有图标的按钮用（侧栏、标题栏）。
 * 全启动器只用这一种提示，不用系统自带的灰色小框。
 *
 * 全应用只有一个提示框（挂在 `TooltipLayer`）：第一次出现等 200 毫秒；已经有提示开着、或刚收起不到 300 毫秒时
 * 换到相邻按钮是零延迟，提示框直接滑过去（不是每个按钮各弹一次）；离开后先等 80 毫秒，扫过一排图标时不闪。
 * 出现 200 毫秒减速、消失 140 毫秒加速。
 */

const COLD_DELAY = 200;
const WARM_WINDOW = 300;
const GRACE = 80;

interface TipState {
  label: string;
  side: Side;
  /** 提示框贴着的点（视口坐标）；配合 side 决定往哪边长 */
  x: number;
  y: number;
  tone: MatTone | undefined;
  /** 这次是从别的按钮滑过来的（不是重新出现） */
  slide: boolean;
}

let current: TipState | null = null;
let lastHiddenAt = 0;
let showTimer: number | undefined;
let hideTimer: number | undefined;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function anchorPoint(rect: DOMRect, side: Side): { x: number; y: number } {
  if (side === "right") return { x: rect.right + 8, y: rect.top + rect.height / 2 };
  if (side === "bottom") return { x: rect.right, y: rect.bottom + 6 };
  return { x: rect.right, y: rect.top - 6 };
}

function showTip(element: Element, label: string, side: Side) {
  window.clearTimeout(hideTimer);
  window.clearTimeout(showTimer);
  const open = () => {
    const point = anchorPoint(element.getBoundingClientRect(), side);
    current = { label, side, ...point, tone: matToneOf(element), slide: current !== null };
    emit();
  };
  const warm = current !== null || performance.now() - lastHiddenAt < WARM_WINDOW;
  if (warm) open();
  else showTimer = window.setTimeout(open, COLD_DELAY);
}

function hideTip(immediate = false) {
  window.clearTimeout(showTimer);
  window.clearTimeout(hideTimer);
  const close = () => {
    if (current) lastHiddenAt = performance.now();
    current = null;
    emit();
  };
  if (immediate) close();
  else hideTimer = window.setTimeout(close, GRACE);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function Tooltip({
  label,
  side = "right",
  children,
}: {
  label: string;
  side?: Side;
  children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => () => hideTip(true), []);
  return (
    // 只是转发悬停、聚焦，真正能点的按钮在里面
    <span
      ref={ref}
      className="relative flex"
      onMouseEnter={() => ref.current && showTip(ref.current, label, side)}
      onMouseLeave={() => hideTip()}
      onMouseDown={() => hideTip(true)}
      onFocus={() => ref.current && showTip(ref.current, label, side)}
      onBlur={() => hideTip()}
    >
      {children}
    </span>
  );
}

/** 往哪边长：右边的提示竖向居中，下 / 上的提示靠右对齐（贴着窗口右边也不会出界） */
const grow: Record<Side, string> = {
  right: "-translate-y-1/2",
  bottom: "-translate-x-full",
  top: "-translate-x-full -translate-y-full",
};
const enterFrom: Record<Side, { x?: number; y?: number }> = {
  right: { x: -4 },
  bottom: { y: -4 },
  top: { y: 4 },
};

/** 全应用唯一的提示框（App 里挂一次） */
export function TooltipLayer() {
  const tip = useSyncExternalStore(subscribe, () => current);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const shown = useRef(false);

  useEffect(() => {
    if (!tip) {
      shown.current = false;
      return;
    }
    if (tip.slide && shown.current) {
      // 换到相邻按钮：从上一个位置滑过去
      const opts = { duration: 0.18, ease: [0.4, 0, 0.2, 1] as const };
      const ax = animate(x, tip.x, opts);
      const ay = animate(y, tip.y, opts);
      return () => {
        ax.stop();
        ay.stop();
      };
    }
    x.set(tip.x);
    y.set(tip.y);
    shown.current = true;
  }, [tip, x, y]);

  return createPortal(
    <AnimatePresence>
      {tip && (
        <motion.div
          key="lumi-tooltip"
          className="pointer-events-none fixed top-0 left-0 z-(--z-toast)"
          style={{ x, y }}
        >
          <motion.span
            role="tooltip"
            data-mat={tip.tone}
            className={`lumi-mat-float block whitespace-nowrap rounded-control px-2.5 py-1 text-sm ${grow[tip.side]}`}
            initial={{ opacity: 0, scale: 0.96, ...enterFrom[tip.side] }}
            animate={{
              opacity: 1,
              scale: 1,
              x: 0,
              y: 0,
              transition: { duration: 0.2, ease: [0, 0, 0.2, 1] },
            }}
            exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }}
          >
            {tip.label}
          </motion.span>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
