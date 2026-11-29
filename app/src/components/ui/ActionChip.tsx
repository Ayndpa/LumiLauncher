import { ChevronRight, X } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

interface ActionChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  label: string;
  /** 左侧 3px 微光点缀色 */
  tone?: "accent" | "neutral";
  /** 是否处于当前选中态（如分组筛选激活项） */
  selected?: boolean;
  /** 可选尾部图标：arrow 导航箭头 / clear 清除筛选 × */
  trailing?: "arrow" | "clear" | "none";
  icon?: ReactNode;
  /** 浮在截图上、和旁边的玻璃胶囊并排时用浮层材质（首页「下一步」），平时是卡片材质 */
  floating?: boolean;
}

/**
 * 可点内联芯片（Tier 4：rounded-row + 左侧 3px 主色微光灯条），平时是 lumi-mat-card，选中是主色浅底。
 * 放在截图上（data-mat="obsidian" 区域）时自动变成黑曜石。用于首页「下一步」、分组筛选、可移除的条件。
 */
export function ActionChip({
  label,
  tone = "accent",
  selected = false,
  trailing = "arrow",
  icon,
  floating = false,
  className = "",
  ...props
}: ActionChipProps) {
  return (
    <button
      type="button"
      className={`group/chip relative inline-flex h-8 shrink-0 items-center gap-2 overflow-hidden rounded-row pr-2.5 pl-3 text-xs font-medium transition-[background-color,border-color,color,scale] duration-(--motion-press) active:scale-97 disabled:pointer-events-none disabled:opacity-45 ${
        selected
          ? "border border-line-accent bg-accent-soft text-accent-text"
          : floating
            ? "lumi-mat-float"
            : "lumi-mat-card"
      } ${className}`}
      {...props}
    >
      <span
        aria-hidden
        className={`absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-full ${
          tone === "accent" ? "bg-accent" : "bg-fg-muted/50"
        }`}
      />
      {icon && <span className="shrink-0 text-accent">{icon}</span>}
      <span className="max-w-60 truncate">{label}</span>
      {trailing === "arrow" && (
        <ChevronRight
          className="size-3.5 shrink-0 text-fg-muted transition-transform duration-(--motion-press) group-hover/chip:translate-x-0.5 group-hover/chip:text-accent"
          aria-hidden
        />
      )}
      {trailing === "clear" && (
        <X
          className="size-3.5 shrink-0 text-fg-muted transition-colors duration-(--motion-press) group-hover/chip:text-danger"
          aria-hidden
        />
      )}
    </button>
  );
}
