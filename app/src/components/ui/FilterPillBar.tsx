import { motion } from "motion/react";
import { useId } from "react";
import { spring } from "@/lib/motion";
import { playLumiSound } from "@/lib/sound";

export interface FilterPillOption {
  value: string;
  label: string;
  count?: number;
}

/**
 * 3.0 统一高度分组筛选条（h-9 胶囊形态，与搜索框、Segmented 严格等高同几何）：
 * 采用 layoutId 液态滑动高亮底块 + 细内描边，与 Tabs / Segmented 保持同源物理手感。
 */
export function FilterPillBar({
  value,
  options,
  onChange,
  label,
}: {
  value: string;
  options: FilterPillOption[];
  onChange: (next: string) => void;
  label: string;
}) {
  const id = useId();
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-wrap items-center gap-1.5">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => {
              if (!active) playLumiSound("tick");
              onChange(option.value);
            }}
            className={`relative inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-control px-3.5 text-sm transition-[color,transform] duration-(--motion-press) active:scale-97 ${
              active
                ? "font-medium text-accent-text"
                : "text-fg-muted hover:bg-surface-hover hover:text-fg"
            }`}
          >
            {active && (
              <motion.span
                layoutId={`filter-pill-${id}`}
                aria-hidden
                className="absolute inset-0 rounded-control bg-accent-soft ring-1 ring-line-accent/35 ring-inset"
                transition={spring.snap}
              />
            )}
            <span className="relative max-w-36 truncate">{option.label}</span>
            {option.count !== undefined && (
              <span
                className={`lumi-num relative text-xs ${
                  active ? "text-accent-text/80" : "text-fg-muted/70"
                }`}
              >
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
