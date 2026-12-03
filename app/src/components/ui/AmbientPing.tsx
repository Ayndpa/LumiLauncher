import { useEffect, useRef } from "react";
import { isAmbientAnimated, subscribeAmbient } from "@/lib/ambientClock";

/**
 * 30 FPS 节流脉冲扩散光环（替代裸 CSS `animate-ping`）：
 * - 视觉上与 1s `scale(1 → 2) + opacity(base → 0)` 脉冲完全一致；
 * - 归入统一 30 FPS `ambientClock` 与封面呼吸、微光光点同帧提交，消除高刷屏 300Hz 空转合成；
 * - 流畅模式、减少动效、窗口不可见或静驻时 0 FPS 静止不渲染波纹。
 */
export function AmbientPing({
  className = "",
  baseOpacity = 0.6,
}: {
  className?: string;
  baseOpacity?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const resetIfStatic = () => {
      if (!isAmbientAnimated()) {
        el.style.opacity = "0";
        el.style.transform = "scale3d(1, 1, 1)";
      }
    };
    resetIfStatic();

    return subscribeAmbient((elapsed) => {
      // 前 75% 时间内以 ease-out 从 1 扩到 2 并淡出，后 25% 停顿再起下一波（与 Tailwind ping 曲线一致）
      const phase = elapsed % 1;
      const p = Math.min(1, phase / 0.75);
      const eased = 1 - (1 - p) * (1 - p);
      const scale = 1 + eased;
      const opacity = baseOpacity * (1 - eased);
      el.style.transform = `scale3d(${scale.toFixed(3)}, ${scale.toFixed(3)}, 1)`;
      el.style.opacity = opacity.toFixed(3);
    }, resetIfStatic);
  }, [baseOpacity]);

  return (
    <span
      ref={ref}
      aria-hidden
      className={`pointer-events-none absolute inset-0 rounded-pill ${className}`}
      style={{ opacity: 0 }}
    />
  );
}
