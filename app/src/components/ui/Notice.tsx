import { CircleAlert, CircleCheck, Info, type LucideIcon, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

/** 提示框的四种语气：信息（主色）/ 好消息 / 注意 / 出错 */
export type NoticeTone = "info" | "success" | "warning" | "danger";

const TONES: Record<NoticeTone, { box: string; icon: string; Icon: LucideIcon }> = {
  info: { box: "border-line-accent bg-accent-soft", icon: "text-accent", Icon: Info },
  success: { box: "border-success/35 bg-success-soft", icon: "text-success", Icon: CircleCheck },
  warning: { box: "border-warning/35 bg-warning-soft", icon: "text-warning", Icon: TriangleAlert },
  danger: { box: "border-danger/35 bg-danger-soft", icon: "text-danger", Icon: CircleAlert },
};

/**
 * 提示框（3.4 阶段 6）：页面、弹窗里「这件事要留意」的那一块，全站一个样子。
 * 浅色语气底 + 同色细边 + 22px 圆角；左边 16px 图标（按语气给默认的，`icon` 可换成更贴切的），
 * 可选 14 号中粗标题，正文 12 号（有标题时灰色）；`action` 放右边（这时整块垂直居中），`footer` 放正文下面一排。
 * 字一律是正文颜色，语气只由底色、边和图标表达。
 */
export function Notice({
  tone = "info",
  icon,
  title,
  children,
  action,
  footer,
  role,
  className = "",
}: {
  tone?: NoticeTone;
  icon?: LucideIcon;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  role?: "status" | "alert";
  className?: string;
}) {
  const look = TONES[tone];
  const Icon = icon ?? look.Icon;
  const centered = Boolean(action);
  return (
    <div
      role={role}
      className={`flex gap-2.5 rounded-panel border px-3.5 py-3 ${centered ? "items-center" : "items-start"} ${look.box} ${className}`}
    >
      <Icon className={`size-4 shrink-0 ${centered ? "" : "mt-0.5"} ${look.icon}`} aria-hidden />
      <div className="min-w-0 flex-1">
        {title != null && <div className="font-medium text-fg text-sm">{title}</div>}
        {children != null && (
          <div
            className={`text-xs leading-relaxed ${title != null ? "mt-0.5 text-fg-muted" : "text-fg"}`}
          >
            {children}
          </div>
        )}
        {Boolean(footer) && <div className="mt-2 flex flex-wrap gap-1.5">{footer}</div>}
      </div>
      {centered && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
    </div>
  );
}
