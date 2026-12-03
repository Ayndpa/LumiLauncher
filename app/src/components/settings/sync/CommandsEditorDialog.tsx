import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { unwrap } from "@/lib/api";
import { commands, type InstanceSummary } from "@/lib/bindings";
import { reportError } from "@/lib/report";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { TextInput } from "../../ui/Field";
import { IconButton } from "../../ui/IconButton";
import { LightSpinner } from "../../ui/LightSpinner";
import { ImportPicker } from "./ImportPicker";

export function SharedCommandsEditorDialog({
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
  const [lines, setLines] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [input, setInput] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setLines(unwrap(await commands.syncSharedCommandsGet()));
    } catch (error) {
      reportError(error, "读取共享命令记录");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const persist = async (nextLines: string[]) => {
    setSaving(true);
    try {
      const saved = unwrap(await commands.syncSharedCommandsSet(nextLines));
      setLines(saved);
      toast.success(t("settings.syncPage.commandsEditor.saved"));
      onChanged();
    } catch (error) {
      reportError(error, "保存共享命令记录");
    } finally {
      setSaving(false);
    }
  };

  const handleAdd = () => {
    const trimmed = input.trim();
    if (!trimmed) return;
    setInput("");
    void persist([...lines.filter((item) => item !== trimmed), trimmed]);
  };

  const handleImport = async (instanceId: string) => {
    setImporting(true);
    try {
      unwrap(await commands.syncImportFromInstance(instanceId, false, false, true, false));
      const picked = instances.find((item) => item.id === instanceId);
      toast.success(t("settings.syncPage.importDone", { name: picked?.name ?? instanceId }));
      await load();
      onChanged();
    } catch (error) {
      reportError(error, "从实例导入命令记录");
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("settings.syncPage.commandsEditor.title")}
      wide
      footer={
        <>
          {lines.length > 0 && (
            <Button variant="ghost" disabled={saving} onClick={() => void persist([])}>
              {t("settings.syncPage.commandsEditor.clear")}
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            {t("java.presets.done")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 text-fg-muted text-xs leading-relaxed">
            {t("settings.syncPage.commandsEditor.hint")}
          </p>
          <ImportPicker
            instances={instances}
            busy={importing}
            onImport={(id) => void handleImport(id)}
          />
        </div>

        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            handleAdd();
          }}
        >
          <div className="flex-1">
            <TextInput
              value={input}
              className="font-mono text-xs"
              placeholder={t("settings.syncPage.commandsEditor.placeholder")}
              aria-label={t("settings.syncPage.commandsEditor.placeholder")}
              spellCheck={false}
              onChange={(event) => setInput(event.target.value)}
            />
          </div>
          <Button type="submit" variant="secondary" disabled={saving || !input.trim()}>
            <Plus className="size-4" aria-hidden />
            {t("settings.syncPage.commandsEditor.add")}
          </Button>
        </form>

        <div className="max-h-72 overflow-y-auto rounded-panel lumi-mat-card">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-fg-muted text-sm">
              <LightSpinner className="size-4" />
              {t("common.loading")}
            </div>
          ) : lines.length === 0 ? (
            <p className="px-4 py-8 text-center text-fg-muted text-sm">
              {t("settings.syncPage.commandsEditor.empty")}
            </p>
          ) : (
            <div className="divide-y divide-line">
              {[...lines].reverse().map((cmd) => (
                <div key={cmd} className="flex items-center justify-between gap-3 px-4 py-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{cmd}</span>
                  <IconButton
                    label={`${cmd} · ${t("settings.syncPage.serversEditor.remove")}`}
                    variant="ghost"
                    disabled={saving}
                    onClick={() => void persist(lines.filter((item) => item !== cmd))}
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

/** 共享创造模式物品栏（hotbar.nbt）管理弹窗 */
