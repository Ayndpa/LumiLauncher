import { motion } from "motion/react";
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

function RailTab({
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
    <Tooltip label={`${label} (${shortcut})`} side="right">
      <NavLink
        to={to}
        end={end}
        aria-label={label}
        onPointerEnter={preload}
        onFocus={preload}
        onClick={respondToClick}
        className={({ isActive: active, isPending }) =>
          `lumi-nav-link lumi-melted-icon relative grid size-10 shrink-0 place-items-center rounded-icon active:scale-95 ${
            active
              ? "is-active text-accent"
              : isPending
                ? immersive
                  ? "text-on-hero"
                  : "text-fg"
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
                layoutId="rail-active-stroke"
                aria-hidden
                className="absolute top-1/2 -left-2.5 h-4 w-[3px] -translate-y-1/2 rounded-control bg-accent shadow-[0_0_10px_var(--accent)]"
                transition={spring.silky}
              />
            )}
            <span className="lumi-nav-hover relative flex items-center justify-center">
              <span ref={glyph} className="lumi-nav-glyph flex">
                <LumiIcon
                  name={icon}
                  active={active}
                  className={`lumi-kinetic-${icon} size-[19px] ${active ? "lumi-icon-lit" : ""} ${
                    icon === "discover" ? "lumi-rail-star" : "lumi-rail-lift"
                  }`}
                />
              </span>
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
 * 1C 无轨隐形纯图标左栏（SideRail）：
 * - 零轨道底色、零侧边分割线、零方框外衣，4 枚纯裸图标直接融于左侧背景光影；
 * - 当前项仅以同源主色微光晕与左缘 3px 细光柱点亮，悬停浮出微光晕与右侧提示文字。
 */
export function SideRail({
  immersive = false,
  launching = false,
}: {
  immersive?: boolean;
  launching?: boolean;
}) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const [creatingLoaded, setCreatingLoaded] = useState(false);
  const runningInstanceId = useGameStore(
    (s) => Object.values(s.sessions).find((session) => isActive(session))?.instanceId ?? null,
  );
  const openLog = useGameStore((s) => s.openLog);

  return (
    <>
      <aside
        aria-label={t("nav.home")}
        data-mat={immersive ? "obsidian" : undefined}
        className={`pointer-events-none absolute top-1/2 left-3.5 z-(--z-chrome) flex -translate-y-1/2 flex-col items-center gap-3.5 transition-opacity duration-(--motion-enter) ${
          immersive && launching ? "opacity-0" : "opacity-100"
        }`}
      >
        <nav className="pointer-events-auto flex flex-col items-center gap-3.5">
          <RailTab
            to="/"
            icon="home"
            label={t("nav.home")}
            shortcut="Ctrl 1"
            end
            immersive={immersive}
          />
          <RailTab
            to="/instances"
            icon="library"
            label={t("nav.instances")}
            shortcut="Ctrl 2"
            immersive={immersive}
            preload={preloadInstances}
          />
          <RailTab
            to="/discover"
            icon="discover"
            label={t("nav.discover")}
            shortcut="Ctrl 3"
            immersive={immersive}
            preload={preloadDiscover}
          />
          <span
            aria-hidden
            className={`my-0.5 h-px w-4 ${immersive ? "bg-hero-chip-line/70" : "bg-line"}`}
          />
          <Tooltip label={t("nav.newInstance")} side="right">
            <button
              type="button"
              aria-label={t("nav.newInstance")}
              onClick={() => {
                setCreatingLoaded(true);
                setCreating(true);
              }}
              className={`lumi-melted-icon group/plus grid size-10 shrink-0 place-items-center rounded-icon active:scale-95 ${
                immersive ? "text-on-hero-muted hover:text-on-hero" : "text-fg-muted hover:text-fg"
              }`}
            >
              <LumiIcon name="add" className="lumi-kinetic-add lumi-rail-plus size-[19px]" />
            </button>
          </Tooltip>
          {runningInstanceId && (
            <Tooltip label={t("capsule.log")} side="right">
              <button
                type="button"
                aria-label={t("capsule.log")}
                onClick={() => void openLog(runningInstanceId)}
                className="lumi-melted-icon grid size-10 shrink-0 place-items-center rounded-icon"
              >
                <span className="relative flex size-2.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-65" />
                  <span className="relative inline-flex size-2.5 rounded-full bg-success" />
                </span>
              </button>
            </Tooltip>
          )}
        </nav>
      </aside>
      {creatingLoaded && (
        <Suspense fallback={null}>
          <NewInstanceDialog open={creating} onClose={() => setCreating(false)} />
        </Suspense>
      )}
    </>
  );
}
