import { motion } from "motion/react";
import { type ReactNode, useId } from "react";
import { spring } from "@/lib/motion";
import { playLumiSound } from "@/lib/sound";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  /** 芯片变体里跟在名字后面的数量（「生存 4」） */
  count?: number;
}

interface SegmentedProps<T extends string> {
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  label: string;
  /** 占满父容器宽度、各选项等宽铺开 */
  fullWidth?: boolean;
  /** 紧凑工具栏 h-8（默认主栏 h-9） */
  size?: "sm" | "md";
  /** 仅展示图标，文本保留给无障碍与悬浮提示 */
  iconOnly?: boolean;
  /**
   * `track`（默认）：内凹槽 + 滑块，2–5 个固定条件。
   * `chips`：没有槽，一排可换行的胶囊，选中的那个滑过去铺主色浅底，可带数量（实例库按分组筛）。
   */
  variant?: "track" | "chips";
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
  variant = "track",
}: SegmentedProps<T>) {
  const id = useId();
  if (variant === "chips") {
    return (
      <div role="group" aria-label={label} className="flex min-w-0 flex-wrap items-center gap-1.5">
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
              className={`relative inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-control px-3.5 text-sm transition-[color,transform] duration-(--motion-press) active:scale-97 disabled:cursor-default disabled:opacity-45 ${
                active
                  ? "font-medium text-accent-text"
                  : "text-fg-muted hover:bg-surface-hover hover:text-fg"
              }`}
            >
              {active && (
                <motion.span
                  layoutId={`segmented-${id}`}
                  aria-hidden
                  className="absolute inset-0 rounded-control bg-accent-soft ring-1 ring-line-accent/35 ring-inset"
                  transition={spring.snap}
                />
              )}
              {option.icon && <span className="relative inline-flex">{option.icon}</span>}
              <span className="relative max-w-36 truncate">{option.label}</span>
              {option.count !== undefined && (
                <span
                  className={`lumi-num relative text-xs ${
                    active ? "text-accent-text/80" : "text-fg-muted/70"
                  }`}
                >
                  {option.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }
  const trackH = size === "sm" ? "h-8" : "h-9";
  const btnH = size === "sm" ? "h-[24px]" : "h-[28px]";

  return (
    <fieldset
      className={`${fullWidth ? "flex w-full" : "inline-flex shrink-0"} ${trackH} items-center rounded-control lumi-mat-well p-[3px]`}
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
                className="absolute inset-0 rounded-inner border border-line-accent/60 bg-accent-soft shadow-raised"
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
