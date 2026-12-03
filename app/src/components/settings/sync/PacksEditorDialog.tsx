import { FolderOpen, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { unwrap } from "@/lib/api";
import { commands, type SharedPackEntry } from "@/lib/bindings";
import { formatSize } from "@/lib/format";
import { reportError } from "@/lib/report";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { IconButton } from "../../ui/IconButton";
import { LightSpinner } from "../../ui/LightSpinner";
import { Tag } from "../../ui/Tag";

export function SharedPacksEditorDialog({
  kind,
  onClose,
  onChanged,
}: {
  kind: "resourcePacks" | "shaderPacks" | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [packs, setPacks] = useState<SharedPackEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyName, setBusyName] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!kind) return;
    setLoading(true);
    try {
      setPacks(unwrap(await commands.syncSharedPacksList(kind)));
    } catch (error) {
      reportError(error, "读取共享包列表");
    } finally {
      setLoading(false);
    }
  }, [kind]);

  useEffect(() => {
    if (kind) void load();
  }, [kind, load]);

  const openFolder = async () => {
    if (!kind) return;
    try {
      unwrap(await commands.syncOpenSharedFolder(kind));
    } catch (error) {
      reportError(error, "打开共享文件夹");
    }
  };

  const handleRemove = async (packName: string) => {
    if (!kind) return;
    setBusyName(packName);
    try {
      const next = unwrap(await commands.syncSharedPacksRemove(kind, packName));
      setPacks(next);
      toast.success(t("settings.syncPage.packsEditor.removed", { name: packName }));
      onChanged();
    } catch (error) {
      reportError(error, "移除共享包");
    } finally {
      setBusyName(null);
    }
  };

  const title =
    kind === "shaderPacks"
      ? t("settings.syncPage.packsEditor.titleShader")
      : t("settings.syncPage.packsEditor.titleResource");

  return (
    <Dialog
      open={kind !== null}
      onClose={onClose}
      title={title}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={() => void openFolder()}>
            <FolderOpen className="size-4" aria-hidden />
            {t("settings.syncPage.openFolder")}
          </Button>
          <Button variant="primary" onClick={onClose}>
            {t("java.presets.done")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-fg-muted text-xs leading-relaxed">
          {t("settings.syncPage.packsEditor.hint")}
        </p>

        <div className="max-h-72 overflow-y-auto rounded-panel lumi-mat-card">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-fg-muted text-sm">
              <LightSpinner className="size-4" />
              {t("common.loading")}
            </div>
          ) : packs.length === 0 ? (
            <p className="px-4 py-8 text-center text-fg-muted text-sm">
              {t("settings.syncPage.packsEditor.empty")}
            </p>
          ) : (
            <div className="divide-y divide-line">
              {packs.map((pack) => (
                <div
                  key={pack.name}
                  className="flex items-center justify-between gap-3 px-4 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium text-sm">{pack.name}</span>
                    {pack.isDir && <Tag>{t("settings.syncPage.packsEditor.folderTag")}</Tag>}
                    {pack.bytes !== null && (
                      <span className="shrink-0 text-fg-muted text-xs tabular-nums">
                        {formatSize(pack.bytes)}
                      </span>
                    )}
                  </div>
                  <IconButton
                    label={`${pack.name} · ${t("settings.syncPage.packsEditor.remove")}`}
                    variant="ghost"
                    disabled={busyName === pack.name}
                    onClick={() => void handleRemove(pack.name)}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}

/** 共享命令记录（command_history.txt）可视化管理弹窗 */
