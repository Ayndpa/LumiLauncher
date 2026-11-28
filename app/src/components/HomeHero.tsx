import {
  AppWindow,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  ChevronDown,
  FolderOpen,
  ListTodo,
  MonitorUp,
  MoreHorizontal,
  NotebookPen,
  Package,
  Share2,
  Shuffle,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { unwrap } from "@/lib/api";
import {
  commands,
  type InstanceSummary,
  type RecentServer,
  type RecentWorld,
} from "@/lib/bindings";
import { worldFacts } from "@/lib/format";
import { useCinemaParallax } from "@/lib/interactions";
import { HOME_STAGE, HOME_STAGE_CONTENT } from "@/lib/layout";
import { reportError } from "@/lib/report";
import { useAppStore } from "@/stores/app";
import { isActive, useGameStore } from "@/stores/game";
import { useBackgroundItems } from "./backgroundItems";
import type { HomeHudMode } from "./HomeQuickStrip";
import { PortalLaunchBeam } from "./home/PortalLaunchBeam";
import { TelemetryPills } from "./home/TelemetryPills";
import { PlayButton } from "./PlayButton";
import { ServerIcon, ServerStatusLine, useServerStatus } from "./ServerStatus";
import { Stagger, StaggerItem } from "./Stagger";
import { ActionChip } from "./ui/ActionChip";
import { Truncated } from "./ui/HoverCard";
import { IconButton } from "./ui/IconButton";
import { Menu, type MenuItem } from "./ui/Menu";
import type { HomeTarget } from "./WorldPicker";

const HomeCharacterStage = lazy(async () => ({
  default: (await import("./HomeCharacterStage")).HomeCharacterStage,
}));
const HomeQuickStrip = lazy(async () => ({
  default: (await import("./HomeQuickStrip")).HomeQuickStrip,
}));

const NotesDialog = lazy(async () => ({
  default: (await import("./worlds/NotesDialog")).NotesDialog,
}));
const AutoCoverDialog = lazy(async () => ({
  default: (await import("./worlds/AutoCoverDialog")).AutoCoverDialog,
}));
const ShareCardDialog = lazy(async () => ({
  default: (await import("./worlds/ShareCardDialog")).ShareCardDialog,
}));

const HUD_MODE_KEY = "mcl.homeHudMode";
const HUD_MODES: HomeHudMode[] = ["cinema", "balanced", "zen"];

function readHudMode(): HomeHudMode {
  try {
    const raw = localStorage.getItem(HUD_MODE_KEY);
    if (raw === "cinema" || raw === "balanced" || raw === "zen") return raw;
  } catch {
    // 忽略受限存储
  }
  return "cinema";
}

/** 在资源管理器里打开实例文件夹（路径由后端解析，界面只传 ID） */
export function openInstanceFolder(instanceId: string): void {
  commands
    .instancesOpenFolder(instanceId)
    .then(unwrap)
    .catch((error: unknown) => reportError(error, "打开实例文件夹"));
}

export type HomeHeroTarget =
  | { kind: "world"; entry: RecentWorld }
  | { kind: "server"; entry: RecentServer };

/**
 * 首页 3.0「空间电影门户」：
 * - 左下无框电影排版 + 右下发光主按钮与单一「⋯」菜单，零重复弹窗、零冗余轮盘；
 * - 底部统一边缘显影液态玻璃胶片条作为唯一世界/服务器切换器（标题旁折叠箭亦可一键展开/收起）；
 * - H 键一键切换「电影模式 / 平衡模式 / 纯净模式」；
 * - 3 层相机响应微视差 + 启动三段式光学充能光带 + 事件驱动诊断微胶囊。
 */
export function HomeHero({
  instance,
  target,
  worlds,
  servers,
  instances,
  onPick,
}: {
  instance: InstanceSummary;
  target: HomeHeroTarget;
  worlds: RecentWorld[];
  servers: RecentServer[];
  instances: InstanceSummary[];
  onPick: (next: HomeTarget) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const launch = useGameStore((s) => s.launch);
  const session = useGameStore((s) => s.sessions[instance.id]);
  const pendingLaunch = useGameStore((s) => s.pendingLaunches[instance.id] === true);
  const running = isActive(session);
  const launching =
    pendingLaunch || session?.state.kind === "starting" || session?.state.kind === "loading";

  const [directQuickPlay, setDirectQuickPlay] = useState(() => {
    try {
      const saved = localStorage.getItem("mcl.directQuickPlay");
      return saved === null ? true : saved === "1";
    } catch {
      return true;
    }
  });
  const toggleDirectQuickPlay = useCallback(() => {
    setDirectQuickPlay((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("mcl.directQuickPlay", next ? "1" : "0");
      } catch {
        // 忽略受限存储环境
      }
      return next;
    });
  }, []);

  const [hudMode, setHudMode] = useState<HomeHudMode>(readHudMode);
  const cycleHudMode = useCallback(() => {
    setHudMode((prev) => {
      const next = HUD_MODES[(HUD_MODES.indexOf(prev) + 1) % HUD_MODES.length] ?? "cinema";
      try {
        localStorage.setItem(HUD_MODE_KEY, next);
      } catch {
        // 忽略受限存储
      }
      return next;
    });
  }, []);

  const [stripOpen, setStripOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesLoaded, setNotesLoaded] = useState(false);
  const [autoCoverOpen, setAutoCoverOpen] = useState(false);
  const [autoCoverLoaded, setAutoCoverLoaded] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLoaded, setShareLoaded] = useState(false);

  useCinemaParallax(!launching);

  const world = target.kind === "world" ? target.entry.world : null;
  const server = target.kind === "server" ? target.entry : null;
  const quickPlay = target.entry.quickPlay;
  const canPick = worlds.length + servers.length > 1;
  const serverStatus = useServerStatus(server?.address);

  const openNotes = useCallback(() => {
    setNotesLoaded(true);
    setNotesOpen(true);
  }, []);
  const openAutoCovers = useCallback(() => {
    setAutoCoverLoaded(true);
    setAutoCoverOpen(true);
  }, []);
  const openShareCard = useCallback(() => {
    setShareLoaded(true);
    setShareOpen(true);
  }, []);

  // H 键一键切换首页 HUD 沉浸档位
  useEffect(() => {
    const isTyping = (targetEl: EventTarget | null) => {
      const tag = (targetEl as HTMLElement | null)?.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || isTyping(event.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (event.key.toLowerCase() === "h" && !event.repeat) {
        event.preventDefault();
        cycleHudMode();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [cycleHudMode]);

  const background = useBackgroundItems(instance.id, world, world ? openAutoCovers : undefined);

  const currentTarget: HomeTarget =
    target.kind === "world"
      ? { kind: "world", instanceId: instance.id }
      : { kind: "server", instanceId: instance.id, address: target.entry.address };

  const useQuickPlay = Boolean(quickPlay && directQuickPlay);

  const items: MenuItem[] = [
    ...(quickPlay && !running
      ? [
          {
            key: "title",
            label: t("home.world.titleScreen"),
            icon: AppWindow,
            onSelect: () => void launch(instance.id),
          },
        ]
      : []),
    {
      key: "manage",
      label: t("home.manage"),
      icon: Package,
      onSelect: () => navigate(`/instances/${encodeURIComponent(instance.id)}`),
    },
    ...(canPick
      ? [
          {
            key: "pick",
            label: t("home.world.pick"),
            icon: Shuffle,
            onSelect: () => setStripOpen(true),
          },
        ]
      : []),
    ...(world
      ? [
          {
            key: "notes",
            label: t("notes.menu"),
            icon: NotebookPen,
            onSelect: openNotes,
          },
          {
            key: "shareCard",
            label: t("shareCard.menu"),
            icon: Share2,
            onSelect: openShareCard,
          },
          {
            key: "shortcut",
            label: t("shortcut.menu"),
            icon: MonitorUp,
            onSelect: () => void useGameStore.getState().createShortcut(instance.id, world.folder),
          },
          ...background,
        ]
      : []),
    {
      key: "folder",
      label: t("home.world.openFolder"),
      icon: FolderOpen,
      onSelect: () => openInstanceFolder(instance.id),
    },
    {
      key: "all",
      label: t("home.world.allInstances"),
      icon: Boxes,
      onSelect: () => navigate("/instances"),
    },
    {
      key: "weeklyReport",
      label: t("weekly.menu"),
      icon: BarChart3,
      onSelect: () => useAppStore.getState().setWeeklyReportOpen(true),
    },
  ];

  const staggerKey = world
    ? `world:${instance.id}:${world.folder}`
    : `server:${instance.id}:${server?.address ?? ""}`;
  const targetTitle = world ? world.name : server?.name || server?.address || "";
  const launchStageText =
    session?.state.kind === "loading"
      ? t("home.portal.entering", { name: targetTitle })
      : t("home.portal.preparing", { name: targetTitle });

  return (
    <section className={`relative ${HOME_STAGE}`}>
      <TelemetryPills dimmed={launching || hudMode === "zen"} />
      <Suspense fallback={null}>
        <HomeCharacterStage dimmed={launching || hudMode === "zen"} />
      </Suspense>

      <div
        className={`${HOME_STAGE_CONTENT} pb-5 transition-opacity duration-(--motion-enter) ${
          hudMode === "zen" && !launching ? "opacity-85 hover:opacity-100" : "opacity-100"
        }`}
      >
        <Stagger key={staggerKey} className="min-w-0 flex-1 text-on-hero">
          <StaggerItem className="flex items-center gap-3">
            {world && world.imageKind === "icon" && world.imageUrl && (
              <img
                src={world.imageUrl}
                alt=""
                className="size-10 shrink-0 rounded-row shadow-raised ring-1 ring-hero-chip-line/70 [image-rendering:pixelated]"
              />
            )}
            {server && (
              <ServerIcon
                status={serverStatus}
                className="size-10 shrink-0 rounded-row shadow-raised ring-1 ring-hero-chip-line/70"
              />
            )}
            <Truncated
              as="p"
              className="truncate font-medium text-on-hero-muted text-sm"
              text={
                world
                  ? t("home.world.continue", { instance: instance.name })
                  : t("home.server.continue", { instance: instance.name })
              }
            />
          </StaggerItem>
          <StaggerItem className="mt-1.5 flex min-w-0 items-center gap-3">
            <Truncated
              as="h1"
              className="truncate font-semibold text-hero tracking-[-0.025em]"
              text={targetTitle}
            />
            {canPick && (
              <IconButton
                label={t("home.world.pick")}
                variant="hero"
                aria-expanded={stripOpen}
                aria-controls="home-world-strip"
                onClick={() => setStripOpen((prev) => !prev)}
              >
                <ChevronDown
                  className={`size-5 transition-transform duration-(--motion-toggle) ${stripOpen ? "rotate-180" : ""}`}
                  aria-hidden
                />
              </IconButton>
            )}
          </StaggerItem>
          {world?.note && (
            <StaggerItem className="mt-2.5 flex min-w-0">
              <ActionChip
                icon={
                  world.note.kind === "todo" ? (
                    <ListTodo className="size-3.5" aria-hidden />
                  ) : undefined
                }
                label={
                  world.note.kind === "todo"
                    ? t("notes.next", { text: world.note.text })
                    : world.note.text
                }
                onClick={openNotes}
              />
            </StaggerItem>
          )}
          {world && (
            <StaggerItem className="lumi-num mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-on-hero-muted text-sm">
              {worldFacts(world, t).map((fact, idx) => (
                <span key={fact} className="inline-flex items-center gap-2.5">
                  {idx > 0 && (
                    <span aria-hidden className="opacity-45">
                      ·
                    </span>
                  )}
                  <span>{fact}</span>
                </span>
              ))}
            </StaggerItem>
          )}
          {server && (
            <StaggerItem className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-on-hero-muted text-sm">
              <ServerStatusLine status={serverStatus} address={server.address} tone="hero" />
              <span aria-hidden className="opacity-45">
                ·
              </span>
              <span className="lumi-num">{server.address}</span>
            </StaggerItem>
          )}
          {!quickPlay && (
            <StaggerItem>
              <p className="mt-2.5 text-on-hero-muted text-sm">
                {t(world ? "home.world.noQuickPlay" : "home.server.noQuickPlay", {
                  version: instance.gameVersion,
                })}
              </p>
            </StaggerItem>
          )}
        </Stagger>

        <div className="flex shrink-0 flex-col items-end gap-2">
          <div className="flex items-center gap-2.5">
            {world ? (
              <PlayButton
                instanceId={instance.id}
                world={useQuickPlay ? world.folder : undefined}
                label={useQuickPlay ? t("home.world.resume") : undefined}
                sub={useQuickPlay ? t("home.world.resumeSub", { world: world.name }) : undefined}
                large
              />
            ) : server ? (
              <PlayButton
                instanceId={instance.id}
                server={useQuickPlay ? server.address : undefined}
                label={useQuickPlay ? t("home.server.join") : undefined}
                sub={
                  useQuickPlay
                    ? t("home.server.joinSub", { server: server.name || server.address })
                    : undefined
                }
                large
              />
            ) : null}
            <Menu
              label={t("home.world.more")}
              items={items}
              up
              trigger="hero"
              size="lg"
              icon={MoreHorizontal}
            />
          </div>
          {quickPlay && !running && !launching && (
            <div className="flex items-center gap-3 pr-1 text-2xs text-on-hero-muted/75">
              <button
                type="button"
                onClick={toggleDirectQuickPlay}
                className="inline-flex cursor-pointer items-center gap-1 rounded-control px-1.5 py-0.5 text-2xs text-on-hero-muted/80 transition-colors duration-(--motion-press) hover:text-on-hero"
              >
                <ArrowLeftRight className="size-3 opacity-75" aria-hidden />
                {directQuickPlay ? t("home.dock.directMode") : t("home.dock.titleMode")}
              </button>
              <button
                type="button"
                onClick={cycleHudMode}
                className="cursor-pointer rounded-control px-1.5 py-0.5 text-2xs text-on-hero-muted/65 transition-colors duration-(--motion-press) hover:text-on-hero"
              >
                {t(`home.hud.${hudMode}`)}
              </button>
            </div>
          )}
        </div>
      </div>

      <Suspense fallback={null}>
        <HomeQuickStrip
          current={currentTarget}
          worlds={worlds}
          servers={servers}
          instances={instances}
          hudMode={hudMode}
          dimmed={launching}
          pinned={stripOpen}
          onPinnedChange={setStripOpen}
          onPick={onPick}
        />
      </Suspense>

      <PortalLaunchBeam active={launching} stageText={launchStageText} />

      {world && notesLoaded && (
        <Suspense fallback={null}>
          <NotesDialog
            instanceId={instance.id}
            world={notesOpen ? { folder: world.folder, name: world.name, seed: world.seed } : null}
            onClose={() => setNotesOpen(false)}
          />
        </Suspense>
      )}
      {world && autoCoverLoaded && (
        <Suspense fallback={null}>
          <AutoCoverDialog
            instanceId={instance.id}
            world={autoCoverOpen ? { folder: world.folder, name: world.name } : null}
            onClose={() => setAutoCoverOpen(false)}
          />
        </Suspense>
      )}
      {world && shareLoaded && (
        <Suspense fallback={null}>
          <ShareCardDialog
            target={shareOpen ? { instance, world } : null}
            onClose={() => setShareOpen(false)}
          />
        </Suspense>
      )}
    </section>
  );
}
