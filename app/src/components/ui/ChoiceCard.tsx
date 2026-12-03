import type { ButtonHTMLAttributes, KeyboardEvent, MouseEvent } from "react";
import { playLumiSound } from "@/lib/sound";

/**
 * 选中的实心勾章：主色实心小圆 + 白勾，按 16 网格自己画（不用 lucide 的 Check，免得每处粗细不一）。
 * 全站「选中了这一张」只用它：选择卡右上角、版本行的「现在用的」。
 */
export function CheckBadge({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`grid size-4 shrink-0 place-items-center rounded-pill bg-accent text-on-accent ${className}`}
    >
      <svg viewBox="0 0 16 16" className="size-4" fill="none">
        <path
          d="M4.75 8.25 7 10.5l4.25-4.75"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

interface ChoiceCardProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** 这一张是不是选中的那张 */
  selected: boolean;
  /** `radio`（默认）：一组里只能选一张；`checkbox`：每张自己开关；`option`：listbox 里的一张（世界切换） */
  kind?: "radio" | "checkbox" | "option";
  /** 圆角：列表里的小卡 `row`（默认）、大卡 `panel` */
  shape?: "row" | "panel";
  /** 右上角的实心勾章（默认显示）；卡片自己在别处画了勾时关掉 */
  badge?: boolean;
}

/**
 * 唯一的选择卡（主题卡、体型卡、导出格式、版本卡……）：平时卡片材质，悬停换亮一档；
 * 选中 = 主色浅底 + 主色细边 + 选中色字 + 右上角实心勾章（样子在 global.css 的 lumi-choice，跟着 aria 状态走）。
 * 外面一组单选卡要包一层 role="radiogroup"。布局（内边距、排列）由调用方给 className。
 */
export function ChoiceCard({
  selected,
  kind = "radio",
  shape = "row",
  badge = true,
  className = "",
  onClick,
  onKeyDown,
  tabIndex,
  children,
  ...props
}: ChoiceCardProps) {
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || kind !== "radio") return;
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    const group = event.currentTarget.closest('[role="radiogroup"]');
    if (!group) return;
    const radios = Array.from(
      group.querySelectorAll<HTMLButtonElement>('button[role="radio"]:not(:disabled)'),
    );
    const idx = radios.indexOf(event.currentTarget);
    if (idx < 0 || radios.length < 2) return;
    event.preventDefault();
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    const next = radios[(idx + step + radios.length) % radios.length];
    if (next) {
      next.focus();
      next.click();
    }
  };

  return (
    <button
      type="button"
      role={kind}
      aria-checked={kind === "option" ? undefined : selected}
      aria-selected={kind === "option" ? selected : undefined}
      tabIndex={tabIndex ?? (kind === "radio" ? (selected ? 0 : -1) : undefined)}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (!selected || kind === "checkbox") playLumiSound("tick");
        onClick?.(event);
      }}
      onKeyDown={handleKeyDown}
      className={`lumi-choice lumi-press-wide relative cursor-pointer text-left disabled:pointer-events-none disabled:opacity-45 ${
        shape === "panel" ? "rounded-panel" : "rounded-row"
      } ${className}`}
      {...props}
    >
      {children}
      {badge && (
        <CheckBadge
          className={`pointer-events-none absolute top-2 right-2 transition-[opacity,scale] duration-(--motion-toggle) ease-out ${
            selected ? "scale-100 opacity-100" : "scale-60 opacity-0"
          }`}
        />
      )}
    </button>
  );
}
