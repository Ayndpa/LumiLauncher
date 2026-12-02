import { BookmarkPlus, Check, GitCompareArrows, Layers, Play, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { TextInput } from "@/components/ui/Field";
import { LightSpinner } from "@/components/ui/LightSpinner";
import { Notice } from "@/components/ui/Notice";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";
import { Tag } from "@/components/ui/Tag";
import { unwrap } from "@/lib/api";
import {
  commands,
  type InstanceSummary,
  type ModDiffKind,
  type ModDiffReport,
  type ModPreset,
} from "@/lib/bindings";
import { reportError } from "@/lib/report";

type DoctorTab = "diff" | "presets";

const DIFF_TONE: Record<ModDiffKind, "success" | "warning" | "accent" | "danger"> = {
  matched: "success",
  versionDiff: "warning",
  onlyLeft: "accent",
  onlyRight: "danger",
};

export function LabServerDoctor({
  instance,
  instances,
}: {
  instance: InstanceSummary;
  instances: InstanceSummary[];
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<DoctorTab>("diff");

  // 比对状态
  const peerCandidates = useMemo(
    () => instances.filter((item) => item.id !== instance.id),
    [instances, instance.id],
  );
  const [rightId, setRightId] = useState<string>(peerCandidates[0]?.id ?? "");
  const [diffReport, setDiffReport] = useState<ModDiffReport | null>(null);
  const [diffOnly, setDiffOnly] = useState(true);
  const [diffLoading, setDiffLoading] = useState(false);

  // 场景预设状态
  const [presets, setPresets] = useState<ModPreset[]>([]);
  const [presetsLoading, setPresetsLoading] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [presetDesc, setPresetDesc] = useState("");
  const [presetBusy, setPresetBusy] = useState(false);

  useEffect(() => {
    if (!peerCandidates.some((item) => item.id === rightId)) {
      setRightId(peerCandidates[0]?.id ?? "");
    }
    setDiffReport(null);
  }, [peerCandidates, rightId]);

  const loadPresets = useCallback(async () => {
    setPresetsLoading(true);
    try {
      const list = unwrap(await commands.labPresetsList(instance.id));
      setPresets(list);
    } catch (error) {
      reportError(error, t("lab.serverDoctor.presetsTab"));
    } finally {
      setPresetsLoading(false);
    }
  }, [instance.id, t]);

  useEffect(() => {
    void loadPresets();
  }, [loadPresets]);

  const handleCompare = async () => {
    if (!rightId) return;
    setDiffLoading(true);
    try {
      const report = unwrap(await commands.labModDiff(instance.id, rightId));
      setDiffReport(report);
    } catch (error) {
      reportError(error, t("lab.serverDoctor.compareBtn"));
    } finally {
      setDiffLoading(false);
    }
  };

  const handleSavePreset = async () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    setPresetBusy(true);
    try {
      const saved = unwrap(await commands.labPresetsSave(instance.id, trimmed, presetDesc.trim()));
      setPresets((prev) => [...prev, saved]);
      setPresetName("");
      setPresetDesc("");
      toast.success(t("lab.serverDoctor.presetSaved", { name: saved.name }));
    } catch (error) {
      reportError(error, t("lab.serverDoctor.savePresetBtn"));
    } finally {
      setPresetBusy(false);
    }
  };

  const handleApplyPreset = async (preset: ModPreset) => {
    setPresetBusy(true);
    try {
      const result = unwrap(await commands.labPresetsApply(instance.id, preset.id));
      toast.success(
        t("lab.serverDoctor.presetApplied", {
          name: preset.name,
          enabled: result.enabledCount,
          disabled: result.disabledCount,
        }),
      );
    } catch (error) {
      reportError(error, t("lab.serverDoctor.applyBtn"));
    } finally {
      setPresetBusy(false);
    }
  };

  const handleDeletePreset = async (preset: ModPreset) => {
    setPresetBusy(true);
    try {
      unwrap(await commands.labPresetsDelete(instance.id, preset.id));
      setPresets((prev) => prev.filter((item) => item.id !== preset.id));
      toast.success(t("lab.serverDoctor.presetDeleted", { name: preset.name }));
    } catch (error) {
      reportError(error, t("lab.serverDoctor.deleteBtn"));
    } finally {
      setPresetBusy(false);
    }
  };

  const visibleEntries = useMemo(() => {
    if (!diffReport) return [];
    return diffOnly
      ? diffReport.entries.filter((entry) => entry.kind !== "matched")
      : diffReport.entries;
  }, [diffReport, diffOnly]);

  const peerOptions = useMemo(
    () =>
      peerCandidates.map((item) => ({
        value: item.id,
        label: `${item.name} (${item.gameVersion})`,
      })),
    [peerCandidates],
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={tab}
          onChange={setTab}
          label={t("lab.tools.server-doctor.title")}
          options={[
            {
              value: "diff",
              label: t("lab.serverDoctor.diffTab"),
              icon: <GitCompareArrows className="size-4" aria-hidden />,
            },
            {
              value: "presets",
              label: t("lab.serverDoctor.presetsTab"),
              icon: <Layers className="size-4" aria-hidden />,
            },
          ]}
        />
      </div>

      {tab === "diff" ? (
        <div className="flex flex-col gap-4">
          <div className="lumi-mat-panel flex flex-wrap items-end gap-3 rounded-panel p-5">
            <div className="flex min-w-44 flex-1 flex-col gap-1.5">
              <span className="text-fg-muted text-xs">{t("lab.serverDoctor.leftInstance")}</span>
              <div className="lumi-mat-well flex h-9 items-center rounded-pill px-4 text-fg text-sm">
                <span className="truncate">{instance.name}</span>
              </div>
            </div>

            <div className="flex min-w-52 flex-1 flex-col gap-1.5">
              <span className="text-fg-muted text-xs">{t("lab.serverDoctor.rightInstance")}</span>
              <Select
                value={rightId}
                options={peerOptions}
                onChange={setRightId}
                label={t("lab.serverDoctor.rightInstance")}
                placeholder={t("lab.serverDoctor.noPeerInstance")}
                disabled={peerOptions.length === 0}
              />
            </div>

            <Button
              variant="primary"
              disabled={!rightId || diffLoading}
              onClick={() => void handleCompare()}
            >
              {diffLoading ? (
                <LightSpinner className="size-4" />
              ) : (
                <GitCompareArrows className="size-4" aria-hidden />
              )}
              <span>{t("lab.serverDoctor.compareBtn")}</span>
            </Button>
          </div>

          {peerOptions.length === 0 && (
            <Notice tone="info" title={t("lab.serverDoctor.needSecondTitle")}>
              {t("lab.serverDoctor.needSecondBody")}
            </Notice>
          )}

          {diffReport && (
            <section className="lumi-mat-panel flex flex-col gap-4 rounded-panel p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Tag tone="success">
                    {t("lab.serverDoctor.statMatched", { count: diffReport.matched })}
                  </Tag>
                  <Tag tone="warning">
                    {t("lab.serverDoctor.statVersionDiff", { count: diffReport.versionDiff })}
                  </Tag>
                  <Tag tone="accent">
                    {t("lab.serverDoctor.statOnlyLeft", { count: diffReport.onlyLeft })}
                  </Tag>
                  <Tag tone="danger">
                    {t("lab.serverDoctor.statOnlyRight", { count: diffReport.onlyRight })}
                  </Tag>
                </div>

                <Button variant="ghost" size="sm" onClick={() => setDiffOnly((v) => !v)}>
                  <Check
                    className={`size-4 ${diffOnly ? "opacity-100" : "opacity-35"}`}
                    aria-hidden
                  />
                  <span>{t("lab.serverDoctor.onlyDiffToggle")}</span>
                </Button>
              </div>

              {visibleEntries.length === 0 ? (
                <Notice tone="success" title={t("lab.serverDoctor.allMatchedTitle")}>
                  {t("lab.serverDoctor.allMatchedBody")}
                </Notice>
              ) : (
                <ul className="flex max-h-96 flex-col gap-2 overflow-y-auto pr-1">
                  {visibleEntries.map((entry) => (
                    <li
                      key={entry.key}
                      className="lumi-mat-well grid grid-cols-1 items-center gap-2 rounded-row px-3.5 py-2.5 text-xs md:grid-cols-12"
                    >
                      <div className="flex items-center gap-2 md:col-span-3">
                        <Tag tone={DIFF_TONE[entry.kind]}>
                          {t(`lab.serverDoctor.kind.${entry.kind}`)}
                        </Tag>
                        <span className="truncate font-medium text-fg">{entry.key}</span>
                      </div>
                      <div className="truncate font-mono text-fg-muted md:col-span-4">
                        {entry.leftFile ?? "—"}
                      </div>
                      <div className="truncate font-mono text-fg-muted md:col-span-5">
                        {entry.rightFile ?? "—"}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="lumi-mat-panel flex flex-col gap-3 rounded-panel p-5">
            <SectionTitle title={t("lab.serverDoctor.newPresetTitle")} />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
              <div className="md:col-span-4">
                <TextInput
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder={t("lab.serverDoctor.presetNamePlaceholder")}
                  aria-label={t("lab.serverDoctor.presetNamePlaceholder")}
                />
              </div>
              <div className="md:col-span-5">
                <TextInput
                  value={presetDesc}
                  onChange={(e) => setPresetDesc(e.target.value)}
                  placeholder={t("lab.serverDoctor.presetDescPlaceholder")}
                  aria-label={t("lab.serverDoctor.presetDescPlaceholder")}
                />
              </div>
              <div className="flex items-center md:col-span-3">
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!presetName.trim() || presetBusy}
                  onClick={() => void handleSavePreset()}
                >
                  <BookmarkPlus className="size-4" aria-hidden />
                  <span>{t("lab.serverDoctor.savePresetBtn")}</span>
                </Button>
              </div>
            </div>
          </div>

          <section className="flex flex-col gap-3">
            <SectionTitle title={t("lab.serverDoctor.savedPresetsTitle")} count={presets.length} />

            {presetsLoading ? (
              <div className="lumi-mat-panel flex items-center justify-center gap-2 rounded-panel py-12 text-fg-muted text-sm">
                <LightSpinner className="size-4 text-accent-text" />
                <span>{t("common.loading")}</span>
              </div>
            ) : presets.length === 0 ? (
              <EmptyState
                icon={Layers}
                title={t("lab.serverDoctor.noPresetsTitle")}
                hint={t("lab.serverDoctor.noPresetsHint")}
              />
            ) : (
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {presets.map((preset) => (
                  <li
                    key={preset.id}
                    className="lumi-mat-card flex flex-col justify-between gap-3 rounded-panel p-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="truncate font-semibold text-sm text-fg">{preset.name}</h3>
                        <Tag tone="neutral">
                          {t("lab.serverDoctor.presetModCount", {
                            count: preset.enabledFiles.length,
                          })}
                        </Tag>
                      </div>
                      {preset.description && (
                        <p className="mt-1 text-fg-muted text-xs">{preset.description}</p>
                      )}
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={presetBusy}
                        onClick={() => void handleDeletePreset(preset)}
                      >
                        <Trash2 className="size-4" aria-hidden />
                        <span>{t("lab.serverDoctor.deleteBtn")}</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={presetBusy}
                        onClick={() => void handleApplyPreset(preset)}
                      >
                        <Play className="size-4" aria-hidden />
                        <span>{t("lab.serverDoctor.applyBtn")}</span>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
