import { motion } from "motion/react";
import { type ReactNode, useId } from "react";
import { spring } from "@/lib/motion";
import { playLumiSound } from "@/lib/sound";

interface Option<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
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
  /** 仅展示图标，文本保留给无障碍与悬浮提示 */
  iconOnly?: boolean;
}

/**
 * 3.0 高对比二级筛选拨片（独立控件令牌 --control-track + --control-thumb-active）：
 * 彻底解耦于弹窗 --surface 覆写，深色 Mica 模式下依然边界锐利、滑块清透且对比度 ≥ 7:1。
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  fullWidth = false,
  size = "md",
  iconOnly = false,
}: SegmentedProps<T>) {
  const id = useId();
  const trackH = size === "sm" ? "h-8" : "h-9";
  const btnH = size === "sm" ? "h-[24px]" : "h-[28px]";

  return (
    <fieldset
      className={`${fullWidth ? "flex w-full" : "inline-flex shrink-0"} ${trackH} items-center rounded-control border border-line-hairline bg-control-track p-[3px] shadow-recessed`}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            aria-label={iconOnly ? option.label : undefined}
            disabled={option.disabled}
            onClick={() => {
              if (!active) playLumiSound("tick");
              onChange(option.value);
            }}
            className={`relative inline-flex items-center justify-center gap-1.5 ${btnH} whitespace-nowrap rounded-inner transition-[color,scale] duration-(--motion-press) active:scale-97 disabled:cursor-default disabled:opacity-45 ${
              iconOnly
                ? size === "sm"
                  ? "w-7 px-0"
                  : "w-8 px-0"
                : fullWidth
                  ? "flex-1 px-2 text-xs"
                  : size === "sm"
                    ? "px-3 text-xs"
                    : "px-3.5 text-sm"
            } ${active ? "font-medium text-accent-text" : "text-fg-muted enabled:hover:text-fg"}`}
          >
            {active && (
              <motion.span
                layoutId={`segmented-${id}`}
                className="absolute inset-0 rounded-inner border border-line-accent/65 bg-control-thumb-active shadow-raised"
                transition={spring.snap}
              />
            )}
            <span className="relative inline-flex items-center gap-1.5">
              {option.icon}
              {!iconOnly && <span>{option.label}</span>}
            </span>
          </button>
        );
      })}
    </fieldset>
  );
}
