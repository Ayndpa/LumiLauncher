import { type LucideIcon, Monitor, Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ThemeMode } from "@/lib/bindings";
import { ChoiceCard } from "../ui/ChoiceCard";

const THEME_CARDS: { value: ThemeMode; labelKey: string; icon: LucideIcon }[] = [
  { value: "system", labelKey: "settings.themeSystem", icon: Monitor },
  { value: "light", labelKey: "settings.themeLight", icon: Sun },
  { value: "dark", labelKey: "settings.themeDark", icon: Moon },
];

/** 纯 CSS 微缩 Lumi 窗口样张：复用 [data-theme] 语义令牌并实时同步当前主色，零颜色字面量 */
function MiniWindowMockup({ mode }: { mode: "light" | "dark" }) {
  return (
    <div data-theme={mode} aria-hidden className="flex h-full w-full flex-col bg-bg text-fg">
      <div className="flex h-3.5 shrink-0 items-center justify-between border-line-hairline border-b px-2">
        <div className="flex items-center gap-1">
          <span className="size-1.5 rounded-pill bg-accent" />
          <span className="h-1 w-6 rounded-pill bg-fg-muted/35" />
        </div>
        <div className="flex items-center gap-1">
          <span className="size-1 rounded-pill bg-fg-muted/30" />
          <span className="size-1 rounded-pill bg-fg-muted/30" />
          <span className="size-1 rounded-pill bg-fg-muted/30" />
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="flex w-4 shrink-0 flex-col items-center gap-1.5 py-1.5">
          <span className="h-2.5 w-1.5 rounded-pill bg-accent" />
          <span className="size-1.5 rounded-pill bg-fg-muted/25" />
          <span className="size-1.5 rounded-pill bg-fg-muted/25" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col rounded-tl-badge bg-mat-well p-1.5">
          <div className="flex flex-1 flex-col justify-between rounded-badge lumi-mat-card p-1.5">
            <div className="flex flex-col gap-1">
              <span className="h-1.5 w-3/5 rounded-pill bg-fg/75" />
              <span className="h-1 w-2/5 rounded-pill bg-fg-muted/35" />
            </div>
            <div className="flex items-center justify-between gap-1">
              <span className="h-2.5 w-7 rounded-pill bg-accent" />
              <span className="h-2 w-4 rounded-badge bg-accent-soft" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 三联微缩窗口主题选择卡（跟随系统 / 浅色 / 深色）：实时反映当前主色与昼夜表面层次。 */
export function ThemePreviewCards({
  value,
  onChange,
}: {
  value: ThemeMode;
  onChange: (theme: ThemeMode) => void;
}) {
  const { t } = useTranslation();
  return (
    <div role="radiogroup" aria-label={t("settings.theme")} className="grid grid-cols-3 gap-3">
      {THEME_CARDS.map(({ value: mode, labelKey, icon: Icon }) => {
        const active = value === mode;
        return (
          <ChoiceCard
            key={mode}
            selected={active}
            onClick={() => onChange(mode)}
            className="group flex flex-col gap-2 p-2"
          >
            <div className="relative h-[78px] w-full overflow-hidden rounded-badge lumi-image-lift">
              {mode === "system" ? (
                <>
                  <MiniWindowMockup mode="light" />
                  <div
                    aria-hidden
                    className="absolute inset-0"
                    style={{ clipPath: "polygon(54% 0, 100% 0, 100% 100%, 40% 100%)" }}
                  >
                    <MiniWindowMockup mode="dark" />
                  </div>
                </>
              ) : (
                <MiniWindowMockup mode={mode} />
              )}
            </div>
            <span className="inline-flex min-w-0 items-center gap-1.5 px-1 pt-0.5 font-medium text-xs">
              <Icon className={`size-4 shrink-0 ${active ? "" : "text-fg-muted"}`} aria-hidden />
              <span className="truncate">{t(labelKey)}</span>
            </span>
          </ChoiceCard>
        );
      })}
    </div>
  );
}
