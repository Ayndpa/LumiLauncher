import { getCurrentWindow } from "@tauri-apps/api/window";
import { MotionConfig } from "motion/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { RouterProvider } from "react-router/dom";
import { Toaster, toast } from "sonner";
import { TooltipLayer } from "./components/ui/Tooltip";
import { unwrap } from "./lib/api";
import { commands } from "./lib/bindings";
import {
  applyEffects,
  isLowEnd,
  probeRenderer,
  rememberLowEnd,
  resolveGpuTier,
} from "./lib/effects";
import { installIconMotion } from "./lib/iconMotion/director";
import { installIconStroke } from "./lib/iconStroke";
import { logError, reportError } from "./lib/report";
import {
  applyBackdrop,
  applyReduceMotion,
  applyTheme,
  cachedThemeMode,
  type ResolvedTheme,
  rememberThemeMode,
  resolveTheme,
  systemPrefersDark,
  watchSystemTheme,
} from "./lib/theme";
import { applyAccent } from "./lib/themeEngine";
import { router } from "./router";
import { useAccountStore } from "./stores/accounts";
import { useAppStore, useEffectsLevel } from "./stores/app";
import { initDownloadMetricsEvents } from "./stores/downloadMetrics";
import { initGameEvents, useGameStore } from "./stores/game";
import { useUpdateStore } from "./stores/updates";

let windowThemeQueue: Promise<void> = Promise.resolve();

function syncNativeWindowTheme(resolved: ResolvedTheme): void {
  windowThemeQueue = windowThemeQueue.then(() =>
    getCurrentWindow()
      .setTheme(resolved)
      .catch((error: unknown) => logError(error, "设置窗口深浅色")),
  );
}

export function App() {
  const { t, i18n } = useTranslation();
  const boot = useAppStore((s) => s.boot);
  const loadAppDetails = useAppStore((s) => s.loadAppDetails);
  const effectsMode = useAppStore((s) => s.settings?.appearance.effects ?? "auto");
  const info = useAppStore((s) => s.info);
  const settingsLoaded = useAppStore((s) => s.settings !== null);
  const savedThemeMode = useAppStore((s) => s.settings?.appearance.theme ?? null);
  const themeMode = savedThemeMode ?? cachedThemeMode() ?? "system";
  const reduceMotion = useAppStore((s) => s.settings?.appearance.reduceMotion ?? false);
  const uiScalePercent = useAppStore((s) => s.settings?.appearance.uiScalePercent ?? 100);
  const setLowEnd = useAppStore((s) => s.setLowEnd);
  const lowEnd = useAppStore((s) => s.lowEnd);
  const effects = useEffectsLevel();
  const hasRunningJob = useGameStore((s) =>
    Object.values(s.jobs).some((job) => job.state === "running"),
  );
  const sessionUiState = useGameStore((s) => {
    const activeSessions = Object.values(s.sessions);
    if (
      activeSessions.some(
        (item) =>
          item.state.kind === "loading" ||
          item.state.kind === "mainMenu" ||
          item.state.kind === "connecting" ||
          item.state.kind === "inWorld",
      )
    ) {
      return "playing" as const;
    }
    if (activeSessions.some((item) => item.state.kind === "starting")) return "launching" as const;
    if (activeSessions.some((item) => Boolean(item.error))) return "error" as const;
    return "idle" as const;
  });
  const [booted, setBooted] = useState(false);
  const [windowActive, setWindowActive] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState === "visible",
  );
  const [theme, setTheme] = useState<ResolvedTheme>(() => {
    const initial = resolveTheme(themeMode, systemPrefersDark());
    applyTheme(initial);
    return initial;
  });

  // 读取版本信息和设置；失败也要继续显示界面（用默认值），并报告错误
  useEffect(() => {
    boot()
      .catch((error: unknown) => reportError(error, "启动器初始化"))
      .finally(() => setBooted(true));
  }, [boot]);

  // 同步当前界面语言到后端（供「默认游戏语言：跟随启动器」使用）
  useEffect(() => {
    void commands.appSetUiLanguage(i18n.language).catch(() => undefined);
  }, [i18n.language]);

  // 订阅后端事件（任务进度、游戏状态、日志、10 Hz 传输指标），读取实例列表
  useEffect(() => {
    let stop: (() => void) | undefined;
    let stopMetrics: (() => void) | undefined;
    let cancelled = false;
    initGameEvents()
      .then((unlisten) => {
        if (cancelled) unlisten();
        else stop = unlisten;
      })
      .catch((error: unknown) => reportError(error, "订阅后端事件"));
    initDownloadMetricsEvents()
      .then((unlisten) => {
        if (cancelled) unlisten();
        else stopMetrics = unlisten;
      })
      .catch((error: unknown) => logError(error, "订阅传输指标事件"));
    return () => {
      cancelled = true;
      stop?.();
      stopMetrics?.();
    };
  }, []);

  // 读取账户列表和 Microsoft 登录可用状态
  useEffect(() => {
    void useAccountStore.getState().refresh();
  }, []);

  // 主题：手动选择或跟随系统，系统切换时实时生效；等待设置加载完成后再同步原生窗口深浅色，避免 F5 刷新前误发 setTheme(null) 把云母刷灰
  useEffect(() => {
    const apply = (prefersDark: boolean) => {
      const resolved = resolveTheme(themeMode, prefersDark);
      applyTheme(resolved);
      setTheme(resolved);
      // 窗口自己也换深浅色：Windows 11 的云母背景跟着窗口走，显式传入已解析的深浅色以保证 DWM 与 CSS 永不错位
      if (settingsLoaded) syncNativeWindowTheme(resolved);
    };
    if (savedThemeMode) rememberThemeMode(savedThemeMode);
    apply(systemPrefersDark());
    return watchSystemTheme(apply);
  }, [themeMode, savedThemeMode, settingsLoaded]);

  useEffect(() => applyReduceMotion(reduceMotion), [reduceMotion]);

  // 图标动效导演：全局事件委托，悬停入场 → 停留循环 → 离开弹簧回位（docs/DESIGN.md 第 6 节）
  useEffect(() => installIconMotion(), []);
  useEffect(() => installIconStroke(), []);

  useEffect(() => {
    void commands
      .appSetUiScale(uiScalePercent)
      .then(unwrap)
      .catch((error: unknown) => logError(error, "设置界面缩放比例"));
  }, [uiScalePercent]);

  // 关了「跟着世界变」：在哪一页都是自己选的主色（开着时由首页、实例页按世界换）
  const followWorld = useAppStore((s) => s.settings?.appearance.accentFollowWorld ?? true);
  const ownHue = useAppStore((s) => s.settings?.appearance.accentHue ?? null);
  const ownChroma = useAppStore((s) => s.settings?.appearance.accentChroma ?? null);
  useEffect(() => {
    if (followWorld || ownHue === null || ownChroma === null) return;
    applyAccent(ownHue, ownChroma);
  }, [followWorld, ownHue, ownChroma]);

  // 画面效果：先用上次的检测结果（避免先按精美画再变流畅），空闲时重新检测一次这台电脑
  useEffect(() => {
    const hardware = info
      ? {
          cores: navigator.hardwareConcurrency || 4,
          memoryMb: info.memoryMb,
          renderer: lowEnd ? "software" : "hardware",
        }
      : null;
    applyEffects(effects, resolveGpuTier(effects, hardware));
  }, [effects, info, lowEnd]);
  useEffect(() => {
    if (!info || effectsMode !== "auto") return;
    const id = requestIdleCallback(
      () => {
        const hardware = {
          cores: navigator.hardwareConcurrency || 4,
          memoryMb: info.memoryMb,
          renderer: probeRenderer(),
        };
        const low = isLowEnd(hardware);
        rememberLowEnd(low);
        setLowEnd(low);
        applyEffects(effects, resolveGpuTier(effects, hardware));
        // 记进启动器日志：用户说「卡」时能看出是哪种电脑、自动选了什么
        void commands
          .appLog(
            "info",
            `画面效果自动判断：${low ? "流畅" : "精美"}（${hardware.cores} 线程，内存 ${hardware.memoryMb ?? "未知"} MB，显卡 ${hardware.renderer ?? "没有 WebGL"}）`,
          )
          .catch(() => undefined);
      },
      { timeout: 3000 },
    );
    return () => cancelIdleCallback(id);
  }, [effects, effectsMode, info, setLowEnd]);

  // 监听窗口焦点/可见性与游戏运行态，游戏入局或失焦时自动挂 data-lumi-paused="true" 零 GPU 抢帧
  useEffect(() => {
    const updateActive = () =>
      setWindowActive(document.visibilityState === "visible" && document.hasFocus());
    const onBlur = () => setWindowActive(false);
    const onFocus = () => setWindowActive(document.visibilityState === "visible");
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", updateActive);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", updateActive);
    };
  }, []);

  useEffect(() => {
    const playing = sessionUiState === "playing";
    const lumiState =
      sessionUiState === "playing"
        ? "playing"
        : sessionUiState === "launching"
          ? "launching"
          : hasRunningJob
            ? "downloading"
            : sessionUiState;
    const root = document.documentElement.dataset;
    root.lumiState = lumiState;
    if (playing || !windowActive) {
      root.lumiPaused = "true";
    } else {
      delete root.lumiPaused;
    }
  }, [hasRunningJob, sessionUiState, windowActive]);

  useEffect(() => {
    if (!info) return;
    applyBackdrop(info.backdrop);
    if (settingsLoaded) syncNativeWindowTheme(theme);
  }, [info, settingsLoaded, theme]);

  // 上次改到一半启动器被关掉的实例：后端启动时已经退回改之前，这里告诉用户一声
  useEffect(() => {
    if (!booted) return;
    commands
      .contentRecovered()
      .then(unwrap)
      .then((notes) => {
        for (const note of notes) {
          if (note.ok) {
            toast.info(
              t("safety.recovered", { instance: note.instanceName, summary: note.summary }),
              { duration: 12000 },
            );
          } else {
            toast.error(
              t("safety.recoverFailed", { instance: note.instanceName, message: note.message }),
              { duration: Number.POSITIVE_INFINITY },
            );
          }
        }
      })
      .catch((error: unknown) => reportError(error, "查看上次没做完的改动"));
  }, [booted, t]);

  // 第一帧画好后再通知后端显示窗口，避免白屏
  useEffect(() => {
    if (!booted) return;
    let second = 0;
    let details = 0;
    let updateTimer = 0;
    let cancelled = false;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        commands
          .appReady()
          .then(() => {
            if (cancelled) return;
            updateTimer = window.setTimeout(() => {
              if (cancelled || useAppStore.getState().settings?.autoCheckUpdates === false) return;
              void useUpdateStore
                .getState()
                .check(true)
                .then((offer) => {
                  if (cancelled || !offer) return;
                  toast.info(t("settings.update.available", { version: offer.version }), {
                    action: {
                      label: t("settings.update.view"),
                      onClick: () => useAppStore.getState().openSettings("about"),
                    },
                  });
                });
            }, 2500);
          })
          .catch((error: unknown) => reportError(error, "显示窗口"));
        details = requestIdleCallback(
          () => {
            void loadAppDetails().catch((error: unknown) => logError(error, "读取应用环境信息"));
          },
          { timeout: 1200 },
        );
      });
    });
    return () => {
      cancelled = true;
      window.clearTimeout(updateTimer);
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      cancelIdleCallback(details);
    };
  }, [booted, loadAppDetails, t]);

  if (!booted) return null;

  return (
    // 流畅模式和减少动效：位移、缩放类动画关掉，只留淡入淡出
    <MotionConfig reducedMotion={reduceMotion || effects === "lite" ? "always" : "user"}>
      <RouterProvider router={router} />
      <TooltipLayer />
      <Toaster position="top-right" offset={{ top: 56, right: 16 }} theme={theme} />
    </MotionConfig>
  );
}
