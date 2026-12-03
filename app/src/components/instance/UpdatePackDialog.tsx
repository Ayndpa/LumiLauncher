import { ChevronDown, ChevronUp, FolderOpen, RotateCcw, ShieldCheck } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useVersionChangelog } from "@/hooks/useVersionChangelog";
import { unwrap } from "@/lib/api";
import {
  commands,
  type InstanceSummary,
  type PackUpdateChoice,
  type PackVersion,
} from "@/lib/bindings";
import { formatSince } from "@/lib/discover";
import { formatSize } from "@/lib/format";
import { reportError } from "@/lib/report";
import { playLumiSound } from "@/lib/sound";
import { useGameStore } from "@/stores/game";
import { ActionChip } from "../ui/ActionChip";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { LightSpinner } from "../ui/LightSpinner";
import { Notice } from "../ui/Notice";
import { Select } from "../ui/Select";
import { Tag } from "../ui/Tag";
import { PackDiffPreview } from "./packUpdate/PackDiffPreview";

const RichText = lazy(() => import("@/components/discover/RichText"));

/**
 * 整合包一键无损更新弹窗（懒加载，不计入首屏 JS 体积）。
 * 支持两种来源：
 * 1. Modrinth / CurseForge 在线版本列表（含更新日志）直接拉取并做三方比对；
 * 2. 选择本地 `.mrpack` / `.zip` 文件进行无损三方比对更新；
 * 同时在存在回滚记录时提供「一键无损回滚」入口。
 */
export default function UpdatePackDialog({
  instance,
  open,
  onClose,
}: {
  instance: InstanceSummary;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const isOnlineManaged = Boolean(instance.packSource && instance.packProjectId);

  const [versions, setVersions] = useState<PackVersion[] | null>(null);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [mcFilter, setMcFilter] = useState<string>("all");
  const [releaseOnly, setReleaseOnly] = useState(false);
  const [selectedVersionId, setSelectedVersionId] = useState<string>("");
  const changelog = useVersionChangelog(instance.packSource, instance.packProjectId);
  const expandedChangelogId = changelog.expandedId;
  const loadedChangelogs = changelog.entries;

  const [checking, setChecking] = useState(false);
  const [choice, setChoice] = useState<PackUpdateChoice | null>(null);
  const [overwriteConfigs, setOverwriteConfigs] = useState(false);
  const [starting, setStarting] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const [confirmRollback, setConfirmRollback] = useState(false);

  const tokenRef = useRef<string | null>(null);
  const previewGenRef = useRef(0);
  const checkingRef = useRef(false);

  const releaseToken = (token: string | null) => {
    if (!token) return;
    void commands.modpackUpdateDiscard(token);
  };

  const cancelAndDiscardPreview = useCallback(() => {
    const wasChecking = checkingRef.current;
    previewGenRef.current += 1;
    checkingRef.current = false;
    setChecking(false);
    const token = tokenRef.current;
    tokenRef.current = null;
    if (token !== null || wasChecking) {
      void commands.modpackUpdateDiscard(token ?? "");
    }
  }, []);

  useEffect(() => {
    if (!open) {
      cancelAndDiscardPreview();
      return;
    }
    setVersions(null);
    setVersionsError(null);
    setMcFilter("all");
    setReleaseOnly(false);
    setSelectedVersionId("");
    changelog.reset();
    setChecking(false);
    setChoice(null);
    setOverwriteConfigs(false);
    setStarting(false);
    setRollingBack(false);
    setConfirmRollback(false);

    if (!isOnlineManaged) return;

    let cancelled = false;
    commands
      .modpackUpdateVersions(instance.id)
      .then(unwrap)
      .then((list) => {
        if (cancelled) return;
        setVersions(list);
        const preferred =
          list.find((v) => v.recommended && v.id !== instance.packVersionId) ??
          list.find((v) => v.id !== instance.packVersionId) ??
          list[0];
        if (preferred) setSelectedVersionId(preferred.id);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setVersionsError(error instanceof Error ? error.message : t("error.unexpected"));
      });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    instance.id,
    instance.packVersionId,
    isOnlineManaged,
    t,
    cancelAndDiscardPreview,
    changelog.reset,
  ]);

  useEffect(() => {
    tokenRef.current = choice?.token ?? null;
  }, [choice]);

  useEffect(() => {
    return () => {
      cancelAndDiscardPreview();
    };
  }, [cancelAndDiscardPreview]);

  const handleClose = () => {
    cancelAndDiscardPreview();
    onClose();
  };

  const toggleVersionChangelog = (version: PackVersion) => {
    changelog.toggle(version);
  };

  const previewRemote = async () => {
    if (!selectedVersionId || checking) return;
    const gen = ++previewGenRef.current;
    checkingRef.current = true;
    setChecking(true);
    try {
      const result = unwrap(
        await commands.modpackUpdatePreviewRemote(instance.id, selectedVersionId),
      );
      if (previewGenRef.current !== gen) {
        releaseToken(result.token);
        return;
      }
      releaseToken(tokenRef.current);
      setChoice(result);
      setOverwriteConfigs(false);
    } catch (error) {
      if (previewGenRef.current === gen) {
        reportError(error, t("packUpdate.checkFailed"));
      }
    } finally {
      if (previewGenRef.current === gen) {
        checkingRef.current = false;
        setChecking(false);
      }
    }
  };

  const previewLocalFile = async () => {
    if (checking) return;
    const gen = ++previewGenRef.current;
    checkingRef.current = true;
    setChecking(true);
    try {
      const result = unwrap(await commands.modpackUpdatePreviewFile(instance.id));
      if (previewGenRef.current !== gen) {
        if (result) releaseToken(result.token);
        return;
      }
      if (!result) return;
      releaseToken(tokenRef.current);
      setChoice(result);
      setOverwriteConfigs(false);
    } catch (error) {
      if (previewGenRef.current === gen) {
        reportError(error, t("packUpdate.checkFailed"));
      }
    } finally {
      if (previewGenRef.current === gen) {
        checkingRef.current = false;
        setChecking(false);
      }
    }
  };

  const startUpdate = async () => {
    if (!choice || starting) return;
    setStarting(true);
    const token = choice.token;
    try {
      tokenRef.current = null;
      const jobId = unwrap(
        await commands.modpackUpdateStart(token, {
          overwriteModifiedConfigs: overwriteConfigs,
        }),
      );
      useGameStore.getState().showTasksFor(jobId);
      onClose();
    } catch (error) {
      tokenRef.current = token;
      reportError(error, t("packUpdate.failed"));
      setStarting(false);
    }
  };

  const runRollback = async () => {
    if (rollingBack) return;
    setRollingBack(true);
    try {
      const outcome = unwrap(await commands.modpackUpdateRollback(instance.id));
      await useGameStore.getState().refreshInstances();
      void useGameStore.getState().refreshRecentWorlds();
      useGameStore.getState().bumpContent();
      toast.success(t("packUpdate.rollbackDone"), {
        description: t("packUpdate.rollbackDoneDesc", {
          version: outcome.restoredVersion,
          restored: outcome.restoredFiles,
          removed: outcome.removedFiles,
        }),
      });
      handleClose();
    } catch (error) {
      reportError(error, t("packUpdate.rollbackFailed"));
      setRollingBack(false);
    }
  };

  const preview = choice?.preview ?? null;

  const mcVersions = useMemo(() => {
    if (!versions) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const v of versions) {
      for (const gv of v.gameVersions) {
        if (!seen.has(gv)) {
          seen.add(gv);
          out.push(gv);
        }
      }
    }
    return out;
  }, [versions]);

  const hasBetaVersions = useMemo(() => Boolean(versions?.some((v) => !v.release)), [versions]);

  const visibleVersions = useMemo(() => {
    if (!versions) return [];
    return versions.filter((v) => {
      if (releaseOnly && !v.release) return false;
      if (mcFilter !== "all" && !v.gameVersions.includes(mcFilter)) return false;
      return true;
    });
  }, [versions, mcFilter, releaseOnly]);

  const applyVersionFilter = (nextMc: string, nextReleaseOnly: boolean) => {
    setMcFilter(nextMc);
    setReleaseOnly(nextReleaseOnly);
    if (!versions) return;
    const nextList = versions.filter((v) => {
      if (nextReleaseOnly && !v.release) return false;
      if (nextMc !== "all" && !v.gameVersions.includes(nextMc)) return false;
      return true;
    });
    if (nextList.length > 0 && !nextList.some((v) => v.id === selectedVersionId)) {
      const preferred =
        nextList.find((v) => v.release && v.id !== instance.packVersionId) ??
        nextList.find((v) => v.id !== instance.packVersionId) ??
        nextList[0];
      if (preferred) setSelectedVersionId(preferred.id);
    }
  };

  const hasChanges = preview
    ? preview.addedCount > 0 ||
      preview.updatedCount > 0 ||
      preview.removedCount > 0 ||
      preview.mcVersionChanged ||
      preview.loaderChanged ||
      (overwriteConfigs && preview.playerModifiedCount > 0)
    : false;

  const vanillaLabel = t("create.vanilla");

  const dialogFooter = !preview ? (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      {isOnlineManaged ? (
        <Button variant="ghost" onClick={previewLocalFile} disabled={checking}>
          <FolderOpen className="size-4" aria-hidden />
          {t("packUpdate.pickLocal")}
        </Button>
      ) : (
        <span />
      )}
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={handleClose} disabled={checking}>
          {t("common.cancel")}
        </Button>
        {isOnlineManaged && (
          <Button
            variant="primary"
            onClick={previewRemote}
            disabled={!selectedVersionId || checking}
          >
            {checking ? t("packUpdate.checking") : t("packUpdate.compare")}
          </Button>
        )}
      </div>
    </div>
  ) : (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          onClick={() => {
            releaseToken(tokenRef.current);
            tokenRef.current = null;
            setChoice(null);
          }}
          disabled={starting}
        >
          {t("packUpdate.back")}
        </Button>
        {(preview.downloadBytes ?? 0) > 0 && (
          <span className="text-fg-muted text-xs tabular-nums">
            {t("packUpdate.downloadSize", {
              size: formatSize(preview.downloadBytes ?? 0),
            })}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={handleClose} disabled={starting}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" onClick={startUpdate} disabled={starting || !hasChanges}>
          {starting ? t("packUpdate.starting") : t("packUpdate.confirm")}
        </Button>
      </div>
    </div>
  );

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title={t("packUpdate.title", { name: instance.name })}
      footer={dialogFooter}
      wide
    >
      <div className="flex flex-col gap-4">
        {instance.packRollback && !preview && (
          <Notice
            tone="info"
            icon={RotateCcw}
            title={t("packUpdate.rollbackAvailable")}
            action={
              confirmRollback ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirmRollback(false)}
                    disabled={rollingBack}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button size="sm" variant="primary" onClick={runRollback} disabled={rollingBack}>
                    {rollingBack ? t("packUpdate.rollingBack") : t("packUpdate.rollbackConfirm")}
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => setConfirmRollback(true)}>
                  <RotateCcw className="size-4" aria-hidden />
                  {t("packUpdate.rollbackAction")}
                </Button>
              )
            }
          >
            {t("packUpdate.rollbackHint", {
              from: instance.packRollback.fromVersion,
              to: instance.packRollback.toVersion,
            })}
          </Notice>
        )}

        {!preview ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel lumi-mat-well px-3.5 py-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-2 text-fg-muted">
                <span>{t("packUpdate.current")}</span>
                <span className="font-medium text-fg">
                  {instance.pack
                    ? instance.packVersion
                      ? `${instance.pack} · ${instance.packVersion}`
                      : instance.pack
                    : instance.gameVersion}
                </span>
                {instance.packSource && (
                  <Tag>{instance.packSource === "modrinth" ? "Modrinth" : "CurseForge"}</Tag>
                )}
              </div>
              <span className="text-fg-muted text-xs tabular-nums">
                {[instance.gameVersion, instance.loader ?? vanillaLabel].join(" · ")}
              </span>
            </div>

            {isOnlineManaged ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <p className="font-medium text-fg text-sm">{t("packUpdate.chooseVersion")}</p>
                  {versions && (
                    <span className="text-fg-muted text-xs tabular-nums">
                      {t("packUpdate.versionCount", { n: visibleVersions.length })}
                    </span>
                  )}
                </div>

                {versions && versions.length > 0 && (mcVersions.length > 1 || hasBetaVersions) && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {mcVersions.length > 1 ? (
                      <div className="min-w-44 flex-1">
                        <Select
                          label={t("packUpdate.filterMc")}
                          value={mcFilter}
                          disabled={checking}
                          onChange={(next) => applyVersionFilter(next, releaseOnly)}
                          options={[
                            { value: "all", label: t("packUpdate.allMcVersions") },
                            ...mcVersions.map((gv) => ({
                              value: gv,
                              label:
                                gv === instance.gameVersion
                                  ? t("packUpdate.currentMcOption", { version: gv })
                                  : `Minecraft ${gv}`,
                            })),
                          ]}
                        />
                      </div>
                    ) : (
                      <span />
                    )}
                    {hasBetaVersions && (
                      <ActionChip
                        selected={releaseOnly}
                        disabled={checking}
                        label={t("packUpdate.releaseOnly")}
                        onClick={() => {
                          playLumiSound("tick");
                          applyVersionFilter(mcFilter, !releaseOnly);
                        }}
                      />
                    )}
                  </div>
                )}

                {versionsError ? (
                  <Notice
                    tone="danger"
                    action={
                      <Button size="sm" variant="secondary" onClick={previewLocalFile}>
                        <FolderOpen className="size-4" aria-hidden />
                        {t("packUpdate.pickLocal")}
                      </Button>
                    }
                  >
                    {versionsError}
                  </Notice>
                ) : versions === null ? (
                  <div className="flex items-center justify-center gap-2 rounded-row lumi-mat-card py-10 text-fg-muted text-sm">
                    <LightSpinner className="size-4" />
                    <span>{t("packUpdate.loadingVersions")}</span>
                  </div>
                ) : visibleVersions.length === 0 ? (
                  <div className="rounded-row lumi-mat-card px-4 py-6 text-center text-fg-muted text-sm">
                    {versions.length === 0 ? t("import.noVersion") : t("packUpdate.noFilterMatch")}
                  </div>
                ) : (
                  <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-row lumi-mat-card p-2">
                    {visibleVersions.map((v) => {
                      const isCurrent =
                        (instance.packVersionId && v.id === instance.packVersionId) ||
                        (!instance.packVersionId &&
                          instance.packVersion &&
                          v.versionNumber === instance.packVersion);
                      const isSelected = v.id === selectedVersionId;
                      const expanded = expandedChangelogId === v.id;
                      const changelogState = loadedChangelogs[v.id];

                      return (
                        <div
                          key={v.id}
                          data-selected={isSelected || undefined}
                          className="lumi-option rounded-row"
                        >
                          <div className="flex items-center gap-2 px-3 py-2">
                            <button
                              type="button"
                              className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                              onClick={() => setSelectedVersionId(v.id)}
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate font-medium text-sm">
                                    {v.versionNumber}
                                  </span>
                                  {isCurrent && <Tag>{t("packUpdate.currentTag")}</Tag>}
                                  {v.recommended && !isCurrent && (
                                    <Tag>{t("packUpdate.recommendedTag")}</Tag>
                                  )}
                                  {!v.release && <Tag>{t("import.beta")}</Tag>}
                                </div>
                                <p className="mt-0.5 text-fg-muted text-xs tabular-nums">
                                  {[
                                    v.gameVersions.slice(0, 3).join(", "),
                                    v.published ? formatSince(v.published, t) : null,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </p>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => void toggleVersionChangelog(v)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-pill px-2 py-1 text-fg-muted text-xs transition-colors duration-(--motion-press) hover:bg-hover hover:text-fg"
                            >
                              {t("packUpdate.changelog")}
                              {expanded ? (
                                <ChevronUp className="size-4" aria-hidden />
                              ) : (
                                <ChevronDown className="size-4" aria-hidden />
                              )}
                            </button>
                          </div>

                          {expanded && (
                            <div className="border-line/70 border-t px-3 py-2.5 text-xs">
                              {changelogState === "loading" ? (
                                <div className="flex items-center gap-2 text-fg-muted">
                                  <LightSpinner className="size-4" />
                                  <span>{t("packUpdate.loadingChangelog")}</span>
                                </div>
                              ) : changelogState && changelogState !== "empty" ? (
                                <div className="max-h-40 overflow-y-auto">
                                  <Suspense
                                    fallback={
                                      <p className="text-fg-muted">
                                        {t("packUpdate.loadingChangelog")}
                                      </p>
                                    }
                                  >
                                    <RichText
                                      body={changelogState.body}
                                      format={changelogState.format}
                                    />
                                  </Suspense>
                                </div>
                              ) : (
                                <p className="text-fg-muted">{t("packUpdate.noChangelog")}</p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-start gap-3 rounded-panel lumi-mat-well p-4 text-sm">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
                  <div className="space-y-1">
                    <p className="font-medium text-fg">{t("packUpdate.localIntroTitle")}</p>
                    <p className="text-fg-muted text-xs leading-relaxed">
                      {t("packUpdate.localIntroDesc")}
                    </p>
                  </div>
                </div>
                <Button variant="primary" onClick={previewLocalFile} disabled={checking}>
                  <FolderOpen className="size-4" aria-hidden />
                  {checking ? t("packUpdate.checking") : t("packUpdate.pickLocal")}
                </Button>
              </div>
            )}
          </>
        ) : (
          <PackDiffPreview
            preview={preview}
            vanillaLabel={vanillaLabel}
            overwriteConfigs={overwriteConfigs}
            onOverwriteConfigsChange={setOverwriteConfigs}
          />
        )}
      </div>
    </Dialog>
  );
}
