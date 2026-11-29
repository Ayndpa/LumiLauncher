import type { ReactNode } from "react";

type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "hero";

const tones: Record<Tone, string> = {
  neutral: "bg-surface-chip text-fg/85 ring-1 ring-line-subtle ring-inset dark:text-fg/90",
  accent: "bg-accent-soft text-accent-text",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  hero: "bg-hero-chip text-on-hero ring-1 ring-hero-chip-line ring-inset",
};

/** 2.0 静态只读微章（Tier 5 形态语义：rounded-badge 6px、无 hover、无手型光标），与可点 ActionChip 彻底分离。 */
export function Tag({
  tone = "neutral",
  className = "",
  children,
}: {
  tone?: Tone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-badge px-2 py-0.5 text-2xs font-medium leading-4 ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
