import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger";
type Size = "sm" | "md";

const variants: Record<Variant, string> = {
  primary: "lumi-btn-solid bg-accent text-on-accent hover:bg-accent-hover",
  secondary: "lumi-mat-card text-fg",
  /** 反复出现的操作（每个世界上的「进入」、每行的「更新」）：主色描边 + 主色字，悬停才铺浅底（材质在 lumi-btn-line） */
  outline: "lumi-btn-line",
  /** 静止无底，悬停浮出卡片材质（lumi-btn-ghost） */
  ghost: "lumi-btn-ghost text-fg-muted hover:text-fg",
  danger: "lumi-btn-solid-danger bg-danger text-on-danger hover:bg-danger/90",
};

const sizes: Record<Size, string> = {
  md: "h-9 gap-2 px-4 text-sm",
  sm: "h-8 gap-1.5 px-3 text-xs",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

/** 普通按钮：胶囊（圆角「控件」档），和输入框、下拉框一样高。全页最重要的那个（继续、开始游戏）用 CtaButton。 */
export function Button({
  variant = "secondary",
  size = "md",
  className = "",
  ...props
}: ButtonProps) {
  return (
    <button
      type="button"
      className={`inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-pill font-medium transition-[background-color,border-color,color,scale,opacity] duration-(--motion-press) ease-out active:scale-97 disabled:pointer-events-none disabled:opacity-45 ${sizes[size]} ${variants[variant]} ${className}`}
      {...props}
    />
  );
}
