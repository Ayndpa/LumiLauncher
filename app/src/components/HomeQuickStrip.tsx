import { ArrowRight, Globe2, Server } from "lucide-react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { HomeTarget } from "@/components/WorldPicker";
import type { InstanceSummary, RecentServer, RecentWorld } from "@/lib/bindings";
import { imageAt } from "@/lib/cover";
import { duration, ease, spring } from "@/lib/motion";

export type HomeHudMode = "cinema" | "balanced" | "zen";

interface ScrubberItem {
  key: string;
  kind: "world" | "server";
  title: string;
  subtitle: string;
  imageUrl: string | null;
  pixelated: boolean;
  active: boolean;
  onSelect: () => void;
}

/**
 * 首页 3.0 · 统一边缘显影电影底轨（唯一世界/服务器切换器）：
 * - 电影模式（默认）：底部静息仅留极简居中微光刻度点（— · · · ·）；指针靠近底边 96px、点击标题旁折叠箭、
 *   滚轮或 [ / ] 键平滑浮起液态玻璃宽银幕缩略画幅（无冗余暗色边框墙，仅底部 2px --accent 焦点光条）；
 * - 平衡模式：底轨轻浮常驻；纯净模式：静息隐身，主动点切换箭仍可唤醒；
 * - 严格去重：单人世界绝不错标 Server 图标；服务器按 (instanceId, address) 去重，重名自动显地址。
 */
export function HomeQuickStrip({
  current,
  worlds,
  servers,
  instances,
  hudMode = "cinema",
  dimmed = false,
  pinned = false,
  onPinnedChange,
  onPick,
}: {
  current: HomeTarget;
  worlds: RecentWorld[];
  servers: RecentServer[];
  instances: InstanceSummary[];
  hudMode?: HomeHudMode;
  dimmed?: boolean;
  pinned?: boolean;
  onPinnedChange?: (open: boolean) => void;
  onPick: (next: HomeTarget) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [nearBottom, setNearBottom] = useState(false);
  const [trayHovered, setTrayHovered] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const items = useMemo<ScrubberItem[]>(() => {
    const instanceName = (id: string) => instances.find((i) => i.id === id)?.name ?? id;
    const list: ScrubberItem[] = [];

    for (const w of worlds.slice(0, 6)) {
      const active = current.kind === "world" && current.instanceId === w.instanceId;
      list.push({
        key: `w:${w.instanceId}:${w.world.folder}`,
        kind: "world",
        title: w.world.name,
        subtitle: instanceName(w.instanceId),
        imageUrl: w.world.imageUrl ?? null,
        pixelated: w.world.imageKind === "icon",
        active,
        onSelect: () => {
          onPick({ kind: "world", instanceId: w.instanceId });
          onPinnedChange?.(false);
        },
      });
    }

    // 服务器按 (instanceId, address) 严格去重，并统计重名以便自动用地址区分
    const dedupedServers: RecentServer[] = [];
    const seen = new Set<string>();
    for (const s of servers) {
      const idKey = `${s.instanceId}::${s.address.toLowerCase()}`;
      if (seen.has(idKey)) continue;
      seen.add(idKey);
      dedupedServers.push(s);
    }
    const nameCounts = new Map<string, number>();
    for (const s of dedupedServers) {
      const label = (s.name || "").trim();
      if (label) nameCounts.set(label, (nameCounts.get(label) ?? 0) + 1);
    }

    for (const s of dedupedServers) {
      if (list.length >= 6) break;
      const trimmed = (s.name || "").trim();
      const isGenericOrDup =
        !trimmed ||
        trimmed === "Minecraft Server" ||
        trimmed === "Minecraft服务器" ||
        (nameCounts.get(trimmed) ?? 0) > 1;
      const active =
        current.kind === "server" &&
        current.instanceId === s.instanceId &&
        current.address === s.address;
      list.push({
        key: `s:${s.instanceId}:${s.address}`,
        kind: "server",
        title: isGenericOrDup ? s.address : trimmed,
        subtitle:
          isGenericOrDup && trimmed
            ? `${trimmed} · ${instanceName(s.instanceId)}`
            : instanceName(s.instanceId),
        imageUrl: null,
        pixelated: false,
        active,
        onSelect: () => {
          onPick({ kind: "server", instanceId: s.instanceId, address: s.address });
          onPinnedChange?.(false);
        },
      });
    }

    return list;
  }, [current, worlds, servers, instances, onPick, onPinnedChange]);

  // 点击外部或按 Esc 收起由标题折叠箭钉选展开的底轨
  useEffect(() => {
    if (!pinned || !onPinnedChange) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (rootRef.current?.contains(target)) return;
      if (target?.closest('[aria-controls="home-world-strip"]')) return;
      onPinnedChange(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onPinnedChange(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [pinned, onPinnedChange]);

  // 监测指针靠近窗口底边 96px 唤醒电影底轨
  useEffect(() => {
    if (hudMode !== "cinema" || items.length <= 1) {
      setNearBottom(false);
      return;
    }
    const onMove = (event: PointerEvent) => {
      const distBottom = window.innerHeight - event.clientY;
      setNearBottom(distBottom <= 96);
    };
    const onLeave = () => setNearBottom(false);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, [hudMode, items.length]);

  // 快捷键 [ / ] 切换上一个 / 下一个世界
  useEffect(() => {
    if (items.length <= 1) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (event.key !== "[" && event.key !== "]") return;
      const idx = items.findIndex((i) => i.active);
      if (idx < 0) return;
      event.preventDefault();
      const delta = event.key === "]" ? 1 : -1;
      const next = items[(idx + delta + items.length) % items.length];
      next?.onSelect();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items]);

  if ((hudMode === "zen" && !pinned) || (items.length <= 1 && instances.length <= 1)) return null;

  const activeIndex = Math.max(
    0,
    items.findIndex((i) => i.active),
  );
  const expanded = pinned || hudMode === "balanced" || nearBottom || trayHovered;

  return (
    <LayoutGroup id="home-filmstrip">
      <div
        ref={rootRef}
        id="home-world-strip"
        className={`relative z-(--z-sticky) px-[clamp(32px,5.5vw,88px)] pb-5 transition-[opacity,transform] duration-(--motion-enter) ${
          dimmed ? "pointer-events-none translate-y-2 opacity-0" : "opacity-100"
        }`}
        onPointerEnter={() => setTrayHovered(true)}
        onPointerLeave={() => setTrayHovered(false)}
        onWheel={(event) => {
          if (items.length <= 1 || Math.abs(event.deltaY) < 12) return;
          const delta = event.deltaY > 0 ? 1 : -1;
          const next = items[(activeIndex + delta + items.length) % items.length];
          next?.onSelect();
        }}
      >
        {/* 展开态：液态玻璃无框宽银幕缩略画幅带 */}
        <AnimatePresence>
          {expanded && items.length > 1 && (
            <motion.div
              key="scrubber-tray"
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1, transition: spring.sheet }}
              exit={{
                opacity: 0,
                y: 8,
                scale: 0.99,
                transition: { duration: duration.press, ease: ease.in },
              }}
              className="lumi-glass-hud mx-auto mb-2.5 flex w-fit max-w-full items-center gap-2 overflow-x-auto rounded-panel p-1.5 ring-1 ring-hero-chip-line/35 ring-inset"
            >
              {items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.onSelect}
                  aria-pressed={item.active}
                  className={`group relative flex h-[52px] w-[148px] shrink-0 cursor-pointer items-end overflow-hidden rounded-row text-left transition-[opacity,transform] duration-(--motion-toggle) ease-out active:scale-98 ${
                    item.active
                      ? "-translate-y-0.5 opacity-100"
                      : "opacity-65 hover:-translate-y-0.5 hover:opacity-100"
                  }`}
                >
                  {item.imageUrl && !item.pixelated ? (
                    <img
                      src={imageAt(item.imageUrl, 240)}
                      alt=""
                      loading="lazy"
                      className="absolute inset-0 size-full object-cover transition-transform duration-(--motion-enter) ease-out group-hover:scale-105"
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="absolute inset-0 flex items-center justify-end bg-hero-scrim/35 pr-2.5"
                    >
                      {item.imageUrl ? (
                        <img
                          src={imageAt(item.imageUrl, 64)}
                          alt=""
                          loading="lazy"
                          className="size-8 rounded-badge opacity-85 [image-rendering:pixelated]"
                        />
                      ) : item.kind === "server" ? (
                        <Server className="size-4 text-accent/80" aria-hidden />
                      ) : (
                        <Globe2 className="size-4 text-accent/80" aria-hidden />
                      )}
                    </span>
                  )}

                  <span
                    aria-hidden
                    className="absolute inset-0 bg-linear-to-t from-hero-scrim/92 via-hero-scrim/28 via-58% to-transparent"
                  />

                  <span className="relative min-w-0 flex-1 px-2.5 pb-1.5">
                    <span className="block truncate font-medium text-xs text-on-hero">
                      {item.title}
                    </span>
                    <span className="block truncate text-2xs text-on-hero-muted/85">
                      {item.subtitle}
                    </span>
                  </span>

                  {item.active && (
                    <motion.span
                      layoutId="home-filmstrip-beam"
                      aria-hidden
                      className="absolute inset-x-2.5 bottom-0 h-[2px] rounded-full bg-accent shadow-[0_0_8px_var(--accent)]"
                      transition={spring.silky}
                    />
                  )}
                </button>
              ))}

              {instances.length > 1 && (
                <button
                  type="button"
                  onClick={() => navigate("/instances")}
                  className="inline-flex h-[52px] shrink-0 cursor-pointer items-center gap-1 rounded-row px-3 text-xs text-on-hero-muted transition-colors duration-(--motion-press) hover:bg-hero-chip/60 hover:text-on-hero"
                >
                  <span className="lumi-num">
                    {t("home.quickStrip.allCount", { count: instances.length })}
                  </span>
                  <ArrowRight className="size-3.5" aria-hidden />
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* 静息态：极简无框居中微光刻度点（不占画布、零黑盒） */}
        <div className="flex items-center justify-center gap-3">
          {items.length > 1 && (
            <div
              role="tablist"
              aria-label={t("home.world.pickTitle")}
              className="inline-flex items-center gap-1.5 py-1"
            >
              {items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={item.active}
                  aria-label={item.title}
                  onClick={item.onSelect}
                  className={`h-[3px] cursor-pointer rounded-full transition-[width,background-color,opacity] duration-(--motion-toggle) ease-out ${
                    item.active
                      ? "w-6 bg-accent shadow-[0_0_8px_var(--accent)]"
                      : "w-2 bg-on-hero/35 hover:w-3.5 hover:bg-on-hero/75"
                  }`}
                />
              ))}
            </div>
          )}
          {items.length > 1 && (
            <span className="lumi-num font-mono text-[10px] text-on-hero-muted/65">
              {activeIndex + 1} / {items.length}
            </span>
          )}
          {items.length <= 1 && instances.length > 1 && (
            <button
              type="button"
              onClick={() => navigate("/instances")}
              className="inline-flex cursor-pointer items-center gap-1 text-2xs text-on-hero-muted/75 transition-colors duration-(--motion-press) hover:text-on-hero"
            >
              <span className="lumi-num">
                {t("home.quickStrip.allCount", { count: instances.length })}
              </span>
              <ArrowRight className="size-3" aria-hidden />
            </button>
          )}
        </div>
      </div>
    </LayoutGroup>
  );
}
