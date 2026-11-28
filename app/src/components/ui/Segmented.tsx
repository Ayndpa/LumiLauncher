import { motion } from "motion/react";
import { useId } from "react";
import { spring } from "@/lib/motion";
import { playLumiSound } from "@/lib/sound";

interface Option<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface SegmentedProps<T extends string> {
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  label: string;
  /** 占满父容器宽度、各选项等宽铺开 */
  fullWidth?: boolean;
  /** 紧凑工具栏 h-8（默认主栏 h-9） */
  size?: "sm" | "md";
}

/**
 * 2.0 二级筛选拨片（Tier 3 形态语义：物理凹槽 --surface-recessed + 抬升瓷面滑块 bg-surface shadow-raised）：
 * 一眼区分于 L1 光学底线轨 Tabs，触感如实体拨片。
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  fullWidth = false,
  size = "md",
}: SegmentedProps<T>) {
  const id = useId();
  const trackH = size === "sm" ? "h-8" : "h-9";
  const btnH = size === "sm" ? "h-[24px]" : "h-[28px]";

  return (
    <fieldset
      className={`${fullWidth ? "flex w-full" : "inline-flex shrink-0"} ${trackH} items-center rounded-control border border-line-subtle bg-surface-recessed p-[3px]`}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={option.disabled}
            onClick={() => {
              if (!active) playLumiSound("tick");
              onChange(option.value);
            }}
            className={`relative ${btnH} whitespace-nowrap rounded-inner transition-[color,scale] duration-(--motion-press) active:scale-97 disabled:cursor-default disabled:opacity-45 ${
              fullWidth ? "flex-1 px-2 text-xs" : size === "sm" ? "px-3 text-xs" : "px-3.5 text-sm"
            } ${active ? "font-medium text-accent-text" : "text-fg-muted enabled:hover:text-fg"}`}
          >
            {active && (
              <motion.span
                layoutId={`segmented-${id}`}
                className="absolute inset-0 rounded-inner border border-line-subtle bg-surface shadow-raised"
                transition={spring.snap}
              />
            )}
            <span className="relative">{option.label}</span>
          </button>
        );
      })}
    </fieldset>
  );
}
