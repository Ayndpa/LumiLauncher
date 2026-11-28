import { ArrowRight, FolderSync, Layers, Server, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { HomeTarget } from "@/components/WorldPicker";
import type { InstanceSummary, RecentServer, RecentWorld } from "@/lib/bindings";
import { imageAt } from "@/lib/cover";
import { formatDuration } from "@/lib/format";
import { useAppStore } from "@/stores/app";
import { useUpdateStore } from "@/stores/updates";
import { ServerStatusLine, useServerStatus } from "./ServerStatus";

interface QuickCardItem {
  key: string;
  title: string;
  subtitle: string;
  imageUrl: string | null;
  pixelated: boolean;
  active: boolean;
  onSelect: () => void;
}

/**
 * 首页 2.0 底部 104px Bento 快捷带：
 * 点击最近世界/服务器缩略卡原地触发 340ms 主色变色切主角；
 * 右侧两枚窄卡实时映射主服务器脉搏与跨实例同步/更新状态。
 */
export function HomeQuickStrip({
  current,
  worlds,
  servers,
  instances,
  onPick,
}: {
  current: HomeTarget;
  worlds: RecentWorld[];
  servers: RecentServer[];
  instances: InstanceSummary[];
  onPick: (next: HomeTarget) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const openSettings = useAppStore((s) => s.openSettings);
  const updateStatus = useUpdateStore((s) => s.status);

  const primaryServer =
    current.kind === "server"
      ? servers.find((s) => s.instanceId === current.instanceId && s.address === current.address)
      : servers[0];
  const primaryServerStatus = useServerStatus(primaryServer?.address);
  const currentWorld =
    current.kind === "world"
      ? worlds.find((w) => w.instanceId === current.instanceId)?.world
      : null;

  const instanceName = (id: string) => instances.find((i) => i.id === id)?.name ?? id;

  const cards: QuickCardItem[] = [];
  for (const w of worlds.slice(0, 3)) {
    const active = current.kind === "world" && current.instanceId === w.instanceId;
    cards.push({
      key: `w:${w.instanceId}:${w.world.folder}`,
      title: w.world.name,
      subtitle: instanceName(w.instanceId),
      imageUrl: w.world.imageUrl ?? null,
      pixelated: w.world.imageKind === "icon",
      active,
      onSelect: () => onPick({ kind: "world", instanceId: w.instanceId }),
    });
  }
  for (const s of servers) {
    if (cards.length >= 3) break;
    const active =
      current.kind === "server" &&
      current.instanceId === s.instanceId &&
      current.address === s.address;
    cards.push({
      key: `s:${s.instanceId}:${s.address}`,
      title: s.name || s.address,
      subtitle: instanceName(s.instanceId),
      imageUrl: null,
      pixelated: false,
      active,
      onSelect: () => onPick({ kind: "server", instanceId: s.instanceId, address: s.address }),
    });
  }

  const linkedCount = instances.filter((i) => i.linked !== null).length;
  const hasUpdate = updateStatus.kind === "available" || updateStatus.kind === "handoff";

  return (
    <div className="grid grid-cols-12 gap-3 px-12 pb-6">
      <div className="col-span-12 flex min-h-[88px] items-center gap-2 rounded-panel border border-hero-chip-line bg-hero-chip/75 p-2 text-on-hero shadow-raised md:col-span-7">
        {cards.map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={card.onSelect}
            aria-pressed={card.active}
            className={`group flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-row border p-1.5 text-left transition-[background-color,border-color,transform] duration-(--motion-press) active:scale-98 ${
              card.active
                ? "border-line-accent bg-hero-scrim/40 shadow-raised"
                : "border-transparent hover:border-hero-chip-line hover:bg-hero-chip-hover"
            }`}
          >
            <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-badge bg-hero-scrim/40">
              {card.imageUrl ? (
                <img
                  src={imageAt(card.imageUrl, 96)}
                  alt=""
                  loading="lazy"
                  className={`size-full object-cover ${
                    card.pixelated ? "[image-rendering:pixelated]" : ""
                  }`}
                />
              ) : (
                <Server className="size-4 text-accent" aria-hidden />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-xs text-on-hero">{card.title}</span>
              <span className="block truncate text-2xs text-on-hero-muted">{card.subtitle}</span>
            </span>
          </button>
        ))}

        <button
          type="button"
          onClick={() => navigate("/instances")}
          className="inline-flex h-full min-w-22 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-row border border-hero-chip-line bg-hero-scrim/25 px-3 text-center text-on-hero transition-colors duration-(--motion-press) hover:bg-hero-chip-hover"
        >
          <span className="inline-flex items-center gap-1 font-medium text-xs">
            <Layers className="size-3.5 text-accent" aria-hidden />
            <ArrowRight className="size-3" aria-hidden />
          </span>
          <span className="lumi-num text-2xs text-on-hero-muted">
            {t("home.quickStrip.allCount", { count: instances.length })}
          </span>
        </button>
      </div>

      <div className="col-span-6 hidden min-h-[88px] flex-col justify-between rounded-panel border border-hero-chip-line bg-hero-chip/75 px-3.5 py-2.5 text-on-hero shadow-raised md:flex md:col-span-3">
        {primaryServer ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-2xs text-on-hero-muted">
                {t("home.quickStrip.serverPulse")}
              </span>
              <Server className="size-3.5 text-accent" aria-hidden />
            </div>
            <p className="truncate font-medium text-xs text-on-hero">
              {primaryServer.name || primaryServer.address}
            </p>
            <ServerStatusLine
              status={primaryServerStatus}
              address={primaryServer.address}
              tone="hero"
              className="text-2xs!"
            />
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-2xs text-on-hero-muted">{t("home.quickStrip.playPulse")}</span>
              <Sparkles className="size-3.5 text-accent" aria-hidden />
            </div>
            <p className="truncate font-medium text-xs text-on-hero">
              {currentWorld
                ? t("home.world.day", { n: currentWorld.day })
                : t("home.quickStrip.readyCount", { count: instances.length })}
            </p>
            <p className="lumi-num truncate text-2xs text-on-hero-muted">
              {currentWorld
                ? t("home.world.played", {
                    time: formatDuration(currentWorld.playSeconds ?? 0, t),
                  })
                : t("home.quickStrip.worldsCount", { count: worlds.length })}
            </p>
          </>
        )}
      </div>

      <button
        type="button"
        onClick={() => (hasUpdate ? openSettings("about") : navigate("/instances"))}
        className="col-span-6 hidden min-h-[88px] cursor-pointer flex-col justify-between rounded-panel border border-hero-chip-line bg-hero-chip/75 px-3.5 py-2.5 text-left text-on-hero shadow-raised transition-colors duration-(--motion-press) hover:border-line-accent hover:bg-hero-chip-hover md:flex md:col-span-2"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xs text-on-hero-muted">{t("home.quickStrip.statusTitle")}</span>
          <FolderSync className="size-3.5 text-accent" aria-hidden />
        </div>
        <p className="truncate font-medium text-xs text-on-hero">
          {hasUpdate
            ? t("home.quickStrip.updateAvailable")
            : linkedCount > 0
              ? t("home.quickStrip.linkedCount", { count: linkedCount })
              : t("home.quickStrip.syncedIdle")}
        </p>
        <p className="truncate text-2xs text-on-hero-muted">
          {t(hasUpdate ? "home.quickStrip.openUpdate" : "home.quickStrip.manageInstances")}
        </p>
      </button>
    </div>
  );
}
