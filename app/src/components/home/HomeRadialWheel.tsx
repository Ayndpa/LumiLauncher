import { AnimatePresence, motion, useReducedMotionConfig } from "motion/react";
import { type ComponentType, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { duration, ease, spring } from "@/lib/motion";
import { playLumiSound } from "@/lib/sound";

export interface RadialAction {
  key: string;
  label: string;
  hint?: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  onSelect: () => void;
}

const WHEEL_SIZE = 328;
const CENTER = WHEEL_SIZE / 2;
const OUTER_R = 148;
const INNER_R = 54;
const LABEL_R = 104;
const DEADZONE_R = 36;

function polar(cx: number, cy: number, r: number, angleRad: number) {
  return { x: cx + r * Math.cos(angleRad), y: cy + r * Math.sin(angleRad) };
}

function wedgePath(index: number, count: number): string {
  const step = (Math.PI * 2) / count;
  const gap = 0.032;
  const start = -Math.PI / 2 - step / 2 + index * step + gap;
  const end = start + step - gap * 2;
  const p1 = polar(CENTER, CENTER, OUTER_R, start);
  const p2 = polar(CENTER, CENTER, OUTER_R, end);
  const p3 = polar(CENTER, CENTER, INNER_R, end);
  const p4 = polar(CENTER, CENTER, INNER_R, start);
  const largeArc = end - start > Math.PI ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${OUTER_R} ${OUTER_R} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${INNER_R} ${INNER_R} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

/**
 * 首页 3.0 · GTA 6 双模标记径向轮盘（Marking Radial Wheel，按需 React.lazy）：
 * - 右键画布 / 长按 Tab / 点击微光触发钮原位绽放 6–8 枚液态玻璃光学扇区；
 * - 支持 atan2 无限外延角度热区（肌肉记忆直甩松手触发）、数字键 1–8、方向键与 Esc 关闭；
 * - 减动效模式自动降级为紧凑居中液态光学动作浮层。
 */
export function HomeRadialWheel({
  open,
  origin,
  holdMode = false,
  title,
  hint,
  actions,
  onClose,
}: {
  open: boolean;
  origin: { x: number; y: number } | null;
  /** 按住 Tab 呼出时，松开 Tab 立刻执行当前高亮扇区 */
  holdMode?: boolean;
  title: string;
  hint: string;
  actions: RadialAction[];
  onClose: () => void;
}) {
  const reduceMotion = useReducedMotionConfig();
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const activeRef = useRef(-1);
  activeRef.current = activeIndex;

  const count = actions.length;
  const clampedOrigin = (() => {
    const pad = WHEEL_SIZE / 2 + 20;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
    const vh = typeof window !== "undefined" ? window.innerHeight : 760;
    const rawX = origin?.x ?? vw / 2;
    const rawY = origin?.y ?? vh / 2;
    return {
      x: Math.max(pad, Math.min(vw - pad, rawX)),
      y: Math.max(pad, Math.min(vh - pad, rawY)),
    };
  })();

  const commit = useCallback(
    (index: number) => {
      const target = actions[index];
      onClose();
      if (target) {
        playLumiSound("tick");
        target.onSelect();
      }
    },
    [actions, onClose],
  );

  useEffect(() => {
    if (!open) {
      setActiveIndex(-1);
      return;
    }
    const onMove = (event: PointerEvent) => {
      if (count === 0) return;
      const dx = event.clientX - clampedOrigin.x;
      const dy = event.clientY - clampedOrigin.y;
      if (Math.hypot(dx, dy) < DEADZONE_R) {
        if (activeRef.current !== -1) setActiveIndex(-1);
        return;
      }
      const step = (Math.PI * 2) / count;
      let angle = Math.atan2(dy, dx) + Math.PI / 2 + step / 2;
      if (angle < 0) angle += Math.PI * 2;
      const idx = Math.floor(angle / step) % count;
      if (idx !== activeRef.current) {
        playLumiSound("tick");
        setActiveIndex(idx);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key >= "1" && event.key <= String(Math.min(8, count))) {
        event.preventDefault();
        commit(Number(event.key) - 1);
        return;
      }
      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1 + count) % count);
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((prev) => (prev <= 0 ? count - 1 : prev - 1));
        return;
      }
      if (event.key === "Enter" && activeRef.current >= 0) {
        event.preventDefault();
        commit(activeRef.current);
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (holdMode && event.key === "Tab") {
        event.preventDefault();
        if (activeRef.current >= 0) {
          commit(activeRef.current);
        } else {
          onClose();
        }
      }
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [open, count, clampedOrigin.x, clampedOrigin.y, holdMode, commit, onClose]);

  if (typeof document === "undefined") return null;

  const activeAction = activeIndex >= 0 ? actions[activeIndex] : null;

  return createPortal(
    <AnimatePresence>
      {open && count > 0 && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="fixed inset-0 z-(--z-hud) bg-scrim/35"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: duration.toggle, ease: ease.out } }}
          exit={{ opacity: 0, transition: { duration: duration.press, ease: ease.in } }}
          onContextMenu={(event) => {
            event.preventDefault();
            onClose();
          }}
          onClick={() => {
            if (activeIndex >= 0) {
              commit(activeIndex);
            } else {
              onClose();
            }
          }}
        >
          {reduceMotion ? (
            <div
              className="lumi-glass-hud fixed top-1/2 left-1/2 w-[min(360px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-dialog border border-line-strong p-3 text-fg"
              onClick={(event) => event.stopPropagation()}
            >
              <p className="mb-2 px-1 font-medium text-xs text-fg-muted">{title}</p>
              <div className="grid grid-cols-2 gap-1.5">
                {actions.map((action, index) => {
                  const Icon = action.icon;
                  return (
                    <button
                      key={action.key}
                      type="button"
                      onClick={() => commit(index)}
                      className="flex cursor-pointer items-center gap-2 rounded-row px-2.5 py-2 text-left text-sm text-fg transition-colors duration-(--motion-press) hover:bg-accent-soft hover:text-accent-text"
                    >
                      <Icon className="size-4 shrink-0 text-accent" aria-hidden />
                      <span className="truncate">{action.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <motion.div
              className="fixed"
              style={{
                left: clampedOrigin.x - CENTER,
                top: clampedOrigin.y - CENTER,
                width: WHEEL_SIZE,
                height: WHEEL_SIZE,
              }}
              initial={{ opacity: 0, scale: 0.88 }}
              animate={{ opacity: 1, scale: 1, transition: spring.ritual }}
              exit={{
                opacity: 0,
                scale: 0.92,
                transition: { duration: duration.press, ease: ease.in },
              }}
              onClick={(event) => event.stopPropagation()}
            >
              {/* 外环液态玻璃盘底 */}
              <div className="lumi-glass-hud pointer-events-none absolute inset-4 rounded-full border border-hero-chip-line/70" />

              {/* 纯 SVG 光学弧片扇区 */}
              <svg
                viewBox={`0 0 ${WHEEL_SIZE} ${WHEEL_SIZE}`}
                className="relative size-full overflow-visible"
              >
                {actions.map((action, index) => {
                  const isActive = index === activeIndex;
                  return (
                    <path
                      key={action.key}
                      d={wedgePath(index, count)}
                      onClick={() => commit(index)}
                      onPointerEnter={() => setActiveIndex(index)}
                      className="cursor-pointer transition-[fill,stroke] duration-(--motion-press)"
                      style={{
                        fill: isActive
                          ? "color-mix(in oklch, var(--accent) 28%, transparent)"
                          : "color-mix(in oklch, var(--hero-scrim) 18%, transparent)",
                        stroke: isActive ? "var(--accent)" : "var(--line-hairline)",
                        strokeWidth: isActive ? 1.5 : 1,
                      }}
                    />
                  );
                })}
              </svg>

              {/* 扇区图标与数字键帽 */}
              {actions.map((action, index) => {
                const Icon = action.icon;
                const step = (Math.PI * 2) / count;
                const angle = -Math.PI / 2 + index * step;
                const pos = polar(CENTER, CENTER, LABEL_R, angle);
                const isActive = index === activeIndex;
                return (
                  <button
                    key={action.key}
                    type="button"
                    aria-label={action.label}
                    onClick={() => commit(index)}
                    onPointerEnter={() => setActiveIndex(index)}
                    style={{
                      left: pos.x,
                      top: pos.y,
                    }}
                    className={`-translate-x-1/2 -translate-y-1/2 absolute flex cursor-pointer flex-col items-center gap-0.5 rounded-row px-2 py-1 transition-[color,transform] duration-(--motion-press) ${
                      isActive ? "scale-108 text-accent-text" : "text-fg/85 hover:text-fg"
                    }`}
                  >
                    <Icon className="size-[18px]" aria-hidden />
                    <span className="max-w-18 truncate font-medium text-2xs">{action.label}</span>
                  </button>
                );
              })}

              {/* 中心核心读数枢纽 */}
              <div className="lumi-glass-hud pointer-events-none -translate-x-1/2 -translate-y-1/2 absolute top-1/2 left-1/2 flex size-[98px] flex-col items-center justify-center rounded-full border border-line-strong/80 px-2 text-center">
                {activeAction ? (
                  <>
                    <activeAction.icon className="mb-1 size-4 text-accent" aria-hidden />
                    <span className="line-clamp-2 font-semibold text-xs text-fg leading-tight">
                      {activeAction.label}
                    </span>
                    <span className="mt-0.5 font-mono text-2xs text-fg-muted">
                      {activeIndex + 1}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="size-2 rounded-full bg-accent shadow-[0_0_8px_var(--accent)]" />
                    <span className="mt-1.5 line-clamp-1 font-medium text-2xs text-fg">
                      {title}
                    </span>
                    <span className="mt-0.5 text-[10px] text-fg-muted">{hint}</span>
                  </>
                )}
              </div>
            </motion.div>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
