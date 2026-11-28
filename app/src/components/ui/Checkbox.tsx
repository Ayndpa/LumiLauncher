import { motion } from "motion/react";
import { duration, ease } from "@/lib/motion";
import { playLumiSound } from "@/lib/sound";

/**
 * 2.0 多选勾选框：SVG pathLength 0 → 1 流式绘制勾/横线，选中为实心主色。
 */
export function Checkbox({
  checked,
  mixed = false,
  onChange,
  label,
  className = "",
  disabled = false,
}: {
  checked: boolean;
  mixed?: boolean;
  /** 锁住（游戏开着时）：变淡、点不动 */
  disabled?: boolean;
  onChange: (checked: boolean, shift: boolean) => void;
  label: string;
  className?: string;
}) {
  const on = checked || mixed;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={mixed ? "mixed" : checked}
      aria-label={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        playLumiSound("tick");
        onChange(!checked, event.shiftKey);
      }}
      className={`grid size-5 shrink-0 place-items-center rounded-icon border transition-[background-color,border-color,opacity,scale] duration-(--motion-toggle) active:scale-92 disabled:pointer-events-none disabled:opacity-40 ${
        on
          ? "border-accent bg-accent text-on-accent"
          : "border-fg-muted/45 bg-surface hover:border-accent"
      } ${className}`}
    >
      {mixed ? (
        <svg viewBox="0 0 12 12" className="size-3" fill="none" aria-hidden>
          <motion.path
            d="M2.5 6H9.5"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: duration.toggle, ease: ease.out }}
          />
        </svg>
      ) : checked ? (
        <svg viewBox="0 0 12 12" className="size-3" fill="none" aria-hidden>
          <motion.path
            d="M2.4 6.2L4.9 8.7L9.6 3.5"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: duration.toggle, ease: ease.out }}
          />
        </svg>
      ) : null}
    </button>
  );
}
