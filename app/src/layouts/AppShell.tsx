import { getCurrentWindow } from "@tauri-apps/api/window";
import { AnimatePresence, LayoutGroup, motion, useReducedMotionConfig } from "motion/react";
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate, useOutlet } from "react-router";
import { LightField } from "@/components/art/LightField";
import { DropOverlay } from "@/components/DropOverlay";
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
import { useAccountStore } from "@/stores/accounts";
import { useAppStore } from "@/stores/app";
import { useClaimStore } from "@/stores/claims";
import { useDropStore } from "@/stores/drops";
import { useFolderStore } from "@/stores/folders";
import { useGameStore } from "@/stores/game";

// 设置弹窗、命令面板、拖文件进来的弹窗第一次打开时才加载，不占首屏的 JS
const CommandPalette = lazy(async () => ({
  default: (await import("@/components/CommandPalette")).CommandPalette,
}));
const SettingsDialog = lazy(async () => ({
  default: (await import("@/components/SettingsDialog")).SettingsDialog,
}));
const DropDialog = lazy(async () => ({
  default: (await import("@/components/DropDialog")).DropDialog,
}));
// 大世界要不要自动备份：第一次需要时才加载
const BackupAskDialog = lazy(async () => ({
  default: (await import("@/components/worlds/BackupAskDialog")).BackupAskDialog,
}));
// 「移到分组」：第一次需要时才加载
const GroupDialog = lazy(async () => ({
  default: (await import("@/components/GroupDialog")).GroupDialog,
}));
// 启动前内存不够的提示：第一次需要时才加载
const MemoryShortDialog = lazy(async () => ({
  default: (await import("@/components/MemoryShortDialog")).MemoryShortDialog,
}));
// 启动前极速预检提示：第一次命中问题时才加载
const PreflightDialog = lazy(async () => ({
  default: (await import("@/components/PreflightDialog")).PreflightDialog,
}));
// 别家启动器的文件夹：「添加 .minecraft 文件夹」「从别的启动器导入」：第一次需要时才加载
const FolderDialogs = lazy(async () => ({
  default: (await import("@/components/FolderDialogs")).FolderDialogs,
}));
// 首次运行引导：只有全新安装用得到，按需加载
const Onboarding = lazy(async () => ({
  default: (await import("@/components/onboarding/Onboarding")).Onboarding,
}));
// Microsoft 登录和皮肤预览：第一次需要时才加载
const AccountDialogs = lazy(async () => ({
  default: (await import("@/components/account/AccountDialogs")).AccountDialogs,
}));
// 下载历史：第一次点「查看下载历史」时才加载
const DownloadHistory = lazy(async () => ({
  default: (await import("@/components/downloads/DownloadHistory")).DownloadHistory,
}));

// 只有打开补件或实时日志时才取面板，之后保持挂载以保留退场动画。
const ClaimDialog = lazy(async () => ({
  default: (await import("@/components/ClaimDialog")).ClaimDialog,
}));
const CrashRollbackDialog = lazy(async () => ({
  default: (await import("@/components/CrashRollbackDialog")).CrashRollbackDialog,
}));
const LogDrawer = lazy(async () => ({
  default: (await import("@/components/LogDrawer")).LogDrawer,
}));
const NewInstanceDialog = lazy(async () => ({
  default: (await import("@/components/NewInstanceDialog")).NewInstanceDialog,
}));
const StopGameDialog = lazy(async () => ({
  default: (await import("@/components/StopGameDialog")).StopGameDialog,
}));
const DeepLinkDialog = lazy(async () => ({
  default: (await import("@/components/DeepLinkDialog")).DeepLinkDialog,
}));
const WeeklyReportDialog = lazy(async () => ({
  default: (await import("@/components/worlds/WeeklyReportDialog")).WeeklyReportDialog,
}));

/**
 * 整体布局：标题栏 + 窄图标栏 + 内容区（页面切换带过渡）。
 * 骨架「首页沉浸」：首页将世界封面或默认插画铺满窗口，在标题栏和侧栏后面。
 * 离开首页恢复普通的实底布局（docs/DESIGN.md）。
 *
 * 层次从下到上：窗口底色 → 首页截图（只在首页）→ 内容面板 → 卡片和控件。
 * 截图边上的渐变就是窗口底色，标题栏、侧栏在哪一页都是同一套颜色；
 * 离开首页时截图淡掉、内容面板同时浮上来，回到首页反过来，两边都用页面档的时长，看起来是一个动作。
 */
export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const outlet = useOutlet();
  const openSettings = useAppStore((s) => s.openSettings);
  const settingsOpen = useAppStore((s) => s.settingsSection !== null);
  const paletteOpen = useAppStore((s) => s.paletteOpen);
  const setPaletteOpen = useAppStore((s) => s.setPaletteOpen);
  const backdrop = useAppStore((s) => s.backdrop);
  const reduceMotion = useReducedMotionConfig();
  const homeReady = useGameStore(
    (s) =>
      s.instancesLoaded &&
      (s.instances.length === 0 || (s.recentWorlds !== null && s.recentServers !== null)),
  );
  // 打开过一次就一直挂着，关闭时才有退场动画
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  useEffect(() => {
    if (settingsOpen) setSettingsLoaded(true);
  }, [settingsOpen]);
  const [paletteLoaded, setPaletteLoaded] = useState(false);
  useEffect(() => {
    if (paletteOpen) setPaletteLoaded(true);
  }, [paletteOpen]);
  const claimsOpen = useClaimStore((s) => s.shown !== null);
  const [claimsLoaded, setClaimsLoaded] = useState(false);
  useEffect(() => {
    if (claimsOpen) setClaimsLoaded(true);
  }, [claimsOpen]);
  const crashed = useGameStore((s) =>
    Object.values(s.sessions).some((session) => session.state.kind === "crashed"),
  );
  const [rollbackLoaded, setRollbackLoaded] = useState(false);
  useEffect(() => {
    if (crashed) setRollbackLoaded(true);
  }, [crashed]);
  const logOpen = useGameStore((s) => s.logInstance !== null);
  const [logLoaded, setLogLoaded] = useState(false);
  useEffect(() => {
    if (logOpen) setLogLoaded(true);
  }, [logOpen]);
  const dropOpen = useDropStore((s) => s.items !== null || s.pack !== null);
  const [dropLoaded, setDropLoaded] = useState(false);
  useEffect(() => {
    if (dropOpen) setDropLoaded(true);
  }, [dropOpen]);
  const memoryShort = useGameStore((s) => s.memoryShort !== null);
  const [memoryLoaded, setMemoryLoaded] = useState(false);
  useEffect(() => {
    if (memoryShort) setMemoryLoaded(true);
  }, [memoryShort]);
  const preflightAsk = useGameStore((s) => s.preflightAsk !== null);
  const [preflightLoaded, setPreflightLoaded] = useState(false);
  useEffect(() => {
    if (preflightAsk) setPreflightLoaded(true);
  }, [preflightAsk]);
  const groupAsk = useGameStore((s) => s.groupAsk !== null);
  const [groupLoaded, setGroupLoaded] = useState(false);
  useEffect(() => {
    if (groupAsk) setGroupLoaded(true);
  }, [groupAsk]);
  const historyOpen = useGameStore((s) => s.historyOpen);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  useEffect(() => {
    if (historyOpen) setHistoryLoaded(true);
  }, [historyOpen]);
  const folderOpen = useFolderStore(
    (s) => s.gameRoot !== null || s.foreign !== null || s.looseFolder !== null,
  );
  const [folderLoaded, setFolderLoaded] = useState(false);
  useEffect(() => {
    if (folderOpen) setFolderLoaded(true);
  }, [folderOpen]);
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
  const startNew = useAccountStore((s) => s.startNew);
  const setStartNew = useAccountStore((s) => s.setStartNew);
  const [startNewLoaded, setStartNewLoaded] = useState(false);
  useEffect(() => {
    if (startNew) setStartNewLoaded(true);
  }, [startNew]);
  const stopAsk = useGameStore((s) => s.stopAsk !== null);
  const [stopAskLoaded, setStopAskLoaded] = useState(false);
  useEffect(() => {
    if (stopAsk) setStopAskLoaded(true);
  }, [stopAsk]);
  const accountOpen = useAccountStore((s) => s.addOpen || s.skinFor !== null || s.securityOpen);
  const [accountLoaded, setAccountLoaded] = useState(false);
  useEffect(() => {
    if (accountOpen) setAccountLoaded(true);
  }, [accountOpen]);
  const backupAsk = useGameStore((s) => s.backupAsk !== null);
  const [backupAskLoaded, setBackupAskLoaded] = useState(false);
  useEffect(() => {
    if (backupAsk) setBackupAskLoaded(true);
  }, [backupAsk]);
  const deepLinkOpen = useAppStore((s) => s.deepLink !== null);
  const [deepLinkLoaded, setDeepLinkLoaded] = useState(false);
  useEffect(() => {
    if (deepLinkOpen) setDeepLinkLoaded(true);
  }, [deepLinkOpen]);
  const weeklyReportOpen = useAppStore((s) => s.weeklyReportOpen);
  const [weeklyReportLoaded, setWeeklyReportLoaded] = useState(false);
  useEffect(() => {
    if (weeklyReportOpen) setWeeklyReportLoaded(true);
  }, [weeklyReportOpen]);

  // Ctrl + , 打开设置；Ctrl + K 命令面板；Ctrl + 1/2/3 侧栏快速切换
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

  const appWindow = getCurrentWindow();
  const [maximized, setMaximized] = useState(false);
  const windowMotion = useSyncExternalStore(subscribeWindowMotion, getWindowMotion);

  useEffect(() => {
    const root = document.documentElement.dataset;
    if (maximized) root.maximized = "true";
    else delete root.maximized;
    return () => {
      delete root.maximized;
    };
  }, [maximized]);

  useEffect(() => {
    let active = true;
    const sync = () => {
      appWindow
        .isMaximized()
        .then((val) => {
          if (active) setMaximized(val);
        })
        .catch(() => undefined);
      if (getWindowMotion() === "minimized") {
        appWindow
          .isMinimized()
          .then((minimized) => {
            if (active && !minimized) triggerWindowRestore(true);
          })
          .catch(() => undefined);
      }
    };
    sync();
    const unlistenResize = appWindow.onResized(sync).catch(() => undefined);
    const unlistenFocus = appWindow
      .onFocusChanged(({ payload: focused }) => {
        if (focused) triggerWindowRestore(false);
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
      void unlistenResize.then((unlisten) => unlisten?.());
      void unlistenFocus.then((unlisten) => unlisten?.());
      void unlistenMinimize.then((unlisten) => unlisten?.());
      void unlistenRestore.then((unlisten) => unlisten?.());
    };
  }, [appWindow]);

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
            {/*
              首页舞台始终铺满整窗（inset-0）：离开首页时就地淡出，不再因为切内边距把退场中的首页
              猛推向右下角而造成左上角闪烁。
            */}
            <AnimatePresence initial={false}>
              {immersive && (
                <motion.div
                  key="home-stage"
                  className="absolute inset-0 overflow-hidden"
                  initial={{ opacity: 0 }}
                  animate={{
                    opacity: 1,
                    transition: { duration: duration.page, ease: ease.out },
                  }}
                  exit={{
                    opacity: 0,
                    pointerEvents: "none",
                    transition: { duration: duration.toggle, ease: ease.in },
                  }}
                >
                  {outlet}
                </motion.div>
              )}
            </AnimatePresence>

            {/*
              非首页内容板：从左上角（标题栏与侧栏交汇点）向右下角自然展开，纯 GPU 合成器变换零重排；
              在实例库 / 发现 / 实验室之间平级切换时面板保持稳定不闪烁。
            */}
            <AnimatePresence initial={false}>
              {!immersive && (
                <motion.div
                  key="content-stage"
                  className="absolute inset-[56px_20px_20px_68px] origin-top-left will-change-transform"
                  initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.93 }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                    transition: { duration: duration.page, ease: ease.out },
                  }}
                  exit={{
                    opacity: 0,
                    scale: reduceMotion ? 1 : 0.95,
                    pointerEvents: "none",
                    transition: { duration: duration.toggle, ease: ease.in },
                  }}
                >
                  <div
                    data-board
                    aria-hidden
                    className="lumi-mat-panel pointer-events-none absolute inset-0 rounded-dialog"
                  />
                  <div className="relative size-full overflow-hidden rounded-dialog border border-transparent">
                    {/*
                      使用 LayoutGroup + 无阻断 AnimatePresence：
                      新旧页面在同一帧并存（绝对定位叠放），使实例卡片 → 实例详情的 layoutId 共享封面变形真正衔接，
                      且平级切页 / 下钻 / 返回各自具备空间方向反馈。
                    */}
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
      {/* 引导最后点了「新建实例」：常驻在这里，弹窗里接着打开的导入、新建窗口不会跟着引导一起消失 */}
      {startNewLoaded && (
        <Suspense fallback={null}>
          <NewInstanceDialog open={startNew} onClose={() => setStartNew(false)} />
        </Suspense>
      )}
      <LaunchCapsule />
      <Suspense fallback={null}>
        {logLoaded && <LogDrawer />}
        {claimsLoaded && <ClaimDialog />}
        {rollbackLoaded && <CrashRollbackDialog />}
      </Suspense>
      {dropLoaded && (
        <Suspense fallback={null}>
          <DropDialog />
        </Suspense>
      )}
      <DropOverlay />
      {stopAskLoaded && (
        <Suspense fallback={null}>
          <StopGameDialog />
        </Suspense>
      )}
      {memoryLoaded && (
        <Suspense fallback={null}>
          <MemoryShortDialog />
        </Suspense>
      )}
      {preflightLoaded && (
        <Suspense fallback={null}>
          <PreflightDialog />
        </Suspense>
      )}
      {groupLoaded && (
        <Suspense fallback={null}>
          <GroupDialog />
        </Suspense>
      )}
      {backupAskLoaded && (
        <Suspense fallback={null}>
          <BackupAskDialog />
        </Suspense>
      )}
      {settingsLoaded && (
        <Suspense fallback={null}>
          <SettingsDialog />
        </Suspense>
      )}
      {folderLoaded && (
        <Suspense fallback={null}>
          <FolderDialogs />
        </Suspense>
      )}
      {accountLoaded && (
        <Suspense fallback={null}>
          <AccountDialogs />
        </Suspense>
      )}
      {historyLoaded && (
        <Suspense fallback={null}>
          <DownloadHistory />
        </Suspense>
      )}
      {paletteLoaded && (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      )}
      {deepLinkLoaded && (
        <Suspense fallback={null}>
          <DeepLinkDialog />
        </Suspense>
      )}
      {weeklyReportLoaded && (
        <Suspense fallback={null}>
          <WeeklyReportDialog />
        </Suspense>
      )}
    </div>
  );
}
