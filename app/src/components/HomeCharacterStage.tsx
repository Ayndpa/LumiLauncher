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
 * 首页 2.5 无框全息角色微光台（严守首屏 ≤ 250 KiB 防火墙）：
 * - 彻底去除黑底卡片、外边框与重复用户名，角色仅靠脚底 OKLCH 柔光投影轻立于右上留白处；
 * - 遵循瞬态交互原则：静止时零按钮干扰，悬停或键盘聚焦时才柔和浮现「3D 预览 / 皮肤工坊」；
 * - 仅当玩家显式点击「3D」且非流畅降级档时才按需加载 `skinview3d`。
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
      className={`group pointer-events-auto absolute top-14 right-12 z-(--z-sticky) hidden min-[1040px]:flex [@media(max-height:679px)]:hidden flex-col items-center text-on-hero transition-[opacity,transform] duration-(--motion-enter) ${
        dimmed ? "pointer-events-none scale-[0.97] opacity-20" : "opacity-92 hover:opacity-100"
      }`}
    >
      <div className="relative flex h-38 w-30 items-center justify-center">
        <div
          aria-hidden
          className="pointer-events-none absolute right-2 bottom-1 left-2 h-5 rounded-full opacity-90 transition-transform duration-(--motion-toggle) group-hover:scale-110"
          style={{
            background:
              "radial-gradient(ellipse at center, color-mix(in oklch, var(--accent) 48%, transparent), transparent 72%)",
          }}
        />
        {preview3d && canUse3D && skin ? (
          <Suspense
            fallback={<SkinFigure skin={skin} model={account.skinModel} className="h-34 w-17" />}
          >
            <SkinViewer3D
              skin={skin}
              cape={cape}
              model={account.skinModel}
              width={118}
              height={144}
            />
          </Suspense>
        ) : (
          <button
            type="button"
            aria-label={t("home.character.workshop")}
            onClick={() => openSkin(account.id)}
            className="grid cursor-pointer place-items-center rounded-panel p-1 transition-transform duration-(--motion-toggle) ease-out hover:-translate-y-1"
          >
            {skin ? (
              <SkinFigure skin={skin} model={account.skinModel} className="h-34 w-17" />
            ) : (
              <PlayerHead name={account.name} skin={null} className="size-16 rounded-row" />
            )}
          </button>
        )}
      </div>

      {/* 瞬态控制微条：静态隐身保纯净，悬停/聚焦平滑浮现 */}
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
              className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-control bg-hero-chip/75 px-2.5 text-2xs font-medium text-on-hero ring-1 ring-hero-chip-line/70 ring-inset transition-colors duration-(--motion-press) hover:bg-hero-chip-hover"
            >
              <Box className="size-3" aria-hidden />
              {preview3d ? "2D" : "3D"}
            </button>
          </HoverHint>
        )}
        <button
          type="button"
          onClick={() => openSkin(account.id)}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-control bg-hero-chip/75 px-2.5 text-2xs font-medium text-on-hero ring-1 ring-hero-chip-line/70 ring-inset transition-colors duration-(--motion-press) hover:bg-hero-chip-hover"
        >
          <Shirt className="size-3" aria-hidden />
          {t("home.character.workshop")}
        </button>
      </div>
    </aside>
  );
}
