import type { ButtonHTMLAttributes } from "react";
import { playLumiSound } from "@/lib/sound";
import { FloatingTooltip, useHover } from "./HoverCard";

interface ToggleIconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "onClick"> {
  /** 读屏和悬停提示里的名字 */
  label: string;
  /** 开着（外层显示、自动旋转、已收藏） */
  on: boolean;
  onChange: (on: boolean) => void;
  /** 28px（工具条里，默认）或 32px */
  size?: "sm" | "md";
}

/**
 * 唯一的开关型图标按钮（皮肤工坊的外层、旋转，收藏……）：关着是幽灵按钮，开着是选中
 * （主色浅底 + 主色细边 + 选中色图标，样子在 global.css 的 lumi-toggle，跟着 aria-pressed 走）。
 * 里面只放一个 16px 图标。
 */
export function ToggleIconButton({
  label,
  on,
  onChange,
  size = "sm",
  className = "",
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
  ...props
}: ToggleIconButtonProps) {
  const { ref, anchor, handlers } = useHover<HTMLButtonElement>((el) => !el.disabled);
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-pressed={on}
        onMouseDown={handlers.onMouseDown}
        onClick={() => {
          playLumiSound("tick");
          onChange(!on);
        }}
        className={`lumi-toggle lumi-press grid shrink-0 cursor-pointer place-items-center rounded-pill disabled:pointer-events-none disabled:opacity-45 ${
          size === "md" ? "size-8" : "size-7"
        } ${className}`}
        onMouseEnter={(event) => {
          handlers.onMouseEnter();
          onMouseEnter?.(event);
        }}
        onMouseLeave={(event) => {
          handlers.onMouseLeave();
          onMouseLeave?.(event);
        }}
        onFocus={(event) => {
          handlers.onFocus();
          onFocus?.(event);
        }}
        onBlur={(event) => {
          handlers.onBlur();
          onBlur?.(event);
        }}
        {...props}
      />
      <FloatingTooltip anchor={anchor} label={label} />
    </>
  );
}
