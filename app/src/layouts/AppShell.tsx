import { AnimatePresence, LayoutGroup, motion, useReducedMotionConfig } from "motion/react";
import { lazy, Suspense, useEffect, useRef, useSyncExternalStore } from "react";
import { useLocation, useNavigate, useOutlet } from "react-router";
import { LightField } from "@/components/art/LightField";
import { GlobalModalHost } from "@/components/GlobalModalHost";
import { HomeBackdrop } from "@/components/HomeBackdrop";
import { LaunchCapsule } from "@/components/LaunchCapsule";
import { SideRail } from "@/components/Rail";
import { TitleBar } from "@/components/TitleBar";
import { events } from "@/lib/bindings";
import { useHeroChrome, useHeroTone } from "@/lib/cover";
import { duration, ease, pageVariants, routeDirection } from "@/lib/motion";
import {
  attachWindowShell,
  getWindowMotion,
  minimizeWindowWithMotion,
  subscribeWindowMotion,
  triggerWindowRestore,
} from "@/lib/windowMotion";
import { appWindowSingleton, useWindowMaximized } from "@/lib/windowSingleton";
import { useAccountStore } from "@/stores/accounts";
import { useAppStore } from "@/stores/app";
import { useGameStore } from "@/stores/game";

// 首次运行引导：只有全新安装用得到，按需加载
const Onboarding = lazy(async () => ({
  default: (await import("@/components/onboarding/Onboarding")).Onboarding,
}));

/**
 * 整体布局：标题栏 + 窄图标栏 + 内容区（页面切换带过渡）。
 * 骨架「首页沉浸」：首页将世界封面或默认插画铺满窗口，在标题栏和侧栏后面。
 * 离开首页恢复普通的实底布局（docs/DESIGN.md）。
 */
export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const outlet = useOutlet();
  const openSettings = useAppStore((s) => s.openSettings);
  const setPaletteOpen = useAppStore((s) => s.setPaletteOpen);
  const backdrop = useAppStore((s) => s.backdrop);
  const reduceMotion = useReducedMotionConfig();
  const homeReady = useGameStore(
    (s) =>
      s.instancesLoaded &&
      (s.instances.length === 0 || (s.recentWorlds !== null && s.recentServers !== null)),
  );
  const onboarding = useAccountStore((s) => s.onboarding);
  const immersive = location.pathname === "/" && !onboarding;
  const launching = useGameStore(
    (s) =>
      Object.keys(s.pendingLaunches).length > 0 ||
      Object.values(s.sessions).some(
        (session) => session.state.kind === "starting" || session.state.kind === "loading",
      ),
  );
  // 明暗跟着首页那张图算；只在首页舞台（immersive）挂到外壳上，离开首页不再给模糊背景压暗调
  const heroUrl = backdrop && backdrop.kind !== "icon" ? backdrop.url : null;
  const heroTone = useHeroTone(heroUrl);
  // 封面在侧栏或标题栏右上角区域过亮时适当加深局部暗角以保证图标可读性
  const heroChrome = useHeroChrome(heroUrl);
  const previousPath = useRef(location.pathname);
  const direction = routeDirection(previousPath.current, location.pathname);
  useEffect(() => {
    previousPath.current = location.pathname;
  }, [location.pathname]);
  const variants = pageVariants(reduceMotion);

  // Ctrl + , 打开设置；Ctrl + K 命令面板；Ctrl + 1/2/3/4 侧栏快速切换
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key === ",") {
        event.preventDefault();
        openSettings();
      }
      if (event.ctrlKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen(!useAppStore.getState().paletteOpen);
      }
      if (event.ctrlKey && !event.altKey && !event.shiftKey && !onboarding) {
        if (event.key === "1") {
          event.preventDefault();
          navigate("/");
        } else if (event.key === "2") {
          event.preventDefault();
          navigate("/instances");
        } else if (event.key === "3") {
          event.preventDefault();
          navigate("/discover");
        } else if (event.key === "4") {
          event.preventDefault();
          navigate("/lab");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, onboarding, openSettings, setPaletteOpen]);

  const maximized = useWindowMaximized();
  const windowMotion = useSyncExternalStore(subscribeWindowMotion, getWindowMotion);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement.dataset;
    if (maximized) root.maximized = "true";
    else delete root.maximized;
    return () => {
      delete root.maximized;
    };
  }, [maximized]);

  // 最小化/还原后端通知与聚焦兜底只在 AppShell 挂载期间登记一次，避免重渲染反复拆建 IPC 监听
  useEffect(() => {
    let active = true;
    const appWindow = appWindowSingleton();
    const unlistenFocus = appWindow
      .onFocusChanged(({ payload: focused }) => {
        if (active && focused) triggerWindowRestore(false);
      })
      .catch(() => undefined);
    const unlistenMinimize = events.windowMinimizeRequested
      .listen(() => void minimizeWindowWithMotion(true))
      .catch(() => undefined);
    const unlistenRestore = events.windowRestored
      .listen(() => triggerWindowRestore(true))
      .catch(() => undefined);
    return () => {
      active = false;
      void unlistenFocus.then((unlisten) => unlisten?.());
      void unlistenMinimize.then((unlisten) => unlisten?.());
      void unlistenRestore.then((unlisten) => unlisten?.());
    };
  }, []);

  const windowShellClass = maximized
    ? "rounded-none border-0"
    : "rounded-dialog border border-line-strong/75 shadow-[inset_0_1px_0_var(--specular-top)]";
  // 淡出、透明、关闭时不接鼠标；动画本身由 lib/windowMotion 从当前样子接着播（不跳帧）
  const windowMotionClass =
    windowMotion === "minimizing" || windowMotion === "minimized" || windowMotion === "closing"
      ? "pointer-events-none"
      : "";

  return (
    <div
      ref={attachWindowShell}
      className={`relative flex size-full flex-col overflow-hidden bg-bg ${windowShellClass} ${windowMotionClass}`}
      data-hero-tone={immersive && heroTone ? heroTone : undefined}
      data-hero-rail={immersive && heroTone && heroChrome.rail === "bright" ? "bright" : undefined}
      data-hero-bar={immersive && heroTone && heroChrome.bar === "bright" ? "bright" : undefined}
    >
      <AnimatePresence>
        {!onboarding && (
          <HomeBackdrop
            backdrop={backdrop}
            ready={homeReady}
            heroTone={heroTone}
            launching={launching}
            receded={!immersive}
          />
        )}
        {onboarding && (
          <motion.div
            key="onboarding-sky"
            aria-hidden
            className="absolute inset-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: duration.page, ease: ease.out } }}
            exit={{ opacity: 0, transition: { duration: duration.page, ease: ease.in } }}
          >
            <div className="absolute inset-0 bg-linear-to-b from-sky-top to-sky-bottom" />
            <LightField count={10} seed={11} className="absolute inset-0" />
          </motion.div>
        )}
      </AnimatePresence>
      {onboarding ? (
        <>
          <TitleBar launching={launching} />
          <div className="relative flex min-h-0 flex-1">
            <Suspense fallback={null}>
              <Onboarding />
            </Suspense>
          </div>
        </>
      ) : (
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <TitleBar launching={launching} />
          <SideRail immersive={immersive} launching={launching} />
          <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
            <AnimatePresence initial={false}>
              {immersive && (
                <motion.div
                  key="home-stage"
                  className="absolute inset-0 origin-center overflow-hidden"
                  initial={{ opacity: 0, scale: reduceMotion ? 1 : 1.03 }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                    transition: reduceMotion
                      ? { duration: 0 }
                      : { duration: 0.4, ease: ease.smooth },
                  }}
                  exit={{
                    opacity: 0,
                    scale: reduceMotion ? 1 : 1.04,
                    pointerEvents: "none",
                    transition: reduceMotion ? { duration: 0 } : { duration: 0.28, ease: ease.in },
                  }}
                >
                  {outlet}
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence initial={false}>
              {!immersive && (
                <motion.div
                  ref={stageRef}
                  key="content-stage"
                  className="absolute inset-[56px_20px_20px_68px] origin-center"
                  initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.88 }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                    transition: reduceMotion
                      ? { duration: 0 }
                      : {
                          opacity: { duration: 0.32, ease: ease.smooth },
                          scale: { duration: 0.42, ease: ease.smooth },
                        },
                  }}
                  exit={{
                    opacity: 0,
                    scale: reduceMotion ? 1 : 0.9,
                    pointerEvents: "none",
                    transition: reduceMotion ? { duration: 0 } : { duration: 0.28, ease: ease.in },
                  }}
                  onAnimationStart={() => {
                    if (stageRef.current) stageRef.current.dataset.stageAnimating = "true";
                  }}
                  onAnimationComplete={() => {
                    if (stageRef.current) delete stageRef.current.dataset.stageAnimating;
                  }}
                >
                  <div
                    data-board
                    aria-hidden
                    className="lumi-mat-panel pointer-events-none absolute inset-0 rounded-dialog"
                  />
                  <div className="relative size-full overflow-hidden rounded-dialog border border-transparent">
                    <LayoutGroup id="app-pages">
                      <AnimatePresence initial={false} custom={direction}>
                        <motion.div
                          key={location.pathname}
                          custom={direction}
                          variants={variants}
                          initial="initial"
                          animate="animate"
                          exit="exit"
                          className="absolute inset-0 overflow-y-auto"
                        >
                          {outlet}
                        </motion.div>
                      </AnimatePresence>
                    </LayoutGroup>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </main>
        </div>
      )}
      <LaunchCapsule />
      <GlobalModalHost />
    </div>
  );
}
