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
}

/**
 * 2.0 可点内联芯片（Tier 4 形态语义：rounded-row 10px + 左侧 3px 主色微光灯条）：
 * 与静态只读 Tag（6px）彻底分权，专用于首页「下一步」待办、可移除筛选芯片与快捷动作入口。
 */
export function ActionChip({
  label,
  tone = "accent",
  selected = false,
  trailing = "arrow",
  icon,
  className = "",
  ...props
}: ActionChipProps) {
  return (
    <button
      type="button"
      className={`group/chip relative inline-flex h-8 shrink-0 items-center gap-2 overflow-hidden rounded-row border pr-2.5 pl-3 text-xs font-medium shadow-raised transition-[background-color,border-color,color,scale] duration-(--motion-press) active:scale-97 disabled:pointer-events-none disabled:opacity-45 ${
        selected
          ? "border-line-accent bg-accent-soft text-accent-text hover:border-line-accent hover:bg-accent-soft"
          : "border-line bg-surface text-fg hover:border-line-accent hover:bg-surface-hover"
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
