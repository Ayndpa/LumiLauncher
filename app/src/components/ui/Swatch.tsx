import type { ButtonHTMLAttributes, CSSProperties } from "react";
import { playLumiSound } from "@/lib/sound";

interface SwatchProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style"> {
  /** 读屏和提示里的名字（「雾蓝」） */
  label: string;
  selected: boolean;
  /** 色块本身的填充（背景色或渐变），以及要换的变量（主色色块的 --accent-*、选中环 --swatch-ring） */
  style: CSSProperties;
  /** 36px（默认）或 28px */
  size?: "sm" | "md";
  /** 选中时中间画勾（主色色块） */
  check?: boolean;
}

/**
 * 唯一的色块（选主色、选封面配色）：圆形，role="radio"，外面包一层 radiogroup。
 * 选中 = 一圈缝 + 一圈选中环（global.css 的 lumi-swatch），不放大、不加别的变形。
 */
export function Swatch({
  label,
  selected,
  style,
  size = "md",
  check = false,
  className = "",
  onClick,
  ...props
}: SwatchProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      style={style}
      onClick={(event) => {
        if (!selected) playLumiSound("tick");
        onClick?.(event);
      }}
      className={`lumi-swatch lumi-press relative grid shrink-0 cursor-pointer place-items-center rounded-pill disabled:pointer-events-none disabled:opacity-45 ${
        size === "sm" ? "size-7" : "size-9"
      } ${className}`}
      {...props}
    >
      {check && selected && (
        <svg viewBox="0 0 16 16" className="size-4" fill="none" aria-hidden>
          <path
            d="M3.75 8.25 6.5 11l5.75-6.25"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </button>
  );
}
