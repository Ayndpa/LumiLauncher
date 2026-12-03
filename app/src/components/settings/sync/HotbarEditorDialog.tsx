import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { unwrap } from "@/lib/api";
import { commands, type InstanceSummary } from "@/lib/bindings";
import { formatSize } from "@/lib/format";
import { reportError } from "@/lib/report";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { ImportPicker } from "./ImportPicker";

export function SharedHotbarEditorDialog({
  open,
  onClose,
  hotbarBytes,
  instances,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  hotbarBytes: number | null;
  instances: InstanceSummary[];
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [importing, setImporting] = useState(false);
  const [clearing, setClearing] = useState(false);

  const handleImport = async (instanceId: string) => {
    setImporting(true);
    try {
      unwrap(await commands.syncImportFromInstance(instanceId, false, false, false, true));
      const picked = instances.find((item) => item.id === instanceId);
      toast.success(t("settings.syncPage.importDone", { name: picked?.name ?? instanceId }));
      onChanged();
    } catch (error) {
      reportError(error, "从实例导入创造模式物品栏");
    } finally {
      setImporting(false);
    }
  };

  const handleClear = async () => {
    setClearing(true);
    try {
      unwrap(await commands.syncSharedHotbarClear());
      toast.success(t("settings.syncPage.hotbarEditor.cleared"));
      onChanged();
    } catch (error) {
      reportError(error, "清空共享创造模式物品栏");
    } finally {
      setClearing(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("settings.syncPage.hotbarEditor.title")}
      footer={
        <>
          {hotbarBytes !== null && (
            <Button variant="ghost" disabled={clearing} onClick={() => void handleClear()}>
              {t("settings.syncPage.hotbarEditor.clear")}
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            {t("java.presets.done")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-fg-muted text-xs leading-relaxed">
          {t("settings.syncPage.hotbarEditor.hint")}
        </p>
        <div className="rounded-panel lumi-mat-card px-4 py-3 text-sm">
          {hotbarBytes !== null
            ? t("settings.syncPage.hotbarEditor.statusSaved", { size: formatSize(hotbarBytes) })
            : t("settings.syncPage.hotbarEditor.statusEmpty")}
        </div>
        <ImportPicker
          instances={instances}
          busy={importing}
          onImport={(id) => void handleImport(id)}
        />
      </div>
    </Dialog>
  );
}
