import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Settings } from "@/lib/bindings";
import { ownAccent } from "@/lib/cover";
import { playLumiSound } from "@/lib/sound";
import { accentStyle, applyAccent } from "@/lib/themeEngine";
import { Switch } from "../ui/Switch";

/** 可选的主色（色相、彩度）。亮度按对比度自动算，深浅色下字都看得清 */
export const ACCENT_SWATCHES = [
  { key: "sky", hue: 245, chroma: 0.15 },
  { key: "lake", hue: 215, chroma: 0.14 },
  { key: "mint", hue: 180, chroma: 0.12 },
  { key: "leaf", hue: 145, chroma: 0.14 },
  { key: "lime", hue: 115, chroma: 0.15 },
  { key: "amber", hue: 70, chroma: 0.15 },
  { key: "coral", hue: 30, chroma: 0.15 },
  { key: "sakura", hue: 355, chroma: 0.13 },
  { key: "violet", hue: 295, chroma: 0.14 },
] as const;

/** 和某个色块是不是同一个颜色（色相差不到 1 度就算） */
function same(a: { hue: number; chroma: number }, b: { hue: number; chroma: number }) {
  const delta = Math.abs(((((a.hue - b.hue) % 360) + 540) % 360) - 180);
  return delta < 1 && Math.abs(a.chroma - b.chroma) < 0.005;
}

/**
 * 3.0 主色色板工作室：带光晕选中环的色珠阵列 + 光学对比样张带 + 「跟着世界变」。
 * 选了马上换（整套界面平滑换色）；设置弹窗「外观」与首次运行引导共用。
 */
export function AccentPicker({
  settings,
  update,
}: {
  settings: Settings;
  update: (change: (current: Settings) => Settings) => void;
}) {
  const { t } = useTranslation();
  const own = ownAccent(settings);
  const follow = settings.appearance.accentFollowWorld;
  const activeSwatch = ACCENT_SWATCHES.find((swatch) => same(own, swatch));

  return (
    <div className="flex flex-col gap-4">
      <div
        className="flex flex-wrap items-center gap-3 py-1"
        role="radiogroup"
        aria-label={t("accent.label")}
      >
        {ACCENT_SWATCHES.map((swatch) => {
          const selected = same(own, swatch);
          return (
            <button
              key={swatch.key}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={t(`accent.swatch.${swatch.key}`)}
              onClick={() => {
                if (!selected) playLumiSound("tick");
                applyAccent(swatch.hue, swatch.chroma);
                update((s) => ({
                  ...s,
                  appearance: {
                    ...s.appearance,
                    accentHue: swatch.hue,
                    accentChroma: swatch.chroma,
                  },
                }));
              }}
              style={accentStyle(swatch.hue, swatch.chroma)}
              className={`accent-scope relative grid size-9 place-items-center rounded-icon bg-accent text-on-accent transition-[transform,box-shadow] duration-(--motion-press) active:scale-95 ${
                selected
                  ? "scale-105 shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--accent),0_6px_16px_-3px_var(--glow)]"
                  : "border border-line-hairline shadow-raised hover:scale-110"
              }`}
            >
              {selected && <Check className="size-4 stroke-[2.5]" aria-hidden />}
            </button>
          );
        })}
      </div>

      <div
        aria-hidden
        className="flex flex-wrap items-center justify-between gap-3 rounded-row border border-line-hairline bg-surface-2/80 px-3.5 py-2.5 shadow-recessed"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="size-2.5 shrink-0 rounded-full bg-accent shadow-[0_0_8px_var(--glow)]" />
          <span className="truncate font-medium text-accent-text text-xs">
            {t("accent.previewSample")}
          </span>
          {activeSwatch && (
            <span className="rounded-badge border border-line-hairline bg-surface px-1.5 py-0.5 text-2xs text-fg-muted">
              {t(`accent.swatch.${activeSwatch.key}`)}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-badge border border-line-accent/35 bg-accent-soft px-2.5 py-1 font-medium text-2xs text-accent-text">
            {t("accent.previewTag")}
          </span>
          <span className="rounded-control bg-accent px-3 py-1 font-medium text-2xs text-on-accent shadow-cta">
            {t("accent.previewCta")}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 border-line-hairline border-t pt-3.5">
        <p className="font-medium text-fg text-sm">{t("accent.follow")}</p>
        <Switch
          checked={follow}
          label={t("accent.follow")}
          onChange={(accentFollowWorld) =>
            update((s) => ({ ...s, appearance: { ...s.appearance, accentFollowWorld } }))
          }
        />
      </div>
    </div>
  );
}
