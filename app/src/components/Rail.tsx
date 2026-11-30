import {
  animate,
  motion,
  useMotionValue,
  useReducedMotionConfig,
  useTransform,
} from "motion/react";
import {
  lazy,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { NavLink, useLocation } from "react-router";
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
  onPress,
}: {
  to: string;
  icon: keyof typeof iconMovement;
  label: string;
  shortcut: string;
  end?: boolean;
  immersive?: boolean;
  preload?: () => void;
  /** 鼠标一按下就告诉侧栏：光柱先动起来，不等页面切完 */
  onPress?: (to: string) => void;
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
        data-rail-to={to}
        onPointerDown={(event: PointerEvent<HTMLAnchorElement>) => {
          if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            onPress?.(to);
          }
        }}
        onPointerEnter={preload}
        onFocus={preload}
        onClick={respondToClick}
        className={({ isActive: active, isPending }) =>
          `lumi-nav-link lumi-melted-icon relative grid size-10 shrink-0 place-items-center rounded-icon active:scale-95 ${
            active
              ? "is-active text-accent-text"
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
            <span className="lumi-nav-hover relative flex items-center justify-center">
              <span ref={glyph} className="lumi-nav-glyph flex">
                {/* 40px 按钮里放 20 网格图标：上下左右各留整 10px，线条落在整像素上 */}
                <LumiIcon name={icon} active={active} size={20} />
              </span>
            </span>
          </>
        )}
      </NavLink>
    </Tooltip>
  );
}

/** 光柱的高度（像素） */
const BEAM = 16;
/** 后面那条边晚出发多久（秒）：先拉长再收拢，像毛毛虫一样爬过去 */
const TRAIL_DELAY = 0.12;

/** 现在在哪一项（侧栏三项之一；实例详情、项目详情也算在对应那一项下面） */
function railTargetOf(pathname: string): string | null {
  if (pathname === "/") return "/";
  if (pathname.startsWith("/instances")) return "/instances";
  if (pathname.startsWith("/discover")) return "/discover";
  return null;
}

/**
 * 整条侧栏共用的一根选中光柱：用上下两条边定位（只动位移和缩放），
 * 往下走时下边先走、上边晚 120 毫秒；往上走反过来。减少动效、流畅模式下直接跳过去。
 */
function RailBeam({
  navRef,
  target,
}: {
  navRef: RefObject<HTMLElement | null>;
  target: string | null;
}) {
  const top = useMotionValue(0);
  const bottom = useMotionValue(BEAM);
  const scaleY = useTransform([top, bottom], ([t, b]) =>
    Math.max(0.25, ((b as number) - (t as number)) / BEAM),
  );
  const placed = useRef(false);
  const reduced = useReducedMotionConfig();
  const [visible, setVisible] = useState(false);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const tab = target ? nav?.querySelector<HTMLElement>(`[data-rail-to="${target}"]`) : null;
    if (!nav || !tab) {
      setVisible(false);
      return;
    }
    setVisible(true);
    // 每一项外面包着提示框的定位层，offsetTop 量不准：直接按相对整条侧栏的位置算
    const tabRect = tab.getBoundingClientRect();
    const navTop = nav.getBoundingClientRect().top;
    const nextTop = tabRect.top - navTop + (tabRect.height - BEAM) / 2;
    const nextBottom = nextTop + BEAM;
    if (!placed.current || reduced) {
      top.set(nextTop);
      bottom.set(nextBottom);
      placed.current = true;
      return;
    }
    const down = nextTop > top.get();
    const lead = { ...spring.silky };
    const trail = { ...spring.silky, delay: TRAIL_DELAY };
    const moveBottom = animate(bottom, nextBottom, down ? lead : trail);
    const moveTop = animate(top, nextTop, down ? trail : lead);
    return () => {
      moveBottom.stop();
      moveTop.stop();
    };
  }, [target, navRef, reduced, top, bottom]);

  return (
    <motion.span
      aria-hidden
      className={`pointer-events-none absolute top-0 -left-2.5 h-4 w-[3px] origin-top rounded-control bg-accent-text shadow-[0_0_10px_var(--accent)] transition-opacity duration-(--motion-toggle) ${
        visible ? "opacity-100" : "opacity-0"
      }`}
      style={{ y: top, scaleY }}
    />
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
  const location = useLocation();
  const navRef = useRef<HTMLElement>(null);
  // 按下就先动：按住的那一项先当成「选中」，页面切完（地址变了）或 700 毫秒没切成就回到真实位置
  const [pressed, setPressed] = useState<string | null>(null);
  // 地址一变就作废「按下」
  useEffect(() => {
    setPressed(null);
  }, [location.pathname]);
  useEffect(() => {
    if (!pressed) return;
    const timer = window.setTimeout(() => setPressed(null), 700);
    return () => window.clearTimeout(timer);
  }, [pressed]);
  const beamTarget = pressed ?? railTargetOf(location.pathname);

  // 垂直居中自己算、取整：用 top-1/2 加 -translate-y-1/2 时，侧栏高度是奇数就会整列落在半像素上，图标发虚
  const asideRef = useRef<HTMLElement>(null);
  const [top, setTop] = useState<number | null>(null);
  useLayoutEffect(() => {
    const aside = asideRef.current;
    const parent = aside?.offsetParent;
    if (!aside || !(parent instanceof HTMLElement)) return;
    const place = () => setTop(Math.round((parent.clientHeight - aside.offsetHeight) / 2));
    place();
    const observer = new ResizeObserver(place);
    observer.observe(parent);
    observer.observe(aside);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <aside
        ref={asideRef}
        style={top === null ? undefined : { top }}
        aria-label={t("nav.home")}
        data-mat={immersive ? "obsidian" : undefined}
        className={`pointer-events-none absolute left-3.5 z-(--z-chrome) flex flex-col items-center gap-3.5 transition-opacity duration-(--motion-enter) ${
          top === null ? "top-1/2 -translate-y-1/2" : ""
        } ${immersive && launching ? "opacity-0" : "opacity-100"}`}
      >
        <nav
          ref={navRef}
          className="pointer-events-auto relative flex flex-col items-center gap-3.5"
          onPointerCancel={() => setPressed(null)}
        >
          <RailBeam navRef={navRef} target={beamTarget} />
          <RailTab
            to="/"
            icon="home"
            label={t("nav.home")}
            shortcut="Ctrl 1"
            end
            immersive={immersive}
            onPress={setPressed}
          />
          <RailTab
            to="/instances"
            icon="library"
            label={t("nav.instances")}
            shortcut="Ctrl 2"
            immersive={immersive}
            preload={preloadInstances}
            onPress={setPressed}
          />
          <RailTab
            to="/discover"
            icon="discover"
            label={t("nav.discover")}
            shortcut="Ctrl 3"
            immersive={immersive}
            preload={preloadDiscover}
            onPress={setPressed}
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
              <LumiIcon name="add" size={20} />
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
