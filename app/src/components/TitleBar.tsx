import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Minus,
  Moon,
  Palette,
  Search,
  Square,
  Sun,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useNavigationType } from "react-router";
import { useThemeIris } from "@/lib/interactions";
import { reportError } from "@/lib/report";
import { ONBOARDING_FLOW, ONBOARDING_STEPS, useAccountStore } from "@/stores/accounts";
import { useAppStore } from "@/stores/app";
import { useGameStore } from "@/stores/game";
import { useUpdateStore } from "@/stores/updates";
import { AccountMenu } from "./account/AccountMenu";
import { LumiIcon, type LumiIconName } from "./art/LumiIcon";
import { TaskCenter } from "./TaskCenter";
import { Tooltip } from "./ui/Tooltip";

/** 标题栏右边的圆形图标按钮（设置、主题切换……） */
export function TitleIconButton({
  label,
  immersive = false,
  onClick,
  children,
}: {
  label: string;
  immersive?: boolean;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}) {
  return (
    <Tooltip label={label} side="bottom">
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className={`relative grid size-8 place-items-center rounded-icon transition-colors duration-(--motion-press) ${
          immersive
            ? "text-on-hero-muted hover:bg-hero-chip/75 hover:text-on-hero"
            : "text-fg-muted hover:bg-surface-hover hover:text-fg"
        }`}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/** 窗口三键（最小化 / 最大化还原 / 关闭）：整条标题栏高度命中区 + 圆形悬停 */
function WindowButton({
  label,
  danger = false,
  immersive = false,
  onClick,
  children,
}: {
  label: string;
  danger?: boolean;
  immersive?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const hover = danger
    ? "group-hover:bg-danger group-hover:text-on-danger"
    : immersive
      ? "group-hover:bg-hero-chip/75 group-hover:text-on-hero"
      : "group-hover:bg-surface-hover group-hover:text-fg";
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={`group grid h-full w-11 place-items-center ${immersive ? "text-on-hero-muted" : "text-fg-muted"}`}
    >
      <span
        className={`grid size-8 place-items-center rounded-icon transition-colors duration-(--motion-press) ${hover}`}
      >
        {children}
      </span>
    </button>
  );
}

/** 还原窗口双框图标（最大化态实时切换显示） */
function RestoreWindowIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="size-3.5" aria-hidden>
      <rect x="3" y="5" width="8" height="8" rx="1.2" stroke="currentColor" strokeWidth="1.35" />
      <path
        d="M5.5 5V3.8C5.5 3.36 5.86 3 6.3 3H12.2C12.64 3 13 3.36 13 3.8V9.7C13 10.14 12.64 10.5 12.2 10.5H11"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface Crumb {
  label: string;
  to?: string;
  icon?: LumiIconName;
}

const DISCOVER_KINDS = ["modpack", "mod", "resourcePack", "shader", "map", "server", "favorites"];

function useCrumbs(): Crumb[] {
  const { t } = useTranslation();
  const location = useLocation();
  const instances = useGameStore((s) => s.instances);
  const pageTitle = useAppStore((s) => s.pageTitle);
  const parts = location.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const params = new URLSearchParams(location.search);
  const nameOf = (id: string) => instances.find((i) => i.id === id)?.name ?? id;
  const library: Crumb = { label: t("nav.instances"), to: "/instances", icon: "library" };

  if (parts[0] === "instances") {
    const crumbs: Crumb[] = [library];
    if (parts[1]) crumbs.push({ label: nameOf(parts[1]) });
    return crumbs;
  }
  if (parts[0] === "discover") {
    const instanceId = params.get("instance");
    const fromInstance = params.get("from") === "instance" && instanceId;
    const fromContent = params.get("from") === "content" && instanceId;
    const wanted = params.get("fromKind") === "favorites" ? "favorites" : params.get("kind");
    const kind = wanted && DISCOVER_KINDS.includes(wanted) ? wanted : "mod";
    const explore =
      kind === "favorites"
        ? t("kind.favorites")
        : t("discover.explore", { kind: t(`kind.${kind}`) });
    const listParams = new URLSearchParams(params);
    if (listParams.get("fromKind") === "favorites") listParams.set("kind", "favorites");
    listParams.delete("fromKind");
    const listUrl = parts[1] ? `/discover?${listParams.toString()}` : undefined;
    const crumbs: Crumb[] = fromContent
      ? [library, { label: nameOf(instanceId), to: `/instances/${encodeURIComponent(instanceId)}` }]
      : fromInstance
        ? [
            library,
            { label: nameOf(instanceId), to: `/instances/${encodeURIComponent(instanceId)}` },
            { label: t("detail.add"), to: listUrl },
          ]
        : [{ label: explore, icon: "discover", to: listUrl }];
    if (parts[1]) {
      const title = (location.state as { entry?: { hit: { title: string } } } | null)?.entry?.hit
        .title;
      crumbs.push({ label: title ?? pageTitle ?? t("titlebar.project") });
    }
    return crumbs;
  }
  if (parts[0] === "dev") return [{ label: "组件展示页（开发版）" }];
  return [];
}

function useHistoryButtons() {
  const location = useLocation();
  const type = useNavigationType();
  const furthest = useRef(0);
  const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  useEffect(() => {
    furthest.current = type === "PUSH" ? idx : Math.max(furthest.current, idx);
  }, [location.key, type, idx]);
  return { canBack: idx > 0, canForward: idx < furthest.current };
}

function useHistoryKeys(canBack: boolean, canForward: boolean) {
  const navigate = useNavigate();
  const can = useRef({ canBack, canForward });
  useEffect(() => {
    can.current = { canBack, canForward };
  }, [canBack, canForward]);
  useEffect(() => {
    const go = (delta: -1 | 1) => {
      if (document.querySelector('[role="dialog"]')) return;
      if (delta < 0 ? !can.current.canBack : !can.current.canForward) return;
      navigate(delta);
    };
    const onMouse = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      if (event.type === "mouseup") go(event.button === 3 ? -1 : 1);
    };
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      go(event.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("mousedown", onMouse);
    window.addEventListener("mouseup", onMouse);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onMouse);
      window.removeEventListener("mouseup", onMouse);
      window.removeEventListener("keydown", onKey);
    };
  }, [navigate]);
}

function HistoryButton({
  label,
  disabled,
  immersive = false,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  immersive?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`grid size-8 shrink-0 place-items-center rounded-icon transition-colors duration-(--motion-press) disabled:opacity-35 disabled:hover:bg-transparent ${
        immersive
          ? "text-on-hero-muted hover:bg-hero-chip/75 hover:text-on-hero disabled:hover:text-on-hero-muted"
          : "text-fg-muted hover:bg-surface-hover hover:text-fg disabled:hover:text-fg-muted"
      }`}
    >
      {children}
    </button>
  );
}

function OnboardingSteps() {
  const { t } = useTranslation();
  const step = useAccountStore((s) => s.onboardingStep);
  const reached = useAccountStore((s) => s.onboardingReached);
  const findBlocked = useAccountStore((s) => s.onboardingFindBlocked);
  const setStep = useAccountStore((s) => s.setOnboardingStep);
  const index = ONBOARDING_FLOW.indexOf(step);
  return (
    <ol aria-label={t("onboarding.steps")} className="flex items-center gap-1">
      {ONBOARDING_STEPS.map((item, i) => {
        const current = i === index;
        const done = i < index;
        const canGo = i <= reached && !current && !findBlocked;
        return (
          <li key={item}>
            <button
              type="button"
              disabled={!canGo}
              aria-current={current ? "step" : undefined}
              onClick={() => setStep(item)}
              className={`flex h-7 items-center gap-1.5 rounded-control px-3 text-sm transition-colors duration-(--motion-press) disabled:cursor-default ${
                current
                  ? "bg-accent-soft font-medium text-accent-text"
                  : done
                    ? "text-accent-text hover:bg-surface-hover"
                    : "text-fg-muted enabled:hover:bg-surface-hover"
              }`}
            >
              {done ? (
                <Check className="size-3.5" aria-hidden />
              ) : (
                <span
                  aria-hidden
                  className={`size-1.5 rounded-icon ${current ? "bg-accent" : "bg-fg-muted/60"}`}
                />
              )}
              {t(`onboarding.step.${item}`)}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * 3.0 物理防撞三栏弹性顶栏（grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]，h-12 / 48px）：
 * - 左栏：品牌微光球圆心精确校准 x=36px 与悬浮光学脊柱共轴，沉浸首页隐藏无用前进/后退箭；
 * - 中栏：流内弹性液态玻璃搜索胶囊，视口 <1160px 或下载展开时自动让位为图标按钮，彻底根绝像素碰撞；
 * - 右栏：沉浸静默任务中心 + 昼夜虹膜切换 + 无框像素头像健康光点 + 设置微光更新点 + 窗控。
 */
export function TitleBar({
  idle = false,
  launching = false,
}: {
  idle?: boolean;
  launching?: boolean;
}) {
  const { t } = useTranslation();
  const onboarding = useAccountStore((s) => s.onboarding);
  const onboardingStep = useAccountStore((s) => s.onboardingStep);
  const appWindow = getCurrentWindow();
  const openSettings = useAppStore((s) => s.openSettings);
  const settings = useAppStore((s) => s.settings);
  const saveSettings = useAppStore((s) => s.saveSettings);
  const setPaletteOpen = useAppStore((s) => s.setPaletteOpen);
  const triggerIris = useThemeIris();
  const navigate = useNavigate();
  const crumbs = useCrumbs();
  const location = useLocation();
  const immersive = location.pathname === "/" && !onboarding;
  const hasUpdate = useUpdateStore(
    (s) => s.status.kind === "available" || s.status.kind === "handoff",
  );
  const hasActiveDownload = useGameStore((s) =>
    Object.values(s.jobs).some((j) => j.state === "running" || j.state === "paused"),
  );
  const { canBack, canForward } = useHistoryButtons();
  useHistoryKeys(canBack, canForward);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let active = true;
    const sync = () => {
      appWindow
        .isMaximized()
        .then((val) => {
          if (active) setMaximized(val);
        })
        .catch(() => undefined);
    };
    sync();
    const unlistenPromise = appWindow.onResized(sync).catch(() => undefined);
    return () => {
      active = false;
      void unlistenPromise.then((unlisten) => unlisten?.());
    };
  }, [appWindow]);

  const run = (action: () => Promise<void>, context: string) => () => {
    action().catch((error: unknown) => reportError(error, context));
  };

  const toggleDayNight = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!settings) return;
    const currentlyDark = document.documentElement.dataset.theme === "dark";
    const nextTheme = currentlyDark ? "light" : "dark";
    triggerIris(
      () => {
        void saveSettings({
          ...settings,
          appearance: { ...settings.appearance, theme: nextTheme },
        });
      },
      { clientX: event.clientX, clientY: event.clientY },
    );
  };

  const isDark =
    settings?.appearance.theme === "dark" ||
    (settings?.appearance.theme !== "light" &&
      typeof document !== "undefined" &&
      document.documentElement.dataset.theme === "dark");

  const chromeRetreat =
    immersive && launching
      ? "pointer-events-none opacity-20"
      : immersive && idle
        ? "opacity-45 hover:opacity-100 focus-within:opacity-100"
        : "opacity-100";

  return (
    <header
      data-tauri-drag-region
      className="relative z-(--z-chrome) grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2"
    >
      <nav
        data-tauri-drag-region
        aria-label={t("titlebar.where")}
        className={`flex min-w-0 items-center gap-1 pl-[28px] text-sm transition-opacity duration-(--motion-enter) ${chromeRetreat}`}
      >
        {/* 品牌微光球圆心精准对齐 x=36px（pl-[28px] + size-4/2），与左侧悬浮光学脊柱共轴 */}
        {location.pathname === "/" || onboarding ? (
          <span
            data-tauri-drag-region
            className={`inline-flex shrink-0 items-center gap-2.5 pr-2 font-semibold text-sm ${
              immersive ? "text-on-hero" : "text-fg"
            }`}
          >
            <span
              aria-hidden
              className="size-4 shrink-0 rounded-full bg-accent shadow-[0_0_8px_var(--glow)]"
            />
            {t("app.name")}
          </span>
        ) : (
          <button
            type="button"
            aria-label={t("titlebar.home")}
            onClick={() => navigate("/")}
            className="-ml-2 inline-flex h-8 shrink-0 items-center gap-2.5 rounded-control px-2 font-semibold text-fg text-sm transition-colors duration-(--motion-press) hover:bg-surface-hover"
          >
            <span
              aria-hidden
              className="size-4 shrink-0 rounded-full bg-accent shadow-[0_0_8px_var(--glow)]"
            />
            {t("app.name")}
          </button>
        )}

        {!onboarding && (!immersive || canBack || canForward) && (
          <>
            <HistoryButton
              label={t("titlebar.back")}
              disabled={!canBack}
              immersive={immersive}
              onClick={() => navigate(-1)}
            >
              <ChevronLeft className="size-[18px]" aria-hidden />
            </HistoryButton>
            <HistoryButton
              label={t("titlebar.forward")}
              disabled={!canForward}
              immersive={immersive}
              onClick={() => navigate(1)}
            >
              <ChevronRight className="size-[18px]" aria-hidden />
            </HistoryButton>
            {crumbs.length > 0 && (
              <ol className="ml-0.5 flex min-w-0 max-w-[240px] items-center gap-1">
                {crumbs.map((crumb, i) => {
                  const last = i === crumbs.length - 1;
                  const content = (
                    <>
                      {crumb.icon && <LumiIcon name={crumb.icon} className="size-4 shrink-0" />}
                      <span className="min-w-0 truncate">{crumb.label}</span>
                    </>
                  );
                  return (
                    <li key={`${i}-${crumb.label}`} className="flex min-w-0 items-center gap-1">
                      {i > 0 && <span className="shrink-0 text-fg-muted/60">›</span>}
                      {crumb.to && !last ? (
                        <button
                          type="button"
                          onClick={() => crumb.to && navigate(crumb.to)}
                          className="flex min-w-0 items-center gap-1.5 rounded-control px-1.5 py-0.5 text-fg-muted transition-colors duration-(--motion-press) hover:bg-surface-hover hover:text-fg"
                        >
                          {content}
                        </button>
                      ) : (
                        <span
                          data-tauri-drag-region
                          className={`flex min-w-0 items-center gap-1.5 px-1.5 ${last ? "font-medium text-fg" : "text-fg-muted"}`}
                        >
                          {content}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </>
        )}
      </nav>

      {/* 中栏：文档流内物理防撞居中槽，宽屏显液态玻璃胶囊，窄窗/下载展开自动让位 */}
      <div
        data-tauri-drag-region
        className={`flex items-center justify-center transition-opacity duration-(--motion-enter) ${chromeRetreat}`}
      >
        {!onboarding && !hasActiveDownload && (
          <button
            type="button"
            aria-label={t("titlebar.search")}
            onClick={() => setPaletteOpen(true)}
            className={`hidden h-8 w-[clamp(180px,22vw,280px)] items-center justify-between gap-2 rounded-control px-3 text-xs transition-colors duration-(--motion-press) min-[1160px]:flex ${
              immersive
                ? "lumi-glass-subtle border border-hero-chip-line/65 text-on-hero-muted hover:text-on-hero"
                : "border border-line-hairline bg-control-track text-fg-muted shadow-recessed hover:border-line hover:bg-surface hover:text-fg"
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Search className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{t("titlebar.searchChip")}</span>
            </span>
            <kbd
              className={`shrink-0 rounded-badge border px-1.5 py-0.5 font-mono text-2xs leading-none opacity-80 ${
                immersive
                  ? "border-hero-chip-line/60 bg-hero-scrim/30 text-on-hero-muted"
                  : "border-line-subtle bg-surface/65"
              }`}
            >
              Ctrl K
            </kbd>
          </button>
        )}
        {onboarding && onboardingStep !== "welcome" && <OnboardingSteps />}
      </div>

      <div className="flex h-full min-w-0 items-center justify-end">
        {!onboarding && (
          <div
            className={`flex items-center gap-1 pr-2 transition-opacity duration-(--motion-enter) ${chromeRetreat}`}
          >
            <div className={hasActiveDownload ? "block" : "min-[1160px]:hidden"}>
              <TitleIconButton
                label={t("titlebar.search")}
                immersive={immersive}
                onClick={() => setPaletteOpen(true)}
              >
                <Search className="size-4" aria-hidden />
              </TitleIconButton>
            </div>
            <TaskCenter immersive={immersive} />
            <TitleIconButton
              label={t("titlebar.themeToggle")}
              immersive={immersive}
              onClick={toggleDayNight}
            >
              {isDark ? (
                <Sun className="size-4" aria-hidden />
              ) : (
                <Moon className="size-4" aria-hidden />
              )}
            </TitleIconButton>
            <AccountMenu immersive={immersive} />
            {import.meta.env.DEV && (
              <TitleIconButton
                label="组件展示页（开发版）"
                immersive={immersive}
                onClick={() => navigate("/dev/components")}
              >
                <Palette className="size-4" aria-hidden />
              </TitleIconButton>
            )}
            <TitleIconButton
              label={t("titlebar.settings")}
              immersive={immersive}
              onClick={() => openSettings(hasUpdate ? "about" : undefined)}
            >
              <LumiIcon name="settings" className="size-4" />
              {hasUpdate && (
                <span
                  aria-hidden
                  className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-accent shadow-[0_0_6px_var(--accent)]"
                />
              )}
            </TitleIconButton>
          </div>
        )}
        <WindowButton
          label={t("titlebar.minimize")}
          immersive={immersive}
          onClick={run(() => appWindow.minimize(), "最小化窗口")}
        >
          <Minus className="size-4" aria-hidden />
        </WindowButton>
        <WindowButton
          label={t("titlebar.maximize")}
          immersive={immersive}
          onClick={run(() => appWindow.toggleMaximize(), "最大化窗口")}
        >
          {maximized ? <RestoreWindowIcon /> : <Square className="size-3.5" aria-hidden />}
        </WindowButton>
        <WindowButton
          danger
          label={t("titlebar.close")}
          immersive={immersive}
          onClick={run(() => appWindow.close(), "关闭窗口")}
        >
          <X className="size-4" aria-hidden />
        </WindowButton>
      </div>
    </header>
  );
}
