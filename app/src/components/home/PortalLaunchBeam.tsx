import { AnimatePresence, motion } from "motion/react";
import { duration, ease } from "@/lib/motion";

/**
 * 首页三段式启动充能光带（Portal Launch Beam）：
 * 点击主按钮进入「收束 → 充能 → 跃迁」仪式：底部极细 GPU scaleX 微光能量带 + 单行低噪阶段字幕，
 * 不弹生硬模态进度窗打断电影沉浸感。
 */
export function PortalLaunchBeam({ active, stageText }: { active: boolean; stageText: string }) {
  return (
    <AnimatePresence>
      {active && (
        <motion.div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-0 z-(--z-hud) flex flex-col items-center lumi-window-bottom-inset"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0, transition: { duration: duration.enter, ease: ease.out } }}
          exit={{ opacity: 0, y: 4, transition: { duration: duration.toggle, ease: ease.in } }}
        >
          <span className="mb-2.5 font-medium text-xs text-on-hero tracking-[0.04em] drop-shadow-[0_1px_6px_var(--hero-scrim)]">
            {stageText}
          </span>
          <div className="relative h-[3px] w-full overflow-hidden rounded-pill bg-linear-to-r from-transparent via-hero-chip-line/40 to-transparent">
            <span
              aria-hidden
              className="lumi-progress-shimmer absolute inset-y-0 left-0 w-1/3 bg-linear-to-r from-transparent via-accent to-transparent"
            />
            <span
              aria-hidden
              className="absolute inset-x-0 bottom-0 h-px bg-linear-to-r from-transparent via-accent/70 to-transparent shadow-[0_0_12px_var(--accent)]"
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
