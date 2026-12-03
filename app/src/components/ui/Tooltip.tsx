import { AnimatePresence, m, useReducedMotionConfig } from "motion/react";
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { duration, ease } from "@/lib/motion";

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
const VIEWPORT_PAD = 8;

interface TipState {
  id: string;
  anchor: Element;
  label: string;
  side: Side;
  /** 提示框贴着的点（视口坐标）；配合 side 决定往哪边长 */
  x: number;
  y: number;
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
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  if (side === "right") {
    return {
      x: Math.min(vw - VIEWPORT_PAD, Math.max(VIEWPORT_PAD, rect.right + 8)),
      y: Math.min(vh - VIEWPORT_PAD, Math.max(VIEWPORT_PAD, rect.top + rect.height / 2)),
    };
  }
  if (side === "bottom") {
    return {
      x: Math.min(vw - VIEWPORT_PAD, Math.max(VIEWPORT_PAD, rect.right)),
      y: Math.min(vh - VIEWPORT_PAD, Math.max(VIEWPORT_PAD, rect.bottom + 6)),
    };
  }
  return {
    x: Math.min(vw - VIEWPORT_PAD, Math.max(VIEWPORT_PAD, rect.right)),
    y: Math.min(vh - VIEWPORT_PAD, Math.max(VIEWPORT_PAD, rect.top - 6)),
  };
}

function showTip(element: Element, id: string, label: string, side: Side) {
  window.clearTimeout(hideTimer);
  window.clearTimeout(showTimer);
  const open = () => {
    const point = anchorPoint(element.getBoundingClientRect(), side);
    current = { id, anchor: element, label, side, ...point, slide: current !== null };
    emit();
  };
  const warm = current !== null || performance.now() - lastHiddenAt < WARM_WINDOW;
  if (warm) open();
  else showTimer = window.setTimeout(open, COLD_DELAY);
}

function hideTip(immediate = false, owner?: Element | null) {
  if (owner && current && current.anchor !== owner) return;
  window.clearTimeout(showTimer);
  window.clearTimeout(hideTimer);
  const close = () => {
    if (owner && current && current.anchor !== owner) return;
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
  const tipId = useId();
  const isActive = useSyncExternalStore(
    subscribe,
    () => current?.id === tipId,
    () => false,
  );
  useEffect(() => {
    const el = ref.current;
    return () => hideTip(true, el);
  }, []);
  return (
    // 只是转发悬停、聚焦，真正能点的按钮在里面
    <span
      ref={ref}
      aria-describedby={isActive ? tipId : undefined}
      className="relative flex"
      onMouseEnter={() => ref.current && showTip(ref.current, tipId, label, side)}
      onMouseLeave={() => hideTip(false, ref.current)}
      onMouseDown={() => hideTip(true, ref.current)}
      onFocus={() => ref.current && showTip(ref.current, tipId, label, side)}
      onBlur={() => hideTip(false, ref.current)}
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
  const reduced = useReducedMotionConfig();
  const boxRef = useRef<HTMLDivElement>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);
  const shown = useRef(false);

  // Escape 键即时收起提示框
  useEffect(() => {
    if (!tip) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") hideTip(true);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [tip]);

  // 滑行定位与视口边界夹紧：纯原生 CSS transform（零 Motion animate() 包体），尊重减动效
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!tip || !box) {
      shown.current = false;
      return;
    }
    let tx = tip.x;
    let ty = tip.y;
    const bubble = bubbleRef.current;
    if (bubble && typeof window !== "undefined") {
      const rect = bubble.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (tip.side === "right") {
        if (tx + rect.width > vw - VIEWPORT_PAD)
          tx = Math.max(VIEWPORT_PAD, vw - VIEWPORT_PAD - rect.width);
        const half = rect.height / 2;
        ty = Math.min(vh - VIEWPORT_PAD - half, Math.max(VIEWPORT_PAD + half, ty));
      } else {
        if (tx - rect.width < VIEWPORT_PAD) tx = VIEWPORT_PAD + rect.width;
        if (tx > vw - VIEWPORT_PAD) tx = vw - VIEWPORT_PAD;
        if (tip.side === "bottom" && ty + rect.height > vh - VIEWPORT_PAD) {
          ty = Math.max(VIEWPORT_PAD, vh - VIEWPORT_PAD - rect.height);
        }
        if (tip.side === "top" && ty - rect.height < VIEWPORT_PAD) {
          ty = VIEWPORT_PAD + rect.height;
        }
      }
    }
    const shouldSlide = tip.slide && shown.current && !reduced;
    box.style.transition = shouldSlide
      ? `transform ${Math.round(duration.toggle * 1000)}ms cubic-bezier(0.4, 0, 0.2, 1)`
      : "none";
    box.style.transform = `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0)`;
    shown.current = true;
  }, [tip, reduced]);

  return createPortal(
    <AnimatePresence>
      {tip && (
        <div
          ref={boxRef}
          key="lumi-tooltip"
          className="pointer-events-none fixed top-0 left-0 z-(--z-toast)"
          style={{
            transform: `translate3d(${Math.round(tip.x)}px, ${Math.round(tip.y)}px, 0)`,
          }}
        >
          <m.span
            ref={bubbleRef}
            id={tip.id}
            role="tooltip"
            className={`lumi-mat-float block whitespace-nowrap rounded-pill px-2.5 py-1 text-sm ${grow[tip.side]}`}
            initial={{
              opacity: 0,
              scale: reduced ? 1 : 0.96,
              ...(reduced ? {} : enterFrom[tip.side]),
            }}
            animate={{
              opacity: 1,
              scale: 1,
              x: 0,
              y: 0,
              transition: reduced
                ? { duration: 0.08 }
                : { duration: duration.overlay, ease: ease.out },
            }}
            exit={{
              opacity: 0,
              scale: reduced ? 1 : 0.96,
              transition: reduced
                ? { duration: 0.06 }
                : { duration: duration.press, ease: ease.in },
            }}
          >
            {tip.label}
          </m.span>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
