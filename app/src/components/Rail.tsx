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

const tone = (active: boolean, immersive: boolean) => {
  if (immersive) {
    return active
      ? "text-on-hero"
      : "text-on-hero-muted/80 hover:bg-hero-chip/70 hover:text-on-hero";
  }
  return active ? "text-accent-text" : "text-fg-muted hover:bg-surface-hover hover:text-fg";
};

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
    <Tooltip label={`${label} (${shortcut})`}>
      <NavLink
        to={to}
        end={end}
        aria-label={label}
        onPointerEnter={preload}
        onFocus={preload}
        onClick={respondToClick}
        className={({ isActive: active, isPending }) =>
          `lumi-nav-link relative grid place-items-center rounded-row transition-[background-color,color,scale] duration-(--motion-press) active:scale-95 ${
            immersive ? "size-9" : "size-10"
          } ${
            isPending && !active
              ? immersive
                ? "bg-hero-chip/70 text-on-hero"
                : "bg-surface-hover text-fg"
              : tone(active, immersive)
          }`
        }
      >
        {({ isActive: active }) => (
          <>
            {active && (
              <>
                <motion.span
                  layoutId="rail-active"
                  className={`absolute inset-0 rounded-row ${
                    immersive
                      ? "bg-hero-chip/80 ring-1 ring-hero-chip-line/75 ring-inset"
                      : "bg-accent-soft"
                  }`}
                  transition={spring.silky}
                />
                <motion.span
                  layoutId="rail-beam"
                  aria-hidden
                  className={`absolute top-1/2 h-3.5 w-[2.5px] -translate-y-1/2 rounded-full bg-accent shadow-[0_0_8px_var(--accent)] ${
                    immersive ? "-left-[4.5px]" : "-left-[5.5px]"
                  }`}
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
 * 3.0 终末地秩序 × 液态光学脊柱：
 * - 首页沉浸态：脱离 72px 死占位，悬浮于左侧垂直居中位（left-3 / w-12，轴心精确对齐顶栏 x=36px），
 *   采用液态光学玻璃 4 槽紧凑结构（首页/实例/发现 | +），槽位使用 rounded-row（36px）与左缘 2.5×14px 激活光条间隔 2px，零圆弧裁切与碰撞；
 * - 工作台页面：自然回归 72px 清爽秩序导轨。
 */
export function Rail({
  immersive = false,
  launching = false,
  idle = false,
}: {
  immersive?: boolean;
  launching?: boolean;
  idle?: boolean;
}) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const [creatingLoaded, setCreatingLoaded] = useState(false);
  const runningInstanceId = useGameStore(
    (s) => Object.values(s.sessions).find((session) => isActive(session))?.instanceId ?? null,
  );
  const openLog = useGameStore((s) => s.openLog);

  const navItems = (
    <>
      <NavIcon
        to="/"
        icon="home"
        label={t("nav.home")}
        shortcut="Ctrl 1"
        end
        immersive={immersive}
      />
      <NavIcon
        to="/instances"
        icon="library"
        label={t("nav.instances")}
        shortcut="Ctrl 2"
        immersive={immersive}
        preload={preloadInstances}
      />
      <NavIcon
        to="/discover"
        icon="discover"
        label={t("nav.discover")}
        shortcut="Ctrl 3"
        immersive={immersive}
        preload={preloadDiscover}
      />
    </>
  );

  const addButton = (
    <Tooltip label={t("nav.newInstance")}>
      <button
        type="button"
        aria-label={t("nav.newInstance")}
        onClick={() => {
          setCreatingLoaded(true);
          setCreating(true);
        }}
        className={`grid place-items-center rounded-row transition-[background-color,color,scale] duration-(--motion-press) active:scale-95 ${
          immersive ? "size-9" : "size-10"
        } ${tone(false, immersive)}`}
      >
        <LumiIcon name="add" className="size-5" />
      </button>
    </Tooltip>
  );

  return (
    <LayoutGroup>
      {immersive ? (
        <nav
          aria-label={t("nav.home")}
          className={`lumi-glass-hud fixed top-1/2 left-3 z-(--z-hud) flex w-12 -translate-y-1/2 flex-col items-center gap-1.5 rounded-dialog border border-hero-chip-line/65 py-2 transition-opacity duration-(--motion-enter) ${
            launching
              ? "pointer-events-none opacity-20"
              : idle
                ? "opacity-40 hover:opacity-100 focus-within:opacity-100"
                : "opacity-92 hover:opacity-100"
          }`}
        >
          {navItems}
          {runningInstanceId && (
            <Tooltip label={t("capsule.log")}>
              <button
                type="button"
                aria-label={t("capsule.log")}
                onClick={() => void openLog(runningInstanceId)}
                className="grid size-9 place-items-center rounded-row transition-colors duration-(--motion-press) hover:bg-hero-chip/70"
              >
                <span className="relative flex size-2.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
                  <span className="relative inline-flex size-2.5 rounded-full bg-success" />
                </span>
              </button>
            </Tooltip>
          )}
          <span aria-hidden className="my-0.5 h-px w-5 bg-hero-chip-line/60" />
          {addButton}
        </nav>
      ) : (
        <nav className="flex w-[72px] shrink-0 flex-col items-center pt-3 pb-5">
          <div className="flex flex-col items-center gap-2">{navItems}</div>
          {runningInstanceId && (
            <div className="mt-4">
              <Tooltip label={t("capsule.log")}>
                <button
                  type="button"
                  aria-label={t("capsule.log")}
                  onClick={() => void openLog(runningInstanceId)}
                  className="grid size-10 place-items-center rounded-icon border border-line bg-surface shadow-raised transition-colors duration-(--motion-press) hover:bg-surface-hover"
                >
                  <span className="relative flex size-2.5">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
                    <span className="relative inline-flex size-2.5 rounded-full bg-success" />
                  </span>
                </button>
              </Tooltip>
            </div>
          )}
          <div className="mt-auto flex flex-col items-center">{addButton}</div>
        </nav>
      )}
      {creatingLoaded && (
        <Suspense fallback={null}>
          <NewInstanceDialog open={creating} onClose={() => setCreating(false)} />
        </Suspense>
      )}
    </LayoutGroup>
  );
}
