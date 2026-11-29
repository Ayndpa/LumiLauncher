import { openUrl } from "@tauri-apps/plugin-opener";
import type { TFunction } from "i18next";
import { BarChart3, ChevronDown, ChevronUp, ListTodo, Newspaper, NotebookPen } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { HoverHint, Truncated } from "@/components/ui/HoverCard";
import { unwrap } from "@/lib/api";
import {
  commands,
  type InstanceSummary,
  type NewsEntry,
  type WeeklyReport,
  type WorldView,
} from "@/lib/bindings";
import { imageAt } from "@/lib/cover";
import { formatDuration } from "@/lib/format";
import { getUiLanguage } from "@/lib/i18n";
import { spring } from "@/lib/motion";
import { reportError } from "@/lib/report";
import { useAppStore } from "@/stores/app";
import { useGameStore } from "@/stores/game";

type DeckTab = "news" | "spark" | "memo";

const COLLAPSE_STORAGE_KEY = "mcl.homeDeckCollapsed";
const CHALLENGE_COUNT = 12;
const NEWS_ROTATE_MS = 8000;
const EMPTY_WEEKLY_REPORT: WeeklyReport = {
  totalSeconds: 0,
  sessionCount: 0,
  longestSessionSecs: 0,
  daily: [],
  topInstances: [],
  topWorlds: [],
};

const TABS: readonly { id: DeckTab; labelKey: string }[] = [
  { id: "news", labelKey: "home.deck.tabs.news" },
  { id: "spark", labelKey: "home.deck.tabs.spark" },
  { id: "memo", labelKey: "home.deck.tabs.memo" },
];

const COSMIC_BG_STYLE = {
  background:
    "radial-gradient(120% 100% at 20% 15%, color-mix(in oklch, var(--accent) 34%, transparent), transparent 65%), linear-gradient(135deg, color-mix(in oklch, var(--surface-hud) 90%, var(--accent) 10%), color-mix(in oklch, var(--hero-chip) 80%, transparent))",
} as const;

const SCRIM_BG_STYLE = {
  background: "linear-gradient(to top, var(--hero-scrim) 0%, transparent 65%)",
} as const;

function readCollapsedState(): boolean {
  try {
    const saved = localStorage.getItem(COLLAPSE_STORAGE_KEY);
    return saved === "1" || saved === "true";
  } catch {
    return false;
  }
}

function dayOfYear(date: Date): number {
  const start = new Date(date.getFullYear(), 0, 0);
  return Math.floor((date.getTime() - start.getTime()) / 86_400_000);
}

function formatShortDate(raw: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  return match ? `${match[2]}/${match[3]}` : raw;
}

function formatWeeklyTotal(totalSeconds: number, t: TFunction): string {
  if (totalSeconds < 60) {
    return t("weekly.minutes", { n: Math.max(0, Math.round(totalSeconds / 60)) });
  }
  return formatDuration(totalSeconds, t);
}

/**
 * 首页左下角 · Endfield 风格统一信息胶囊（LumiHomeDeck）：
 * 集成官方资讯轮播（news）、7 日游玩微图与每日小目标（spark）、当前世界备忘（memo）。
 */
export function LumiHomeDeck({
  instance,
  world,
  onOpenNotes,
}: {
  instance: InstanceSummary;
  world: WorldView | null;
  onOpenNotes?: () => void;
}) {
  const { t } = useTranslation();
  const refreshRecentWorlds = useGameStore((s) => s.refreshRecentWorlds);

  const [collapsed, setCollapsed] = useState<boolean>(readCollapsedState);
  const [tab, setTab] = useState<DeckTab>("news");
  const [hovered, setHovered] = useState(false);

  const [news, setNews] = useState<NewsEntry[]>([]);
  const [newsLoading, setNewsLoading] = useState(true);
  const [newsIndex, setNewsIndex] = useState(0);

  const [weekly, setWeekly] = useState<WeeklyReport | null>(null);
  const [addingTodo, setAddingTodo] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, true>>({});

  const toggleCollapsed = useCallback((next: boolean) => {
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSE_STORAGE_KEY, next ? "1" : "0");
    } catch {
      // 忽略受限存储环境
    }
  }, []);

  const markImageFailed = useCallback((url: string) => {
    setFailedImages((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  useEffect(() => {
    let alive = true;
    const req = commands.newsFeed?.();
    if (!req) {
      setNewsLoading(false);
      return;
    }
    req
      .then(unwrap)
      .then((items) => {
        if (alive) setNews(Array.isArray(items) ? items : []);
      })
      .catch(() => {
        if (alive) setNews([]);
      })
      .finally(() => {
        if (alive) setNewsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const headlines = news.slice(0, 3);
  const activeSlideIndex = headlines.length > 0 ? newsIndex % headlines.length : 0;
  const activeNews = headlines[activeSlideIndex] ?? null;

  useEffect(() => {
    if (collapsed || tab !== "news" || headlines.length < 2 || hovered) return;
    const timer = window.setInterval(() => {
      if (!document.hidden && document.documentElement.dataset.lumiPaused !== "true") {
        setNewsIndex((prev) => (prev + 1) % headlines.length);
      }
    }, NEWS_ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [collapsed, tab, headlines.length, hovered]);

  useEffect(() => {
    if (collapsed || tab !== "spark" || weekly !== null) return;
    let alive = true;
    const req = commands.statsWeeklyReport?.(-new Date().getTimezoneOffset());
    if (!req) {
      setWeekly(EMPTY_WEEKLY_REPORT);
      return;
    }
    req
      .then((data) => {
        if (alive) setWeekly(data ?? EMPTY_WEEKLY_REPORT);
      })
      .catch(() => {
        if (alive) setWeekly(EMPTY_WEEKLY_REPORT);
      });
    return () => {
      alive = false;
    };
  }, [collapsed, tab, weekly]);

  const now = new Date();
  const todayLabel = new Intl.DateTimeFormat(getUiLanguage(), {
    month: "numeric",
    day: "numeric",
  }).format(now);
  const challengeIdx = dayOfYear(now) % CHALLENGE_COUNT;
  const challengeText = t(`home.deck.challenges.${challengeIdx}`);
  const instanceInsight = `${instance.gameVersion}${instance.loader ? ` · ${instance.loader}` : ""}`;

  const rawDaily = weekly?.daily.slice(-7) ?? [];
  const dailyBars =
    rawDaily.length >= 7
      ? rawDaily
      : [
          ...Array.from({ length: 7 - rawDaily.length }, (_, idx) => ({
            dateLabel: `pad-${idx}`,
            seconds: 0,
          })),
          ...rawDaily,
        ];
  const maxDaySeconds = Math.max(1, ...dailyBars.map((day) => day.seconds ?? 0));

  const handleAddTodo = useCallback(async () => {
    if (!world || addingTodo) return;
    setAddingTodo(true);
    try {
      const notes = unwrap(await commands.worldsNotesGet(instance.id, world.folder));
      const nextTodos = [...(notes.todos ?? []), { text: challengeText, done: false }];
      unwrap(
        await commands.worldsNotesSet(instance.id, world.folder, {
          ...notes,
          todos: nextTodos,
        }),
      );
      await refreshRecentWorlds();
      toast.success(t("home.deck.todoAdded"));
    } catch (error) {
      reportError(error, "添加世界待办");
    } finally {
      setAddingTodo(false);
    }
  }, [world, addingTodo, instance.id, challengeText, refreshRecentWorlds, t]);

  if (collapsed) {
    return (
      <button
        type="button"
        aria-expanded={false}
        onClick={() => toggleCollapsed(false)}
        className="lumi-glass-hud inline-flex h-7 cursor-pointer items-center gap-2 rounded-control border border-hero-chip-line/65 px-3 font-medium text-on-hero text-xs transition-[background-color,transform] duration-(--motion-press) ease-out hover:bg-hero-chip-hover active:scale-[0.98]"
      >
        <span
          aria-hidden
          className="size-1.5 rounded-full bg-accent shadow-[0_0_8px_var(--accent)]"
        />
        <span>{t("home.deck.expand")}</span>
        <ChevronUp className="size-3.5 text-on-hero-muted" aria-hidden />
      </button>
    );
  }

  return (
    <aside
      aria-label={t("home.deck.label")}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="lumi-glass-hud relative flex h-[112px] w-[min(440px,100%)] overflow-hidden rounded-panel border border-hero-chip-line/65 text-on-hero shadow-overlay"
    >
      {/* 左侧视觉区 */}
      <div className="relative w-[144px] shrink-0 overflow-hidden bg-hero-chip/80">
        {tab === "news" && (
          <>
            {activeNews?.imageUrl && !failedImages[activeNews.imageUrl] ? (
              <>
                <img
                  src={activeNews.imageUrl}
                  alt=""
                  onError={() => {
                    if (activeNews.imageUrl) markImageFailed(activeNews.imageUrl);
                  }}
                  className="size-full object-cover"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0"
                  style={SCRIM_BG_STYLE}
                />
              </>
            ) : (
              <div className="grid size-full place-items-center" style={COSMIC_BG_STYLE}>
                <div className="grid size-10 place-items-center rounded-panel border border-hero-chip-line/60 bg-hero-chip/70">
                  <Newspaper className="size-5 text-accent" aria-hidden />
                </div>
              </div>
            )}
            {headlines.length >= 2 && (
              <div className="absolute inset-x-0 bottom-2 flex items-center justify-center gap-1.5">
                {headlines.map((entry, idx) => {
                  const active = idx === activeSlideIndex;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      aria-label={t("home.deck.newsSlide", { n: idx + 1 })}
                      onClick={() => setNewsIndex(idx)}
                      className={`h-1.5 cursor-pointer rounded-full transition-[width,background-color] duration-(--motion-press) ${
                        active ? "w-4 bg-accent" : "w-1.5 bg-on-hero/45 hover:bg-on-hero/75"
                      }`}
                    />
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === "spark" && (
          <HoverHint hint={t("weekly.menu")} className="block size-full">
            <button
              type="button"
              aria-label={t("weekly.menu")}
              onClick={() => useAppStore.getState().setWeeklyReportOpen(true)}
              className="flex size-full cursor-pointer flex-col justify-between p-2.5 text-left transition-colors duration-(--motion-press) hover:bg-hero-chip-hover/60"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="lumi-num font-semibold text-on-hero text-xs">{todayLabel}</span>
                <BarChart3 className="size-3.5 text-accent" aria-hidden />
              </div>
              <div className="flex h-8 items-end gap-1">
                {dailyBars.map((day) => {
                  const secs = day.seconds ?? 0;
                  const pct =
                    secs > 0 ? Math.max(22, Math.round((secs / maxDaySeconds) * 100)) : 14;
                  return (
                    <div key={day.dateLabel} className="flex h-full flex-1 items-end">
                      <span
                        style={{ height: `${pct}%` }}
                        className={`w-full rounded-t-badge transition-[height] duration-(--motion-enter) ${
                          secs > 0 ? "bg-accent" : "bg-hero-chip-line/70"
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
              <span className="lumi-num truncate font-medium text-[11px] text-on-hero-muted">
                {formatWeeklyTotal(weekly?.totalSeconds ?? 0, t)}
              </span>
            </button>
          </HoverHint>
        )}

        {tab === "memo" && (
          <>
            {world?.imageUrl &&
            !world.isVideo &&
            world.imageKind !== "icon" &&
            !failedImages[world.imageUrl] ? (
              <>
                <img
                  src={imageAt(world.imageUrl, 160)}
                  alt=""
                  onError={() => {
                    if (world.imageUrl) markImageFailed(world.imageUrl);
                  }}
                  className="size-full object-cover"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0"
                  style={SCRIM_BG_STYLE}
                />
              </>
            ) : world?.imageKind === "icon" && world.imageUrl && !failedImages[world.imageUrl] ? (
              <div className="grid size-full place-items-center" style={COSMIC_BG_STYLE}>
                <img
                  src={world.imageUrl}
                  alt=""
                  onError={() => {
                    if (world.imageUrl) markImageFailed(world.imageUrl);
                  }}
                  className="size-12 rounded-row shadow-raised ring-1 ring-hero-chip-line/70 [image-rendering:pixelated]"
                />
              </div>
            ) : (
              <div className="grid size-full place-items-center" style={COSMIC_BG_STYLE}>
                <div className="grid size-10 place-items-center rounded-panel border border-hero-chip-line/60 bg-hero-chip/70">
                  <NotebookPen className="size-5 text-accent" aria-hidden />
                </div>
              </div>
            )}
            <span className="lumi-glass-subtle lumi-num absolute bottom-2 left-2 max-w-[128px] truncate rounded-badge border border-hero-chip-line/60 px-2 py-0.5 font-medium text-[11px] text-on-hero">
              {world
                ? t("home.deck.dayBadge", { day: Math.max(1, Math.round(world.day || 1)) })
                : instance.gameVersion}
            </span>
          </>
        )}
      </div>

      {/* 右侧内容区 */}
      <div className="flex min-w-0 flex-1 flex-col px-3.5 py-2">
        <div className="flex items-center justify-between gap-2 border-hero-chip-line/40 border-b">
          <div role="tablist" aria-label={t("home.deck.label")} className="flex items-center gap-3">
            {TABS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.id)}
                  className={`relative cursor-pointer pb-1.5 font-medium text-xs transition-colors duration-(--motion-press) ${
                    active ? "text-on-hero" : "text-on-hero-muted hover:text-on-hero"
                  }`}
                >
                  {t(item.labelKey)}
                  {active && (
                    <motion.span
                      layoutId="home-deck-tab"
                      transition={spring.snap}
                      className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-accent"
                    />
                  )}
                </button>
              );
            })}
          </div>
          <HoverHint hint={t("home.deck.collapse")}>
            <button
              type="button"
              aria-label={t("home.deck.collapse")}
              aria-expanded={true}
              onClick={() => toggleCollapsed(true)}
              className="mb-1 grid size-5 shrink-0 cursor-pointer place-items-center rounded-icon text-on-hero-muted transition-[background-color,color,transform] duration-(--motion-press) hover:bg-hero-chip-hover hover:text-on-hero active:scale-95"
            >
              <ChevronDown className="size-3.5" aria-hidden />
            </button>
          </HoverHint>
        </div>

        <div className="mt-1.5 flex min-h-0 flex-1 flex-col justify-between overflow-hidden">
          {tab === "news" && (
            <>
              {newsLoading && headlines.length === 0 ? (
                <div className="flex flex-col gap-1.5 py-0.5">
                  <span className="h-4 w-full animate-pulse rounded-badge bg-hero-chip/60" />
                  <span className="h-4 w-5/6 animate-pulse rounded-badge bg-hero-chip/45" />
                  <span className="h-4 w-2/3 animate-pulse rounded-badge bg-hero-chip/35" />
                </div>
              ) : headlines.length === 0 ? (
                <p className="my-auto text-on-hero-muted text-xs">{t("home.deck.newsEmpty")}</p>
              ) : (
                <div className="flex flex-col gap-0.5">
                  {headlines.map((entry, idx) => {
                    const active = idx === activeSlideIndex;
                    const safeLink = entry.link?.startsWith("https://") ? entry.link : null;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        disabled={!safeLink}
                        onClick={() => {
                          if (safeLink) void openUrl(safeLink);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-badge px-1.5 py-0.5 text-left transition-colors duration-(--motion-press) ${
                          safeLink ? "cursor-pointer hover:bg-hero-chip-hover/70" : "cursor-default"
                        } ${active ? "bg-hero-chip/75" : ""}`}
                      >
                        <Truncated
                          as="span"
                          text={entry.title}
                          className="min-w-0 flex-1 truncate font-medium text-on-hero text-xs"
                        />
                        <span className="lumi-num shrink-0 text-[11px] text-on-hero-muted">
                          {formatShortDate(entry.date)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === "spark" && (
            <>
              <Truncated
                as="p"
                text={challengeText}
                className="line-clamp-2 font-medium text-on-hero text-xs leading-snug"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="lumi-num min-w-0 truncate text-[11px] text-on-hero-muted">
                  {instanceInsight}
                </span>
                {world && (
                  <button
                    type="button"
                    disabled={addingTodo}
                    onClick={() => void handleAddTodo()}
                    className="inline-flex h-6 shrink-0 cursor-pointer items-center rounded-badge border border-line-accent/60 bg-accent-soft px-2 font-medium text-[11px] text-on-hero transition-[background-color,transform,opacity] duration-(--motion-press) hover:bg-accent/35 active:scale-95 disabled:pointer-events-none disabled:opacity-50"
                  >
                    {t("home.deck.addTodo")}
                  </button>
                )}
              </div>
            </>
          )}

          {tab === "memo" && (
            <>
              {world?.note?.text ? (
                <div className="flex items-start gap-1.5">
                  {world.note.kind === "todo" && (
                    <ListTodo className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden />
                  )}
                  <Truncated
                    as="p"
                    text={world.note.text}
                    className="line-clamp-2 text-on-hero text-xs leading-snug"
                  />
                </div>
              ) : (
                <p className="line-clamp-2 text-on-hero-muted text-xs leading-snug">
                  {t("home.deck.memoEmpty")}
                </p>
              )}
              <div className="flex items-center gap-1.5">
                {world && onOpenNotes && (
                  <button
                    type="button"
                    onClick={onOpenNotes}
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-badge border border-hero-chip-line/65 bg-hero-chip px-2 font-medium text-[11px] text-on-hero transition-[background-color,transform] duration-(--motion-press) hover:bg-hero-chip-hover active:scale-95"
                  >
                    <NotebookPen className="size-3" aria-hidden />
                    <span>{t("home.deck.openNotes")}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => useAppStore.getState().setWeeklyReportOpen(true)}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-badge border border-hero-chip-line/50 bg-hero-chip/65 px-2 font-medium text-[11px] text-on-hero-muted transition-[background-color,color,transform] duration-(--motion-press) hover:bg-hero-chip-hover hover:text-on-hero active:scale-95"
                >
                  <BarChart3 className="size-3" aria-hidden />
                  <span>{t("weekly.menu")}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
