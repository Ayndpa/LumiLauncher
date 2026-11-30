import { ChevronRight, X } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

interface ActionChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  label: string;
  /** 左侧 3px 灯条的颜色（导航芯片用）；开关芯片的灯条只在选中时亮，颜色固定是主色 */
  tone?: "accent" | "neutral";
  /**
   * 传了就是开关芯片（筛选条件、分组）：aria-pressed，选中 = 主色浅底 + 主色细边 + 选中色字 + 灯条亮起。
   * 不传是导航芯片（首页「下一步」）：只是能点。
   */
  selected?: boolean;
  /** 一组里只能选一个（加载器、版本分类）：role="radio" + aria-checked，外面包 radiogroup；默认是开关（aria-pressed） */
  radio?: boolean;
  /** 没选中时字是危险色（「不兼容 3」这种坏消息条件） */
  danger?: boolean;
  /** 名字后面的数量（「生存 4」） */
  count?: number;
  /** 名字后面一段淡一点的字（中文名后面的英文名） */
  detail?: string;
  /** 尾部图标：arrow 导航箭头（导航芯片默认）/ clear 清除 × / none（开关芯片默认） */
  trailing?: "arrow" | "clear" | "none";
  icon?: ReactNode;
  /** 主栏 h-9 / 紧凑栏 h-8（默认） */
  size?: "sm" | "md";
  /** 浮在截图上、和旁边的玻璃胶囊并排时用浮层材质（首页「下一步」），平时是卡片材质 */
  floating?: boolean;
}

/**
 * 唯一的可点芯片（Tier 4：rounded-row + 左侧 3px 灯条）：多选条件、分组筛选、可移除的条件、首页「下一步」。
 * 平时卡片材质，选中的样子在 global.css 的 lumi-choice（跟着 aria-pressed 走），截图上用浮层材质。
 */
export function ActionChip({
  label,
  tone = "accent",
  selected,
  radio = false,
  danger = false,
  count,
  detail,
  trailing,
  icon,
  size = "sm",
  floating = false,
  className = "",
  ...props
}: ActionChipProps) {
  const toggle = selected !== undefined;
  const tail = trailing ?? (toggle ? "none" : "arrow");
  const bar = toggle
    ? selected
      ? "bg-accent"
      : ""
    : tone === "accent"
      ? "bg-accent"
      : "bg-fg-muted/50";
  return (
    <button
      type="button"
      role={toggle && radio ? "radio" : undefined}
      aria-checked={toggle && radio ? selected : undefined}
      aria-pressed={toggle && !radio ? selected : undefined}
      className={`group/chip lumi-press relative inline-flex shrink-0 cursor-pointer items-center gap-2 overflow-hidden whitespace-nowrap rounded-row pr-2.5 pl-3 text-xs disabled:pointer-events-none disabled:opacity-45 ${
        size === "md" ? "h-9" : "h-8"
      } ${floating ? "lumi-mat-float" : "lumi-choice"} ${
        selected
          ? "font-medium"
          : danger
            ? "text-danger"
            : toggle
              ? "text-fg-muted hover:text-fg"
              : "font-medium"
      } ${className}`}
      {...props}
    >
      {bar && (
        <span
          aria-hidden
          className={`absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-pill ${bar}`}
        />
      )}
      {icon && (
        <span className={`inline-flex shrink-0 ${toggle && !selected ? "" : "text-accent"}`}>
          {icon}
        </span>
      )}
      <span className="max-w-60 truncate">{label}</span>
      {detail && (
        <span className={`max-w-40 truncate ${selected ? "" : "text-fg-muted"}`}>{detail}</span>
      )}
      {count !== undefined && (
        <span className={`lumi-num shrink-0 ${selected ? "text-sel-fg/80" : "text-fg-muted/80"}`}>
          {count}
        </span>
      )}
      {tail === "arrow" && (
        <ChevronRight
          className="size-3.5 shrink-0 text-fg-muted transition-transform duration-(--motion-press) group-hover/chip:translate-x-0.5 group-hover/chip:text-accent"
          aria-hidden
        />
      )}
      {tail === "clear" && (
        <X
          className="size-3.5 shrink-0 text-fg-muted transition-colors duration-(--motion-press) group-hover/chip:text-danger"
          aria-hidden
        />
      )}
    </button>
  );
}
