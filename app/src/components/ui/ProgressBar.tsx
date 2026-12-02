import { motion } from "motion/react";
import { spring } from "@/lib/motion";

/** 2.0 进度条：spring.float 液态填充 + 前沿火花光点。 */
export function ProgressBar({ value, label }: { value: number | null; label: string }) {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? (value ?? 0) : 0));
  const active = value === null || (clamped > 0 && clamped < 1);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : Math.round(clamped * 100)}
      className="relative h-1.5 overflow-hidden rounded-pill bg-surface-recessed"
    >
      <motion.div
        className="h-full origin-left rounded-pill bg-accent"
        initial={false}
        animate={{ scaleX: clamped }}
        transition={spring.float}
      />
      {active && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-pill"
          style={value === null ? undefined : { clipPath: `inset(0 ${(1 - clamped) * 100}% 0 0)` }}
        >
          <span className="lumi-progress-shimmer absolute inset-y-0 left-0 w-1/3 bg-linear-to-r from-transparent via-mote/75 to-transparent" />
        </span>
      )}
      {value !== null && clamped > 0.02 && clamped < 0.995 && (
        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-on-accent shadow-[0_0_6px_var(--accent)]"
          style={{ left: `${clamped * 100}%` }}
        />
      )}
    </div>
  );
}
