import { Box, LogIn, Shirt, Sparkles, UserRound } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { SkinFigure } from "@/components/account/SkinFigure";
import { PlayerHead } from "@/components/PlayerHead";
import { HoverHint } from "@/components/ui/HoverCard";
import type { AccountHealthStatus } from "@/lib/bindings";
import { useAccountStore, useCape, useCurrentAccount, useSkin } from "@/stores/accounts";
import { useEffectsLevel } from "@/stores/app";

const SkinViewer3D = lazy(() => import("@/components/account/SkinViewer3D"));

function healthDotClass(status: AccountHealthStatus | undefined): string {
  switch (status) {
    case "ready":
      return "bg-success";
    case "needsRelogin":
    case "networkError":
      return "bg-warning";
    case "verifying":
      return "bg-accent animate-pulse";
    default:
      return "bg-on-hero-muted/50";
  }
}

function useWideStage(): boolean {
  const [wide, setWide] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 1280px)").matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const sync = () => setWide(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return wide;
}

/**
 * 首页 3.2 · 右上宽银幕互动伴生舞台（HomeCharacterStage）：
 * - 已登录：自适应缩放立绘（普通 h-44 / 最大化 xl:h-52），3D 态默认关闭自旋（autoRotate={false}）保持 3/4 站姿且可手动拖动；
 *   脚下常驻极净无框「身份胶囊」（大头像 + 玩家名 + 实时健康点，点击呼出账号面板），悬停轻浮「3D/2D · 皮肤工坊」；
 * - 未登录：呈现发光液态玻璃「冒险者档案登录邀请卡」，最大化全屏下登录入口一眼可见、充满仪式感。
 */
export function HomeCharacterStage({ dimmed = false }: { dimmed?: boolean }) {
  const { t } = useTranslation();
  const account = useCurrentAccount();
  const skin = useSkin(account);
  const activeCape = account?.capes.find((c) => c.active)?.hash ?? null;
  const cape = useCape(activeCape);
  const openSkin = useAccountStore((s) => s.openSkin);
  const setMenuOpen = useAccountStore((s) => s.setMenuOpen);
  const setAddOpen = useAccountStore((s) => s.setAddOpen);
  const healthStatus = useAccountStore((s) => (account ? s.health[account.id]?.status : undefined));
  const fx = useEffectsLevel();
  const [preview3d, setPreview3d] = useState(false);
  const wide = useWideStage();

  const stagePos =
    "pointer-events-auto absolute top-[clamp(64px,10vh,108px)] right-[clamp(40px,6vw,108px)] z-(--z-sticky) hidden min-[960px]:flex flex-col items-center text-on-hero transition-[opacity,transform] duration-(--motion-enter)";

  if (!account) {
    return (
      <aside
        aria-label={t("account.addTitle")}
        className={`${stagePos} ${dimmed ? "pointer-events-none scale-[0.96] opacity-15" : "opacity-100"}`}
        style={{
          transform: "translate3d(calc(var(--cam-x, 0) * 6px), calc(var(--cam-y, 0) * 4px), 0)",
        }}
      >
        <div className="lumi-glass-hud relative flex w-[244px] flex-col items-center overflow-hidden rounded-dialog border border-hero-chip-line/65 px-5 py-6 text-center xl:w-[272px]">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-10 inset-x-4 h-36 rounded-full opacity-80"
            style={{
              background:
                "radial-gradient(ellipse at center, color-mix(in oklch, var(--accent) 34%, transparent) 0%, transparent 72%)",
            }}
          />
          <div className="relative grid size-16 place-items-center rounded-panel bg-accent/16 ring-1 ring-line-accent/70">
            <UserRound className="size-8 text-accent" aria-hidden />
            <Sparkles className="absolute -top-1.5 -right-1.5 size-4 text-accent" aria-hidden />
          </div>
          <p className="relative mt-4 font-semibold text-base text-on-hero">
            {t("home.character.signInTitle")}
          </p>
          <p className="relative mt-1 text-on-hero-muted text-xs leading-relaxed">
            {t("home.character.signInHint")}
          </p>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="relative mt-4 inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-control bg-accent px-4 font-medium text-on-accent text-sm shadow-cta transition-[background-color,transform] duration-(--motion-press) hover:bg-accent-hover active:scale-[0.98]"
          >
            <LogIn className="size-4 shrink-0" aria-hidden />
            <span>{t("account.microsoft.signIn")}</span>
          </button>
        </div>
      </aside>
    );
  }

  const canUse3D = fx !== "lite" && Boolean(skin);

  return (
    <aside
      aria-label={t("home.character.stageLabel")}
      className={`group ${stagePos} ${
        dimmed ? "pointer-events-none scale-[0.96] opacity-15" : "opacity-95 hover:opacity-100"
      }`}
      style={{
        transform: "translate3d(calc(var(--cam-x, 0) * 8px), calc(var(--cam-y, 0) * 5px), 0)",
      }}
    >
      <div className="relative flex h-48 w-36 items-end justify-center pb-2 xl:h-56 xl:w-44">
        {/* 同源 --accent 氛围影棚背光晕 */}
        <div
          aria-hidden
          className="pointer-events-none absolute -inset-x-6 top-0 bottom-0 rounded-full opacity-80 transition-opacity duration-(--motion-enter) group-hover:opacity-100"
          style={{
            background:
              "radial-gradient(ellipse 68% 64% at 50% 54%, color-mix(in oklch, var(--accent) 30%, transparent) 0%, transparent 72%)",
          }}
        />
        {/* 脚底柔和雾影与微光托底 */}
        <div
          aria-hidden
          className="pointer-events-none absolute right-4 bottom-0 left-4 h-5 rounded-full opacity-85 transition-transform duration-(--motion-toggle) group-hover:scale-110"
          style={{
            background:
              "radial-gradient(ellipse at center, color-mix(in oklch, var(--accent) 44%, transparent) 0%, color-mix(in oklch, var(--hero-scrim) 42%, transparent) 56%, transparent 78%)",
          }}
        />
        {preview3d && canUse3D && skin ? (
          <Suspense
            fallback={
              <SkinFigure
                skin={skin}
                model={account.skinModel}
                className="h-44 w-22 xl:h-52 xl:w-26"
              />
            }
          >
            <SkinViewer3D
              skin={skin}
              cape={cape}
              model={account.skinModel}
              width={wide ? 156 : 132}
              height={wide ? 196 : 168}
              pose="idle"
              autoRotate={false}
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
              <SkinFigure
                skin={skin}
                model={account.skinModel}
                className="h-44 w-22 xl:h-52 xl:w-26"
              />
            ) : (
              <PlayerHead name={account.name} skin={null} className="size-20 rounded-panel" />
            )}
          </button>
        )}
      </div>

      {/* 伴生身份胶囊：大头像 + 名字 + 实时健康点，点击直达账号切换 */}
      <button
        type="button"
        aria-label={`${account.name} · ${t("home.character.switchAccount")}`}
        onClick={() => setMenuOpen(true)}
        className="lumi-glass-subtle mt-2 inline-flex h-9 max-w-52 cursor-pointer items-center gap-2 rounded-control border border-hero-chip-line/65 pr-3.5 pl-1.5 text-on-hero transition-[background-color,border-color,transform] duration-(--motion-press) hover:border-line-accent hover:bg-hero-chip-hover active:scale-[0.98]"
      >
        <span className="relative inline-flex shrink-0">
          <PlayerHead name={account.name} skin={skin} className="size-7 rounded-icon" />
          <span
            aria-hidden
            className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-hero-scrim/90 ${healthDotClass(healthStatus)}`}
          />
        </span>
        <span className="truncate font-medium text-sm">{account.name}</span>
      </button>

      {/* 瞬态液态玻璃控制微条：悬停 / 聚焦 / 3D 预览态平滑浮现 */}
      <div
        className={`mt-2 flex items-center gap-1.5 transition-[opacity,transform] duration-(--motion-toggle) ease-out ${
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
              className="lumi-glass-subtle inline-flex h-6 cursor-pointer items-center gap-1 rounded-control border border-hero-chip-line/70 px-2.5 font-medium text-2xs text-on-hero transition-colors duration-(--motion-press) hover:border-line-accent"
            >
              <Box className="size-3" aria-hidden />
              {preview3d ? "2D" : "3D"}
            </button>
          </HoverHint>
        )}
        <button
          type="button"
          onClick={() => openSkin(account.id)}
          className="lumi-glass-subtle inline-flex h-6 cursor-pointer items-center gap-1 rounded-control border border-hero-chip-line/70 px-2.5 font-medium text-2xs text-on-hero transition-colors duration-(--motion-press) hover:border-line-accent"
        >
          <Shirt className="size-3" aria-hidden />
          {t("home.character.workshop")}
        </button>
      </div>
    </aside>
  );
}
