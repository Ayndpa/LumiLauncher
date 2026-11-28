// Lumi 2.0 精密光学微交互原语：轻磁吸、容器级 1px 追光边框、原生 ViewTransition 昼夜虹膜转场。
import { type MotionValue, useMotionValue, useSpring } from "motion/react";
import { type PointerEvent as ReactPointerEvent, type RefObject, useCallback, useRef } from "react";
import { flushSync } from "react-dom";
import { spring } from "./motion";
import { playLumiSound } from "./sound";

function isHighTierMotion(): boolean {
  if (typeof document === "undefined") return false;
  const ds = document.documentElement.dataset;
  if (ds.fx !== "rich" || ds.gpuTier !== "high" || ds.reduceMotion === "true") return false;
  if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return false;
  }
  return true;
}

function isIrisAllowed(): boolean {
  if (typeof document === "undefined") return false;
  const ds = document.documentElement.dataset;
  if (ds.fx !== "rich" || ds.reduceMotion === "true") return false;
  if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return false;
  }
  return true;
}

/**
 * 轻磁吸交互（仅 data-gpu-tier="high" 且非减动效时激活）：
 * 返回直接绑定于 motion 元素的阻尼弹簧 x / y MotionValue，最大偏移 ±maxPx。
 */
export function useMagnetic(maxPx = 4): {
  x: MotionValue<number>;
  y: MotionValue<number>;
  handlers: {
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerLeave: () => void;
  };
} {
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const x = useSpring(rawX, spring.magnetic);
  const y = useSpring(rawY, spring.magnetic);

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (!isHighTierMotion()) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      const ny = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
      rawX.set(Math.max(-1, Math.min(1, nx)) * maxPx);
      rawY.set(Math.max(-1, Math.min(1, ny)) * maxPx);
    },
    [maxPx, rawX, rawY],
  );

  const onPointerLeave = useCallback(() => {
    rawX.set(0);
    rawY.set(0);
  }, [rawX, rawY]);

  return { x, y, handlers: { onPointerMove, onPointerLeave } };
}

/**
 * 容器级单 pointermove + rAF 节流，更新局部 --mx / --my 供 .lumi-specular-card 1px 液态高光边框使用。
 * 严禁用于虚拟滚动长列表行。
 */
export function useSpecularBorder<T extends HTMLElement>(ref: RefObject<T | null>) {
  const rafRef = useRef<number>(0);

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<T>) => {
      if (!isHighTierMotion() || !ref.current) return;
      const clientX = event.clientX;
      const clientY = event.clientY;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        const el = ref.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px = (((clientX - rect.left) / rect.width) * 100).toFixed(1);
        const py = (((clientY - rect.top) / rect.height) * 100).toFixed(1);
        el.style.setProperty("--mx", `${px}%`);
        el.style.setProperty("--my", `${py}%`);
      });
    },
    [ref],
  );

  const onPointerLeave = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  }, []);

  return { onPointerMove, onPointerLeave };
}

/**
 * 昼夜虹膜 / 斜向晨昏光束转场：
 * 若传入点击事件（按钮坐标），以按钮中心向窗口最远角展开 360ms 圆形虹膜；
 * 否则回退直接更新或斜向光束。低配 / 减动效模式零开销直切。
 */
export function useThemeIris() {
  return useCallback((applyChange: () => void, origin?: { clientX: number; clientY: number }) => {
    playLumiSound("themeIris");
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => {
        ready: Promise<void>;
      };
    };
    if (!isIrisAllowed() || typeof doc.startViewTransition !== "function") {
      applyChange();
      return;
    }
    const x = origin?.clientX ?? window.innerWidth / 2;
    const y = origin?.clientY ?? 0;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );
    try {
      const transition = doc.startViewTransition(() => {
        flushSync(applyChange);
      });
      void transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`],
            },
            {
              duration: 360,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              pseudoElement: "::view-transition-new(root)",
            },
          );
        })
        .catch(() => undefined);
    } catch {
      applyChange();
    }
  }, []);
}
