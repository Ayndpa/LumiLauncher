import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { unwrap } from "@/lib/api";
import { commands, type InstanceSummary, type SharedServerEntry } from "@/lib/bindings";
import { reportError } from "@/lib/report";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { TextInput } from "../../ui/Field";
import { IconButton } from "../../ui/IconButton";
import { LightSpinner } from "../../ui/LightSpinner";
import { ImportPicker } from "./ImportPicker";

export function SharedServersEditorDialog({
  open,
  onClose,
  instances,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  instances: InstanceSummary[];
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [servers, setServers] = useState<SharedServerEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setServers(unwrap(await commands.syncSharedServersList()));
    } catch (error) {
      reportError(error, "读取共享服务器列表");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const handleAdd = async () => {
    const trimmedAddr = address.trim();
    if (!trimmedAddr) return;
    setBusy(true);
    try {
      const next = unwrap(
        await commands.syncSharedServersAdd(name.trim() || trimmedAddr, trimmedAddr),
      );
      setServers(next);
      setName("");
      setAddress("");
      toast.success(t("settings.syncPage.serversEditor.added"));
      onChanged();
    } catch (error) {
      reportError(error, "添加共享服务器");
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (targetAddress: string) => {
    setBusy(true);
    try {
      const next = unwrap(await commands.syncSharedServersRemove(targetAddress));
      setServers(next);
      toast.success(t("settings.syncPage.serversEditor.removed"));
      onChanged();
    } catch (error) {
      reportError(error, "移除共享服务器");
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (instanceId: string) => {
    setImporting(true);
    try {
      unwrap(await commands.syncImportFromInstance(instanceId, false, true, false, false));
      const picked = instances.find((item) => item.id === instanceId);
      toast.success(t("settings.syncPage.importDone", { name: picked?.name ?? instanceId }));
      await load();
      onChanged();
    } catch (error) {
      reportError(error, "从实例导入服务器列表");
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("settings.syncPage.serversEditor.title")}
      wide
      footer={
        <Button variant="primary" onClick={onClose}>
          {t("java.presets.done")}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ImportPicker
            instances={instances}
            busy={importing}
            onImport={(id) => void handleImport(id)}
          />
        </div>

        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void handleAdd();
          }}
        >
          <div className="min-w-36 flex-1">
            <TextInput
              value={name}
              placeholder={t("settings.syncPage.serversEditor.namePlaceholder")}
              aria-label={t("settings.syncPage.serversEditor.namePlaceholder")}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="min-w-48 flex-1">
            <TextInput
              value={address}
              className="font-mono text-xs"
              placeholder={t("settings.syncPage.serversEditor.addressPlaceholder")}
              aria-label={t("settings.syncPage.serversEditor.addressPlaceholder")}
              spellCheck={false}
              onChange={(event) => setAddress(event.target.value)}
            />
          </div>
          <Button type="submit" variant="secondary" disabled={busy || !address.trim()}>
            <Plus className="size-4" aria-hidden />
            {t("settings.syncPage.serversEditor.add")}
          </Button>
        </form>

        <div className="max-h-72 overflow-y-auto rounded-panel lumi-mat-card">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-fg-muted text-sm">
              <LightSpinner className="size-4" />
              {t("common.loading")}
            </div>
          ) : servers.length === 0 ? (
            <p className="px-4 py-8 text-center text-fg-muted text-sm">
              {t("settings.syncPage.serversEditor.empty")}
            </p>
          ) : (
            <div className="divide-y divide-line">
              {servers.map((server) => (
                <div
                  key={server.address}
                  className="flex items-center justify-between gap-3 px-4 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-sm">{server.name}</p>
                    <p className="truncate font-mono text-fg-muted text-xs">{server.address}</p>
                  </div>
                  <IconButton
                    label={`${server.name} · ${t("settings.syncPage.serversEditor.remove")}`}
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void handleRemove(server.address)}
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

/** 共享通用资源包 / 通用光影包可视化管理弹窗 */
