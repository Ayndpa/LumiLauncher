import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { type KeyboardEvent, useId, useRef } from "react";
import { spring } from "@/lib/motion";
import { playLumiSound } from "@/lib/sound";

export interface TabOption<T extends string> {
  value: T;
  label: string;
  icon: LucideIcon;
  count?: number;
}

/**
 * 2.0 一级页签（Tier 2 形态语义：去胶囊化为光学微光底线轨）：
 * 底部 2.5px 主色 layoutId 光轨 + 8px 向上淡泛光，释放纵深并与 L2 Segmented 筛选彻底分权。
 * 键盘：左右方向键切换。
 */
export function Tabs<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: TabOption<T>[];
  onChange: (value: T) => void;
  label: string;
}) {
  const id = useId();
  const listRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const index = options.findIndex((o) => o.value === value);
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next = options[(index + step + options.length) % options.length];
    if (!next) return;
    playLumiSound("tab");
    onChange(next.value);
    listRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${next.value}"]`)?.focus();
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="flex shrink-0 items-center gap-1 overflow-x-auto whitespace-nowrap"
    >
      {options.map(({ value: v, label: text, icon: Icon, count }) => {
        const active = v === value;
        return (
          <button
            key={v}
            type="button"
            role="tab"
            data-tab={v}
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => {
              if (!active) playLumiSound("tab");
              onChange(v);
            }}
            className={`group/tab relative inline-flex h-10 items-center gap-2 rounded-row px-3.5 text-sm transition-colors duration-(--motion-toggle) ${
              active
                ? "font-medium text-accent-text"
                : "text-fg-muted hover:bg-surface-hover/65 hover:text-fg"
            }`}
          >
            <Icon
              className={`relative size-4 shrink-0 transition-transform duration-(--motion-toggle) ${
                active ? "scale-105 text-accent" : "group-hover/tab:scale-110"
              }`}
              aria-hidden
            />
            <span className="relative">{text}</span>
            {count !== undefined && (
              <span
                className={`lumi-num relative rounded-badge px-1.5 py-0.5 text-2xs leading-none ${
                  active ? "bg-accent-soft text-accent-text" : "bg-surface-recessed text-fg-muted"
                }`}
              >
                {count}
              </span>
            )}
            {active && (
              <motion.span
                layoutId={`tabs-${id}`}
                aria-hidden
                className="pointer-events-none absolute right-2 bottom-0 left-2 h-[2.5px] rounded-full bg-accent"
                style={{
                  boxShadow: "0 -2px 8px var(--accent-soft)",
                }}
                transition={spring.snap}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
