import { motion } from "motion/react";
import { duration, ease } from "@/lib/motion";
import { playLumiSound } from "@/lib/sound";

/**
 * 复选框的样子（不能点，只画）：整行都能点的列表里，行本身是 role="checkbox"，里面放它。
 * 选中是实心主色 + 一笔画出来的勾（mixed 是一道横线），没选是一圈细边。
 */
export function CheckboxMark({
  checked,
  mixed = false,
  className = "",
}: {
  checked: boolean;
  mixed?: boolean;
  className?: string;
}) {
  const on = checked || mixed;
  return (
    <span
      aria-hidden
      className={`grid size-5 shrink-0 place-items-center rounded-pill border transition-[background-color,border-color] duration-(--motion-press) ${
        on ? "border-accent bg-accent text-on-accent" : "border-fg-muted/45 bg-surface"
      } ${className}`}
    >
      {mixed ? (
        <svg viewBox="0 0 12 12" className="size-3" fill="none">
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
        <svg viewBox="0 0 12 12" className="size-3" fill="none">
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
    </span>
  );
}

/** 多选勾选框（单独一个能点的框）：样子是 CheckboxMark，悬停时边换主色 */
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
      className={`group/check lumi-press grid size-5 shrink-0 cursor-pointer place-items-center rounded-pill transition-[opacity,scale] duration-(--motion-press) disabled:pointer-events-none disabled:opacity-40 ${className}`}
    >
      <CheckboxMark
        checked={checked}
        mixed={mixed}
        className={checked || mixed ? "" : "group-hover/check:border-accent"}
      />
    </button>
  );
}
