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
 * 首页 3.0 地平线融合舞台化角色（《星布谷地》温暖陪伴 × PS6 电影空间）：
 * - 告别右上虚空悬空贴纸，放大立绘比例并沉降锚定于右侧地平线上方，叠加同源 --accent 氛围背光晕与地影；
 * - 静止时零按钮无框入景，悬停或聚焦才轻浮液态玻璃「3D / 皮肤工坊」瞬态微条；
 * - 严守首屏防火墙：`skinview3d` 仅在玩家主动切 3D 且非流畅档时按需加载。
 */
export function HomeCharacterStage({ dimmed = false }: { dimmed?: boolean }) {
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
      className={`group pointer-events-auto absolute right-[clamp(32px,6vw,96px)] bottom-[clamp(156px,22vh,220px)] z-(--z-sticky) hidden min-[1060px]:flex [@media(max-height:679px)]:hidden flex-col items-center text-on-hero transition-[opacity,transform] duration-(--motion-enter) ${
        dimmed ? "pointer-events-none scale-[0.96] opacity-15" : "opacity-95 hover:opacity-100"
      }`}
      style={{
        transform: "translate3d(calc(var(--cam-x, 0) * 8px), calc(var(--cam-y, 0) * 5px), 0)",
      }}
    >
      <div className="relative flex h-48 w-36 items-end justify-center pb-2">
        {/* 同源 --accent 氛围背光晕，让角色自然融入世界天光 */}
        <div
          aria-hidden
          className="pointer-events-none absolute -inset-x-6 top-2 bottom-0 rounded-full opacity-75 transition-opacity duration-(--motion-enter) group-hover:opacity-100"
          style={{
            background:
              "radial-gradient(ellipse 68% 64% at 50% 56%, color-mix(in oklch, var(--accent) 26%, transparent) 0%, transparent 72%)",
          }}
        />
        {/* 脚底柔和椭圆地影与微光环 */}
        <div
          aria-hidden
          className="pointer-events-none absolute right-3 bottom-0 left-3 h-6 rounded-full opacity-90 transition-transform duration-(--motion-toggle) group-hover:scale-110"
          style={{
            background:
              "radial-gradient(ellipse at center, color-mix(in oklch, var(--accent) 44%, transparent) 0%, color-mix(in oklch, var(--hero-scrim) 45%, transparent) 54%, transparent 76%)",
          }}
        />
        {preview3d && canUse3D && skin ? (
          <Suspense
            fallback={<SkinFigure skin={skin} model={account.skinModel} className="h-44 w-22" />}
          >
            <SkinViewer3D
              skin={skin}
              cape={cape}
              model={account.skinModel}
              width={136}
              height={176}
            />
          </Suspense>
        ) : (
          <button
            type="button"
            aria-label={t("home.character.workshop")}
            onClick={() => openSkin(account.id)}
            className="relative grid cursor-pointer place-items-center rounded-panel p-1 transition-transform duration-(--motion-toggle) ease-out hover:-translate-y-1.5"
          >
            {skin ? (
              <SkinFigure skin={skin} model={account.skinModel} className="h-44 w-22" />
            ) : (
              <PlayerHead name={account.name} skin={null} className="size-20 rounded-panel" />
            )}
          </button>
        )}
      </div>

      {/* 瞬态液态玻璃控制微条：静态隐身保纯净，悬停/聚焦平滑浮现 */}
      <div
        className={`mt-1.5 flex items-center gap-1.5 transition-[opacity,transform] duration-(--motion-toggle) ease-out ${
          preview3d
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-1 opacity-0 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100"
        }`}
      >
        {canUse3D && (
          <HoverHint hint={preview3d ? t("home.character.view2d") : t("home.character.view3d")}>
            <button
              type="button"
              onClick={() => setPreview3d((prev) => !prev)}
              aria-pressed={preview3d}
              className="lumi-glass-subtle inline-flex h-6 cursor-pointer items-center gap-1 rounded-control border border-hero-chip-line/70 px-2.5 text-2xs font-medium text-on-hero transition-colors duration-(--motion-press) hover:border-line-accent"
            >
              <Box className="size-3" aria-hidden />
              {preview3d ? "2D" : "3D"}
            </button>
          </HoverHint>
        )}
        <button
          type="button"
          onClick={() => openSkin(account.id)}
          className="lumi-glass-subtle inline-flex h-6 cursor-pointer items-center gap-1 rounded-control border border-hero-chip-line/70 px-2.5 text-2xs font-medium text-on-hero transition-colors duration-(--motion-press) hover:border-line-accent"
        >
          <Shirt className="size-3" aria-hidden />
          {t("home.character.workshop")}
        </button>
      </div>
    </aside>
  );
}
