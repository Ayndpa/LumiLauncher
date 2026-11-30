import { motion } from "motion/react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { spring } from "@/lib/motion";

interface NavItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** 现在在这一栏 */
  active: boolean;
  /** 同一列导航共用一个 id，选中光柱在它们之间滑动 */
  beamId: string;
  /** 16px 图标；选中时跟着换成选中色 */
  icon?: ReactNode;
  /** 右边的数量（「已同步 3」） */
  count?: number;
  children: ReactNode;
}

/**
 * 唯一的竖向导航项（设置左栏、同步编辑器侧栏）：平时灰字，移到灰底；
 * 选中 = 主色浅底 + 选中色字 + 左侧主色光柱（--nav-beam，宽 --nav-beam-w，在同一列里滑过去）。
 */
export function NavItem({
  active,
  beamId,
  icon,
  count,
  className = "",
  children,
  ...props
}: NavItemProps) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      className={`lumi-option lumi-press-wide relative flex h-9 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-row px-3 text-left text-sm disabled:pointer-events-none disabled:opacity-45 ${
        active ? "font-medium" : "text-fg-muted hover:text-fg"
      } ${className}`}
      {...props}
    >
      {active && (
        <motion.span
          layoutId={`nav-beam-${beamId}`}
          aria-hidden
          className="absolute top-1.5 bottom-1.5 left-1 w-(--nav-beam-w) rounded-pill bg-(--nav-beam)"
          transition={spring.snap}
        />
      )}
      {icon && (
        <span
          className={`inline-flex shrink-0 transition-colors duration-(--motion-press) ${
            active ? "text-sel-fg" : "text-fg-muted"
          }`}
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {count !== undefined && count > 0 && (
        <span className={`lumi-num shrink-0 text-xs ${active ? "text-sel-fg" : "text-fg-muted"}`}>
          {count}
        </span>
      )}
    </button>
  );
}
