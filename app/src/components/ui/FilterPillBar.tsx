import { playLumiSound } from "@/lib/sound";

export interface FilterPillOption {
  value: string;
  label: string;
  count?: number;
}

/**
 * 3.0 统一高度分组筛选条（h-9 胶囊形态，与搜索框、Segmented 严格等高同几何）：
 * 取消借用 ActionChip 带来的 3px 左侧竖条与方框冲突，选中态遵循六色角色（bg-accent-soft text-accent-text）。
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
            className={`inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-control px-3.5 text-sm transition-[background-color,color,transform] duration-(--motion-press) active:scale-97 ${
              active
                ? "bg-accent-soft font-medium text-accent-text"
                : "text-fg-muted hover:bg-surface-hover hover:text-fg"
            }`}
          >
            <span className="max-w-36 truncate">{option.label}</span>
            {option.count !== undefined && (
              <span
                className={`lumi-num text-xs ${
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
