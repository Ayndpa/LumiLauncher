import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileCode2,
  FileMinus2,
  FilePlus2,
  FileText,
  Image as ImageIcon,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { lazy, Suspense, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  LoaderRef,
  PackDiffItem,
  PackDiffKind,
  PackFileCategory,
  PackUpdatePreview,
} from "@/lib/bindings";
import { LOADER_LABELS } from "@/lib/loaders";
import { playLumiSound } from "@/lib/sound";
import { ActionChip } from "../../ui/ActionChip";
import { TextInput } from "../../ui/Field";
import { HoverHint, Truncated } from "../../ui/HoverCard";
import { Notice } from "../../ui/Notice";
import { Switch } from "../../ui/Switch";
import { Tag } from "../../ui/Tag";

const RichText = lazy(() => import("@/components/discover/RichText"));

export type DiffFilter = "all" | PackDiffKind;

export function formatPackLoader(loader: LoaderRef | null, vanillaLabel: string): string {
  return loader ? `${LOADER_LABELS[loader.kind]} ${loader.version}` : vanillaLabel;
}

function splitPath(path: string): { fileName: string; dirPath: string } {
  const idx = path.lastIndexOf("/");
  if (idx < 0) return { fileName: path, dirPath: "" };
  return { fileName: path.slice(idx + 1), dirPath: path.slice(0, idx + 1) };
}

function CategoryIcon({ category }: { category: PackFileCategory }) {
  const Icon =
    category === "mod"
      ? Package
      : category === "shader"
        ? Sparkles
        : category === "resourcePack"
          ? ImageIcon
          : category === "config"
            ? FileCode2
            : FileText;
  return <Icon className="size-4 shrink-0 text-fg-muted" aria-hidden />;
}

function DiffBadge({ item, overwriteConfigs }: { item: PackDiffItem; overwriteConfigs: boolean }) {
  const { t } = useTranslation();
  const willOverwrite =
    item.kind === "playerModified" &&
    overwriteConfigs &&
    item.hasTarget &&
    item.category === "config";

  const tone =
    item.kind === "removed" || willOverwrite
      ? "text-danger"
      : item.kind === "added" || item.kind === "updated"
        ? "text-accent-text"
        : "text-fg-muted";

  const Icon =
    item.kind === "added"
      ? FilePlus2
      : item.kind === "updated"
        ? RefreshCw
        : item.kind === "removed"
          ? FileMinus2
          : item.kind === "playerAdded"
            ? ShieldCheck
            : FileCode2;

  const label = willOverwrite
    ? t("packUpdate.diff.willOverwrite")
    : t(`packUpdate.diff.${item.kind}`);

  return (
    <span className={`inline-flex shrink-0 items-center gap-1 text-xs ${tone}`}>
      <Icon className="size-4" aria-hidden />
      {label}
    </span>
  );
}

/** 整合包三方比对预览视图（版本头、保护与风险提示、更新日志、筛选搜索、虚拟差异列表与配置覆盖开关） */
export function PackDiffPreview({
  preview,
  vanillaLabel,
  overwriteConfigs,
  onOverwriteConfigsChange,
}: {
  preview: PackUpdatePreview;
  vanillaLabel: string;
  overwriteConfigs: boolean;
  onOverwriteConfigsChange: (next: boolean) => void;
}) {
  const { t } = useTranslation();
  const [previewChangelogOpen, setPreviewChangelogOpen] = useState(false);
  const [filter, setFilter] = useState<DiffFilter>("all");
  const [query, setQuery] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return preview.items.filter((item) => {
      if (filter !== "all" && item.kind !== filter) return false;
      if (q && !item.path.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [preview.items, filter, query]);

  const virtualizer = useVirtualizer({
    count: filteredItems.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 40,
    overscan: 8,
  });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel lumi-mat-well px-3.5 py-2.5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-fg">{preview.packName}</span>
          <span className="text-fg-muted tabular-nums">
            {preview.currentPackVersion ?? preview.currentGameVersion}
          </span>
          <ArrowRight className="size-4 text-fg-muted" aria-hidden />
          <span className="font-semibold text-accent-text tabular-nums">
            {preview.targetPackVersion}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-fg-muted text-xs tabular-nums">
          <span>
            {[
              preview.currentGameVersion,
              formatPackLoader(preview.currentLoader, vanillaLabel),
            ].join(" · ")}
          </span>
          {(preview.mcVersionChanged || preview.loaderChanged) && (
            <>
              <ArrowRight className="size-3" aria-hidden />
              <span className="font-medium text-fg">
                {[
                  preview.targetGameVersion,
                  formatPackLoader(preview.targetLoader, vanillaLabel),
                ].join(" · ")}
              </span>
            </>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <Notice tone="info" icon={ShieldCheck}>
          {preview.playerAddedCount > 0 && preview.playerModifiedCount > 0
            ? t("packUpdate.losslessGuarantee", {
                playerAdded: preview.playerAddedCount,
                playerModified: preview.playerModifiedCount,
              })
            : preview.playerAddedCount > 0
              ? t("packUpdate.losslessGuaranteeAddedOnly", {
                  playerAdded: preview.playerAddedCount,
                })
              : preview.playerModifiedCount > 0
                ? t("packUpdate.losslessGuaranteeModifiedOnly", {
                    playerModified: preview.playerModifiedCount,
                  })
                : t("packUpdate.losslessGuaranteeNone")}
        </Notice>

        {!preview.hasOriginBaseline && (
          <Notice tone="warning">{t("packUpdate.noOriginHint")}</Notice>
        )}

        {preview.isDowngrade && <Notice tone="danger">{t("packUpdate.downgradeWarning")}</Notice>}

        {preview.mcVersionChanged && preview.hasWorlds && !preview.isDowngrade && (
          <Notice tone="warning">{t("packUpdate.worldVersionHint")}</Notice>
        )}

        {preview.manualFiles.length > 0 && (
          <Notice tone="warning">
            {t("packUpdate.manualHint", { n: preview.manualFiles.length })}
          </Notice>
        )}
      </div>

      {preview.changelog && (
        <div className="rounded-panel lumi-mat-card">
          <button
            type="button"
            onClick={() => setPreviewChangelogOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2 font-medium text-fg text-xs transition-colors duration-(--motion-press) hover:bg-surface-hover"
          >
            <span>{t("packUpdate.changelog")}</span>
            {previewChangelogOpen ? (
              <ChevronUp className="size-4 text-fg-muted" aria-hidden />
            ) : (
              <ChevronDown className="size-4 text-fg-muted" aria-hidden />
            )}
          </button>
          {previewChangelogOpen && (
            <div className="max-h-36 overflow-y-auto border-line border-t px-3 py-2 text-xs">
              <Suspense
                fallback={<p className="text-fg-muted">{t("packUpdate.loadingChangelog")}</p>}
              >
                <RichText body={preview.changelog} format={preview.changelogFormat} />
              </Suspense>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="radiogroup"
          aria-label={t("packUpdate.filter.all")}
          className="flex flex-wrap items-center gap-1.5"
        >
          {(
            [
              ["all", preview.items.length],
              ["updated", preview.updatedCount],
              ["added", preview.addedCount],
              ["removed", preview.removedCount],
              ["playerAdded", preview.playerAddedCount],
              ["playerModified", preview.playerModifiedCount],
            ] as [DiffFilter, number][]
          ).map(([key, count]) => {
            if (key !== "all" && count === 0) return null;
            const active = filter === key;
            return (
              <ActionChip
                key={key}
                radio
                selected={active}
                label={t(`packUpdate.filter.${key}`)}
                count={count}
                onClick={() => {
                  if (!active) playLumiSound("tick");
                  setFilter(key);
                }}
              />
            );
          })}
        </div>
        {preview.items.length > 6 && (
          <div className="relative w-48">
            <Search
              className="pointer-events-none absolute inset-y-0 left-2.5 my-auto size-4 text-fg-muted"
              aria-hidden
            />
            <TextInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("packUpdate.searchPlaceholder")}
              className="h-8 pl-8 text-xs"
            />
          </div>
        )}
      </div>

      <div ref={listRef} className="h-52 overflow-y-auto rounded-row lumi-mat-card">
        {filteredItems.length === 0 ? (
          <div className="flex h-full items-center justify-center px-4 text-center text-fg-muted text-sm">
            {preview.items.length === 0 ? t("packUpdate.upToDate") : t("packUpdate.noFilterMatch")}
          </div>
        ) : (
          <div className="relative w-full" style={{ height: `${virtualizer.getTotalSize()}px` }}>
            {virtualizer.getVirtualItems().map((row) => {
              const item = filteredItems[row.index];
              if (!item) return null;
              const { fileName, dirPath } = splitPath(item.path);
              return (
                <div
                  key={item.path}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: `${row.size}px`,
                    transform: `translateY(${row.start}px)`,
                  }}
                  className="flex items-center justify-between gap-3 border-line/50 border-b px-3 text-xs last:border-b-0"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <CategoryIcon category={item.category} />
                    <HoverHint hint={item.path}>
                      <div className="flex min-w-0 items-baseline gap-1.5">
                        <Truncated text={fileName} className="truncate font-medium text-fg" />
                        {dirPath && (
                          <span className="hidden shrink-0 truncate font-mono text-2xs text-fg-muted sm:inline">
                            {dirPath}
                          </span>
                        )}
                      </div>
                    </HoverHint>
                    {item.manual && <Tag>{t("packUpdate.manualTag")}</Tag>}
                  </div>
                  <DiffBadge item={item} overwriteConfigs={overwriteConfigs} />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {preview.playerModifiedCount > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-panel lumi-mat-well px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="font-medium text-fg text-sm">{t("packUpdate.overwriteConfigs")}</p>
            <p className="text-fg-muted text-xs">{t("packUpdate.overwriteConfigsHint")}</p>
          </div>
          <Switch
            checked={overwriteConfigs}
            onChange={onOverwriteConfigsChange}
            label={t("packUpdate.overwriteConfigs")}
          />
        </div>
      )}
    </>
  );
}
