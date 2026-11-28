import {
  AppWindow,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  FolderOpen,
  ListTodo,
  MonitorUp,
  MoreHorizontal,
  NotebookPen,
  Package,
  Share2,
  Shuffle,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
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
import { HOME_STAGE, HOME_STAGE_CONTENT } from "@/lib/layout";
import { reportError } from "@/lib/report";
import { useAccountStore, useCurrentAccount } from "@/stores/accounts";
import { useAppStore } from "@/stores/app";
import { isActive, useGameStore } from "@/stores/game";
import { useBackgroundItems } from "./backgroundItems";
import { PlayButton } from "./PlayButton";
import { ServerIcon, ServerStatusLine, useServerStatus } from "./ServerStatus";
import { Stagger, StaggerItem } from "./Stagger";
import { ActionChip } from "./ui/ActionChip";
import { HoverHint, Truncated } from "./ui/HoverCard";
import { Menu, type MenuItem } from "./ui/Menu";
import { type HomeTarget, WorldPicker } from "./WorldPicker";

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
 * 首页「继续你的世界 / 多人服务器」（招牌 1）：
 * 左下角是目标标题与关键事实（世界天数或服务器在线人数/延迟），右下角一个胶囊主按钮和一个「⋯」。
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
  const running = useGameStore((s) => isActive(s.sessions[instance.id]));
  const launching = useGameStore(
    (s) =>
      s.pendingLaunches[instance.id] === true ||
      s.sessions[instance.id]?.state.kind === "starting" ||
      s.sessions[instance.id]?.state.kind === "loading",
  );
  const currentAccount = useCurrentAccount();
  const accountHealth = useAccountStore((s) =>
    currentAccount ? s.health[currentAccount.id]?.status : undefined,
  );
  const [directQuickPlay, setDirectQuickPlay] = useState(() => {
    try {
      const saved = localStorage.getItem("mcl.directQuickPlay");
      return saved === null ? true : saved === "1";
    } catch {
      return true;
    }
  });
  const toggleDirectQuickPlay = () => {
    setDirectQuickPlay((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("mcl.directQuickPlay", next ? "1" : "0");
      } catch {
        // 忽略受限存储环境，仍保留当前会话切换
      }
      return next;
    });
  };
  const accountNeedsAttention =
    !currentAccount || accountHealth === "needsRelogin" || accountHealth === "networkError";
  const [picking, setPicking] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesLoaded, setNotesLoaded] = useState(false);
  const [autoCoverOpen, setAutoCoverOpen] = useState(false);
  const [autoCoverLoaded, setAutoCoverLoaded] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLoaded, setShareLoaded] = useState(false);

  const world = target.kind === "world" ? target.entry.world : null;
  const server = target.kind === "server" ? target.entry : null;
  const quickPlay = target.entry.quickPlay;
  const canPick = worlds.length + servers.length > 1;
  const serverStatus = useServerStatus(server?.address);

  const openNotes = () => {
    setNotesLoaded(true);
    setNotesOpen(true);
  };
  const openAutoCovers = () => {
    setAutoCoverLoaded(true);
    setAutoCoverOpen(true);
  };
  const openShareCard = () => {
    setShareLoaded(true);
    setShareOpen(true);
  };
  const background = useBackgroundItems(instance.id, world, world ? openAutoCovers : undefined);

  const currentTarget: HomeTarget =
    target.kind === "world"
      ? { kind: "world", instanceId: instance.id }
      : { kind: "server", instanceId: instance.id, address: target.entry.address };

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
            onSelect: () => setPicking(true),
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
  const useQuickPlay = Boolean(quickPlay && directQuickPlay);
  const preflightHint = !currentAccount
    ? t("home.dock.noAccount")
    : accountHealth === "needsRelogin" || accountHealth === "networkError"
      ? t("home.dock.needsAuth")
      : t("home.dock.ready");
  const preflightTone = !currentAccount
    ? "bg-fg-muted/60"
    : accountHealth === "needsRelogin" || accountHealth === "networkError"
      ? "bg-warning"
      : "bg-success";

  return (
    <section className={`relative ${HOME_STAGE}`}>
      <Suspense fallback={null}>
        <HomeCharacterStage dimmed={launching} />
      </Suspense>
      <div className={`${HOME_STAGE_CONTENT} pb-6`}>
        <Stagger key={staggerKey} className="min-w-0 flex-1 text-on-hero">
          <StaggerItem className="flex items-center gap-3">
            {world && world.imageKind === "icon" && world.imageUrl && (
              /* 没有截图的世界：小图标以精致像素徽标嵌入副标题旁，背景则由天穹画布承接 */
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
              text={world ? world.name : server?.name || server?.address || ""}
            />
            {canPick && (
              <WorldPicker
                worlds={worlds}
                servers={servers}
                instances={instances}
                current={currentTarget}
                open={picking}
                onOpenChange={setPicking}
                onPick={onPick}
              />
            )}
          </StaggerItem>
          {world?.note && (
            <StaggerItem className="mt-2.5 flex min-w-0">
              {/* 世界笔记：第一条没做完的待办，使用 ActionChip 清晰传达可交互语义 */}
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
            <StaggerItem className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-on-hero-muted text-sm lumi-num">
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
          <div className="flex items-center gap-3">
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
          {(accountNeedsAttention || (quickPlay && !running)) && (
            <div className="flex items-center gap-3 pr-1 text-2xs text-on-hero-muted/85">
              {accountNeedsAttention && (
                <HoverHint hint={preflightHint} className="inline-flex items-center gap-1.5">
                  <span className={`size-1.5 rounded-full ${preflightTone}`} aria-hidden />
                  <span>{preflightHint}</span>
                </HoverHint>
              )}
              {quickPlay && !running && (
                <button
                  type="button"
                  onClick={toggleDirectQuickPlay}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-control px-1.5 py-0.5 text-2xs text-on-hero-muted/80 transition-colors duration-(--motion-press) hover:text-on-hero"
                >
                  <ArrowLeftRight className="size-3 opacity-75" aria-hidden />
                  {directQuickPlay ? t("home.dock.directMode") : t("home.dock.titleMode")}
                </button>
              )}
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
          dimmed={launching}
          onPick={onPick}
        />
      </Suspense>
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
