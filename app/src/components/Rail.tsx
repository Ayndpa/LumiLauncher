import { LayoutGroup, motion } from "motion/react";
import { lazy, type MouseEvent, Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import { duration, ease, spring } from "@/lib/motion";
import { logError } from "@/lib/report";
import { playLumiSound } from "@/lib/sound";
import { isActive, useGameStore } from "@/stores/game";
import { LumiIcon } from "./art/LumiIcon";
import { Tooltip } from "./ui/Tooltip";

const NewInstanceDialog = lazy(async () => ({
  default: (await import("./NewInstanceDialog")).NewInstanceDialog,
}));

const iconMovement = {
  home: ["translateY(1px)", "translateY(-1.5px)", "translateY(0)"],
  library: ["rotate(0deg)", "rotate(-8deg)", "rotate(0deg)"],
  discover: ["rotate(0deg) scale(0.96)", "rotate(10deg) scale(1.05)", "rotate(0deg) scale(1)"],
};

function TopNavTab({
  to,
  icon,
  label,
  shortcut,
  end = false,
  immersive = false,
  preload,
}: {
  to: string;
  icon: keyof typeof iconMovement;
  label: string;
  shortcut: string;
  end?: boolean;
  immersive?: boolean;
  preload?: () => void;
}) {
  const glyph = useRef<HTMLSpanElement>(null);
  const movement = useRef<Animation | undefined>(undefined);
  useEffect(() => () => movement.current?.cancel(), []);

  function respondToClick(event: MouseEvent<HTMLAnchorElement>) {
    playLumiSound("tick");
    if (
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    const { fx, reduceMotion } = document.documentElement.dataset;
    if (
      fx !== "rich" ||
      reduceMotion === "true" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    movement.current?.cancel();
    movement.current = glyph.current?.animate(
      iconMovement[icon].map((transform) => ({ transform })),
      { duration: duration.enter * 1000, easing: `cubic-bezier(${ease.out.join(",")})` },
    );
  }

  return (
    <Tooltip label={`${label} (${shortcut})`} side="bottom">
      <NavLink
        to={to}
        end={end}
        aria-label={label}
        onPointerEnter={preload}
        onFocus={preload}
        onClick={respondToClick}
        className={({ isActive: active, isPending }) =>
          `lumi-nav-link relative inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-control px-2.5 font-medium text-xs transition-[color,background-color,scale] duration-(--motion-press) active:scale-97 ${
            active
              ? immersive
                ? "text-on-hero"
                : "text-accent-text"
              : isPending
                ? immersive
                  ? "bg-hero-chip/65 text-on-hero"
                  : "bg-surface-hover text-fg"
                : immersive
                  ? "text-on-hero-muted hover:text-on-hero"
                  : "text-fg-muted hover:text-fg"
          }`
        }
      >
        {({ isActive: active }) => (
          <>
            {active && (
              <motion.span
                layoutId="top-nav-active"
                aria-hidden
                className={`absolute inset-0 rounded-control ${
                  immersive
                    ? "bg-hero-chip/90 ring-1 ring-hero-chip-line/70 ring-inset"
                    : "bg-surface shadow-raised ring-1 ring-line/65 ring-inset"
                }`}
                transition={spring.silky}
              />
            )}
            <span className="lumi-nav-hover relative flex items-center gap-1.5">
              <span ref={glyph} className="lumi-nav-glyph flex">
                <LumiIcon
                  name={icon}
                  active={active}
                  className={`size-[15px] ${active ? "lumi-icon-lit" : ""}`}
                />
              </span>
              <span className="hidden min-[1080px]:inline">{label}</span>
            </span>
          </>
        )}
      </NavLink>
    </Tooltip>
  );
}

function preloadInstances() {
  void import("@/pages/InstancesPage").catch((error: unknown) => logError(error, "预加载实例库"));
}

function preloadDiscover() {
  void import("@/pages/DiscoverPage").catch((error: unknown) => logError(error, "预加载发现内容"));
}

/**
 * 3.2 顶栏一体化空间导航胶囊（取代旧左侧栏，释放 100vw 全宽画布）：
 * - 统一液态光学胶囊收纳「首页 / 实例库 / 发现内容」+「+ 新建实例」+ 运行态绿色脉搏灯；
 * - 激活项采用同源 spring `layoutId="top-nav-active"` 顺滑滑轨，窄窗自动收拢为图标态。
 */
export function TopNav({ immersive = false }: { immersive?: boolean }) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const [creatingLoaded, setCreatingLoaded] = useState(false);
  const runningInstanceId = useGameStore(
    (s) => Object.values(s.sessions).find((session) => isActive(session))?.instanceId ?? null,
  );
  const openLog = useGameStore((s) => s.openLog);

  return (
    <LayoutGroup id="top-spatial-nav">
      <div
        role="navigation"
        aria-label={t("nav.home")}
        className={`flex h-9 shrink-0 items-center gap-0.5 rounded-control p-1 ${
          immersive
            ? "lumi-glass-subtle border border-hero-chip-line/65"
            : "border border-line-hairline bg-control-track shadow-recessed"
        }`}
      >
        <TopNavTab
          to="/"
          icon="home"
          label={t("nav.home")}
          shortcut="Ctrl 1"
          end
          immersive={immersive}
        />
        <TopNavTab
          to="/instances"
          icon="library"
          label={t("nav.instances")}
          shortcut="Ctrl 2"
          immersive={immersive}
          preload={preloadInstances}
        />
        <TopNavTab
          to="/discover"
          icon="discover"
          label={t("nav.discover")}
          shortcut="Ctrl 3"
          immersive={immersive}
          preload={preloadDiscover}
        />
        <span
          aria-hidden
          className={`mx-1 h-4 w-px shrink-0 ${immersive ? "bg-hero-chip-line/60" : "bg-line"}`}
        />
        <Tooltip label={t("nav.newInstance")} side="bottom">
          <button
            type="button"
            aria-label={t("nav.newInstance")}
            onClick={() => {
              setCreatingLoaded(true);
              setCreating(true);
            }}
            className={`grid size-7 shrink-0 place-items-center rounded-icon transition-[background-color,color,scale] duration-(--motion-press) active:scale-95 ${
              immersive
                ? "text-on-hero-muted hover:bg-hero-chip/80 hover:text-on-hero"
                : "text-fg-muted hover:bg-surface hover:text-fg"
            }`}
          >
            <LumiIcon name="add" className="size-4" />
          </button>
        </Tooltip>
        {runningInstanceId && (
          <Tooltip label={t("capsule.log")} side="bottom">
            <button
              type="button"
              aria-label={t("capsule.log")}
              onClick={() => void openLog(runningInstanceId)}
              className={`grid size-7 shrink-0 place-items-center rounded-icon transition-colors duration-(--motion-press) ${
                immersive ? "hover:bg-hero-chip/80" : "hover:bg-surface"
              }`}
            >
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-65" />
                <span className="relative inline-flex size-2 rounded-full bg-success" />
              </span>
            </button>
          </Tooltip>
        )}
      </div>
      {creatingLoaded && (
        <Suspense fallback={null}>
          <NewInstanceDialog open={creating} onClose={() => setCreating(false)} />
        </Suspense>
      )}
    </LayoutGroup>
  );
}
