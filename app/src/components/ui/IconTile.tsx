import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** 方块边长 → 里面图标的大小（图标四档里的 16 / 20 / 24） */
const SIZES = {
  32: { box: "size-8", icon: "size-4" },
  40: { box: "size-10", icon: "size-5" },
  48: { box: "size-12", icon: "size-6" },
} as const;

/**
 * 主色图标方块（3.4 阶段 6）：入口卡、空状态、拖放区左边「主色浅底里放一个图标」的那一块。
 * 三档 32 / 40 / 48，分别装 16 / 20 / 24 的图标，14px 圆角；`icon` 传 lucide 图标或现成的元素（比如加载圈，自己写好大小）。
 */
export function IconTile({
  icon: Icon,
  size = 40,
  className = "",
}: {
  icon: LucideIcon | ReactNode;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const s = SIZES[size];
  const isComponent =
    typeof Icon === "function" || (typeof Icon === "object" && Icon !== null && "render" in Icon);
  const Comp = Icon as LucideIcon;
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-row bg-accent-soft text-accent-text ${s.box} ${className}`}
    >
      {isComponent ? <Comp className={s.icon} aria-hidden /> : (Icon as ReactNode)}
    </span>
  );
}
