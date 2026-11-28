import { Link2, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { useAppStore } from "@/stores/app";

/**
 * `lumi://project/...` 安全深链确认弹窗：
 * 经后端严格白名单解析并限流后，仅展示目标平台与项目编号，由用户主动确认再打开只读详情预览，
 * 绝不在未确认时触发任何下载或启动行为。
 */
export function DeepLinkDialog() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const deepLink = useAppStore((s) => s.deepLink);
  const setDeepLink = useAppStore((s) => s.setDeepLink);

  const openPreview = () => {
    if (!deepLink) return;
    const target = deepLink;
    setDeepLink(null);
    navigate(`/discover/${target.source}/${encodeURIComponent(target.projectId)}`);
  };

  const sourceLabel = deepLink?.source === "curseForge" ? "CurseForge" : "Modrinth";

  return (
    <Dialog
      open={deepLink !== null}
      onClose={() => setDeepLink(null)}
      title={t("deepLink.title")}
      footer={
        <>
          <Button variant="ghost" onClick={() => setDeepLink(null)}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={openPreview}>
            {t("deepLink.openPreview")}
          </Button>
        </>
      }
    >
      {deepLink && (
        <div className="flex flex-col gap-3 text-sm">
          <div className="flex items-start gap-3 rounded-panel border border-line bg-surface-2 p-3">
            <Link2 className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-medium text-fg">
                {sourceLabel} · <span className="font-mono">{deepLink.projectId}</span>
              </p>
              <p className="text-fg-muted text-xs">{t("deepLink.description")}</p>
            </div>
          </div>
          <p className="flex items-center gap-2 text-fg-muted text-xs">
            <ShieldCheck className="size-4 shrink-0 text-accent" aria-hidden />
            <span>{t("deepLink.safetyNote")}</span>
          </p>
        </div>
      )}
    </Dialog>
  );
}
