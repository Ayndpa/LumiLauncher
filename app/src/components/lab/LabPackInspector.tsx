import { Layers, RefreshCw, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { LightSpinner } from "@/components/ui/LightSpinner";
import { Notice, type NoticeTone } from "@/components/ui/Notice";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { Tag } from "@/components/ui/Tag";
import { unwrap } from "@/lib/api";
import { commands, type InstanceSummary, type PackAuditReport } from "@/lib/bindings";
import { reportError } from "@/lib/report";

function adviceTone(severity: string): NoticeTone {
  if (severity === "danger") return "danger";
  if (severity === "warning") return "warning";
  return "info";
}

function formatStatusTone(status: string): "success" | "warning" | "neutral" {
  if (status === "compatible") return "success";
  if (status === "mismatch") return "warning";
  return "neutral";
}

export function LabPackInspector({ instance }: { instance: InstanceSummary }) {
  const { t } = useTranslation();
  const [report, setReport] = useState<PackAuditReport | null>(null);
  const [loading, setLoading] = useState(true);

  const scan = useCallback(async () => {
    setLoading(true);
    try {
      const data = unwrap(await commands.labPacksAudit(instance.id));
      setReport(data);
    } catch (error) {
      reportError(error, t("lab.tools.packs.title"));
    } finally {
      setLoading(false);
    }
  }, [instance.id, t]);

  useEffect(() => {
    void scan();
  }, [scan]);

  if (loading) {
    return (
      <div className="lumi-mat-panel flex items-center justify-center gap-2.5 rounded-panel py-14 text-fg-muted text-sm">
        <LightSpinner className="size-4 text-accent-text" />
        <span>{t("common.loading")}</span>
      </div>
    );
  }

  if (!report) return null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Tag tone="neutral">
            {t("lab.packs.gameVersionTag", { version: report.gameVersion ?? instance.gameVersion })}
          </Tag>
          {report.expectedPackFormat !== null && (
            <Tag tone="accent">
              {t("lab.packs.expectedFormatTag", { format: report.expectedPackFormat })}
            </Tag>
          )}
          <Tag tone={report.overrideConflicts.length > 0 ? "warning" : "success"}>
            {t("lab.packs.conflictCountTag", { count: report.overrideConflicts.length })}
          </Tag>
        </div>

        <Button variant="ghost" size="sm" onClick={() => void scan()}>
          <RefreshCw className="size-4" aria-hidden />
          <span>{t("lab.packs.rescanBtn")}</span>
        </Button>
      </div>

      {/* 光影渲染链诊断 */}
      {report.shaderAdvice.length > 0 && (
        <div className="flex flex-col gap-2.5">
          {report.shaderAdvice.map((item, idx) => (
            <Notice key={`advice-${idx}`} tone={adviceTone(item.severity)} title={item.title}>
              {item.detail}
            </Notice>
          ))}
        </div>
      )}

      {/* 资源包版本健康与资产统计 */}
      <section className="lumi-mat-panel flex flex-col gap-3 rounded-panel p-5">
        <SectionTitle
          title={t("lab.packs.resourcePacksTitle")}
          count={report.resourcePacks.length}
        />

        {report.resourcePacks.length === 0 ? (
          <EmptyState
            icon={Layers}
            title={t("lab.packs.noResourcePacksTitle")}
            hint={t("lab.packs.noResourcePacksHint")}
          />
        ) : (
          <ul className="flex flex-col gap-2">
            {report.resourcePacks.map((pack) => (
              <li
                key={pack.fileName}
                className="lumi-mat-well flex flex-wrap items-center justify-between gap-3 rounded-row px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium text-fg text-sm">{pack.fileName}</span>
                    <Tag tone={pack.enabled ? "accent" : "neutral"}>
                      {pack.enabled ? t("lab.packs.enabledTag") : t("lab.packs.disabledTag")}
                    </Tag>
                    <Tag tone={formatStatusTone(pack.formatStatus)}>
                      {t(`lab.packs.formatStatus.${pack.formatStatus}`)}
                      {pack.packFormat !== null ? ` (v${pack.packFormat})` : ""}
                    </Tag>
                  </div>
                  {pack.description && (
                    <p className="mt-0.5 truncate text-fg-muted text-xs">{pack.description}</p>
                  )}
                </div>

                <span className="shrink-0 text-fg-muted text-xs">
                  {t("lab.packs.assetCount", { count: pack.assetCount })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 资源包纹理/模型覆盖冲突链 */}
      <section className="lumi-mat-panel flex flex-col gap-3 rounded-panel p-5">
        <SectionTitle
          title={t("lab.packs.overrideConflictsTitle")}
          count={report.overrideConflicts.length}
        />

        {report.overrideConflicts.length === 0 ? (
          <Notice tone="success" title={t("lab.packs.noConflictsTitle")}>
            {t("lab.packs.noConflictsBody")}
          </Notice>
        ) : (
          <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
            {report.overrideConflicts.map((conflict) => (
              <li
                key={conflict.assetPath}
                className="lumi-mat-well flex flex-col gap-1.5 rounded-row px-3.5 py-2.5 text-xs"
              >
                <div className="truncate font-mono text-fg">{conflict.assetPath}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <Tag tone="success">{t("lab.packs.winnerTag", { pack: conflict.winner })}</Tag>
                  <span className="text-fg-muted">
                    {t("lab.packs.shadowedBy", { packs: conflict.shadowed.join(" / ") })}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 光影包清单 */}
      <section className="lumi-mat-panel flex flex-col gap-3 rounded-panel p-5">
        <SectionTitle title={t("lab.packs.shaderPacksTitle")} count={report.shaderPacks.length} />

        {report.shaderPacks.length === 0 ? (
          <EmptyState
            icon={Sparkles}
            title={t("lab.packs.noShaderPacksTitle")}
            hint={t("lab.packs.noShaderPacksHint")}
          />
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {report.shaderPacks.map((shader) => (
              <li
                key={shader.fileName}
                className="lumi-mat-well flex items-center justify-between gap-2 rounded-row px-3.5 py-2.5 text-xs"
              >
                <span className="truncate font-medium text-fg">{shader.fileName}</span>
                <Tag tone="neutral">{t("lab.packs.shaderTag")}</Tag>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
