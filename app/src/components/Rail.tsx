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

const tone = (active: boolean) =>
  active ? "text-accent" : "text-fg-muted hover:bg-surface-hover hover:text-fg";

const iconMovement = {
  home: ["translateY(1px)", "translateY(-2px)", "translateY(0)"],
  library: ["rotate(0deg)", "rotate(-9deg)", "rotate(0deg)"],
  discover: ["rotate(0deg) scale(0.96)", "rotate(11deg) scale(1.05)", "rotate(0deg) scale(1)"],
};

function NavIcon({
  to,
  icon,
  label,
  shortcut,
  end = false,
  preload,
}: {
  to: string;
  icon: keyof typeof iconMovement;
  label: string;
  shortcut: string;
  end?: boolean;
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
    <Tooltip label={`${label} (${shortcut})`}>
      <NavLink
        to={to}
        end={end}
        aria-label={label}
        onPointerEnter={preload}
        onFocus={preload}
        onClick={respondToClick}
        className={({ isActive: active, isPending }) =>
          `lumi-nav-link relative grid size-10 place-items-center rounded-icon transition-[background-color,color,scale] duration-(--motion-press) active:scale-95 ${isPending && !active ? "bg-surface-hover text-fg" : tone(active)}`
        }
      >
        {({ isActive: active }) => (
          <>
            {active && (
              <>
                <motion.span
                  layoutId="rail-active"
                  className="absolute inset-0 rounded-icon bg-accent-soft"
                  transition={spring.silky}
                />
                <motion.span
                  layoutId="rail-beam"
                  aria-hidden
                  className="absolute top-1/2 -left-[7px] h-[18px] w-[3px] -translate-y-1/2 rounded-full bg-accent shadow-[0_0_8px_var(--accent)]"
                  transition={spring.silky}
                />
              </>
            )}
            <span className="lumi-nav-hover relative flex">
              <span ref={glyph} className="lumi-nav-glyph flex">
                <LumiIcon
                  name={icon}
                  active={active}
                  className={`size-[19px] ${active ? "lumi-rail-active lumi-icon-lit" : ""}`}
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
 * 2.0 浮动空间胶囊侧栏（w-[72px] 内居中悬浮 52px 光学舱）：
 * 顶部主导航舱 + 左侧 3×18px 主色微光灯条 + 按需运行态信标舱 + 底部「+ 新建实例」独立舱。
 */
export function Rail() {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const [creatingLoaded, setCreatingLoaded] = useState(false);
  const sessions = useGameStore((s) => s.sessions);
  const openLog = useGameStore((s) => s.openLog);
  const runningSession = Object.values(sessions).find((s) => isActive(s));

  return (
    <LayoutGroup>
      <nav className="flex w-[72px] shrink-0 flex-col items-center gap-3 pt-2 pb-4">
        <div className="flex w-[52px] flex-col items-center gap-1.5 rounded-[22px] border border-line-subtle bg-surface/92 py-1.5 shadow-raised">
          <NavIcon to="/" icon="home" label={t("nav.home")} shortcut="Ctrl 1" end />
          <NavIcon
            to="/instances"
            icon="library"
            label={t("nav.instances")}
            shortcut="Ctrl 2"
            preload={preloadInstances}
          />
          <NavIcon
            to="/discover"
            icon="discover"
            label={t("nav.discover")}
            shortcut="Ctrl 3"
            preload={preloadDiscover}
          />
        </div>

        {runningSession && (
          <Tooltip label={t("capsule.log")}>
            <button
              type="button"
              aria-label={t("capsule.log")}
              onClick={() => void openLog(runningSession.instanceId)}
              className="grid size-[44px] place-items-center rounded-full border border-line bg-surface shadow-raised transition-colors duration-(--motion-press) hover:bg-surface-hover"
            >
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
                <span className="relative inline-flex size-2.5 rounded-full bg-success" />
              </span>
            </button>
          </Tooltip>
        )}

        <div className="mt-auto">
          <div className="grid w-[52px] place-items-center rounded-[22px] border border-line-subtle bg-surface/92 py-1.5 shadow-raised">
            <Tooltip label={t("nav.newInstance")}>
              <button
                type="button"
                aria-label={t("nav.newInstance")}
                onClick={() => {
                  setCreatingLoaded(true);
                  setCreating(true);
                }}
                className={`grid size-10 place-items-center rounded-icon transition-[background-color,color,scale] duration-(--motion-press) active:scale-95 ${tone(false)}`}
              >
                <LumiIcon name="add" className="size-5" />
              </button>
            </Tooltip>
          </div>
        </div>
      </nav>
      {creatingLoaded && (
        <Suspense fallback={null}>
          <NewInstanceDialog open={creating} onClose={() => setCreating(false)} />
        </Suspense>
      )}
    </LayoutGroup>
  );
}
