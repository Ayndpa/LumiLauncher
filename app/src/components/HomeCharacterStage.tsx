import { Box, Shirt } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { SkinFigure } from "@/components/account/SkinFigure";
import { PlayerHead } from "@/components/PlayerHead";
import { HoverHint } from "@/components/ui/HoverCard";
import { useAccountStore, useCape, useCurrentAccount, useSkin } from "@/stores/accounts";
import { useEffectsLevel } from "@/stores/app";

const SkinViewer3D = lazy(() => import("@/components/account/SkinViewer3D"));

/**
 * 首页 2.0 角色微光台（严守首屏 ≤ 250 KiB 防火墙）：
 * 默认仅渲染轻量 2D 像素立绘与脚底 OKLCH 柔光环；
 * 仅当玩家显式点击「3D 预览」且非流畅降级档时才按需加载 `skinview3d`。
 * 窗口宽度 `< 1040px` 或高度 `< 680px` 自动收折，绝不挤压左下角主角。
 */
export function HomeCharacterStage() {
  const { t } = useTranslation();
  const account = useCurrentAccount();
  const skin = useSkin(account);
  const activeCape = account?.capes.find((c) => c.active)?.hash ?? null;
  const cape = useCape(activeCape);
  const openSkin = useAccountStore((s) => s.openSkin);
  const fx = useEffectsLevel();
  const [preview3d, setPreview3d] = useState(false);

  if (!account) return null;

  const canUse3D = fx !== "lite" && Boolean(skin);

  return (
    <aside
      aria-label={t("home.character.stageLabel")}
      className="pointer-events-auto absolute top-14 right-12 z-(--z-raised) hidden min-[1040px]:flex [@media(max-height:679px)]:hidden flex-col items-center rounded-panel border border-hero-chip-line bg-hero-chip/80 px-3.5 pt-3 pb-2.5 text-on-hero shadow-overlay transition-[transform,border-color,background-color] duration-(--motion-transition) hover:border-line-accent"
    >
      <div className="relative flex h-34 w-28 items-center justify-center">
        <div
          aria-hidden
          className="pointer-events-none absolute right-2 bottom-1 left-2 h-4 rounded-full opacity-85"
          style={{
            background:
              "radial-gradient(ellipse at center, color-mix(in oklch, var(--accent) 52%, transparent), transparent 72%)",
          }}
        />
        {preview3d && canUse3D && skin ? (
          <Suspense
            fallback={<SkinFigure skin={skin} model={account.skinModel} className="h-32 w-16" />}
          >
            <SkinViewer3D
              skin={skin}
              cape={cape}
              model={account.skinModel}
              width={112}
              height={136}
            />
          </Suspense>
        ) : skin ? (
          <SkinFigure skin={skin} model={account.skinModel} className="h-32 w-16" />
        ) : (
          <PlayerHead name={account.name} skin={null} className="size-16 rounded-row" />
        )}
      </div>

      <p className="mt-1 max-w-28 truncate font-medium text-xs text-on-hero">{account.name}</p>

      <div className="mt-2 flex items-center gap-1.5">
        {canUse3D && (
          <HoverHint hint={preview3d ? t("home.character.view2d") : t("home.character.view3d")}>
            <button
              type="button"
              onClick={() => setPreview3d((prev) => !prev)}
              aria-pressed={preview3d}
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-badge border border-hero-chip-line bg-hero-scrim/25 px-2 text-2xs font-medium text-on-hero transition-colors duration-(--motion-press) hover:bg-hero-chip-hover"
            >
              <Box className="size-3" aria-hidden />
              {preview3d ? "2D" : "3D"}
            </button>
          </HoverHint>
        )}
        <button
          type="button"
          onClick={() => openSkin(account.id)}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-badge border border-hero-chip-line bg-hero-scrim/25 px-2 text-2xs font-medium text-on-hero transition-colors duration-(--motion-press) hover:bg-hero-chip-hover"
        >
          <Shirt className="size-3" aria-hidden />
          {t("home.character.workshop")}
        </button>
      </div>
    </aside>
  );
}
