import { Compass, Layers, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconButton } from "@/components/ui/IconButton";
import { LightSpinner } from "@/components/ui/LightSpinner";
import { Switch } from "@/components/ui/Switch";
import { Tag } from "@/components/ui/Tag";
import { unwrap } from "@/lib/api";
import { commands, type DatapackEntry } from "@/lib/bindings";
import { formatSize } from "@/lib/format";
import { reportError } from "@/lib/report";

export interface DatapacksTarget {
  folder: string;
  name: string;
}

/**
 * 单人世界数据包管理弹窗（懒加载）：列出 `saves/<世界>/datapacks/` 内的压缩包与目录，
 * 支持一键启停、移入系统回收站（外部关联目录只读保护）与跳转发现页频道 8。
 */
export function DatapacksDialog({
  instanceId,
  linked = false,
  world,
  onClose,
}: {
  instanceId: string;
  linked?: boolean;
  world: DatapacksTarget | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [items, setItems] = useState<DatapackEntry[] | null>(null);
  const [busyFile, setBusyFile] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<DatapackEntry | null>(null);

  const load = useCallback(async () => {
    if (!world) return;
    try {
      setItems(unwrap(await commands.worldsDatapacksList(instanceId, world.folder)));
    } catch (error) {
      reportError(error, "读取数据包列表");
      setItems([]);
    }
  }, [instanceId, world]);

  useEffect(() => {
    if (!world) {
      setItems(null);
      setConfirmTarget(null);
      return;
    }
    void load();
  }, [world, load]);

  const toggle = async (entry: DatapackEntry, enabled: boolean) => {
    if (!world || busyFile) return;
    setBusyFile(entry.fileName);
    try {
      unwrap(
        await commands.worldsDatapacksSetEnabled(instanceId, world.folder, entry.fileName, enabled),
      );
      await load();
    } catch (error) {
      reportError(error, "切换数据包状态");
    } finally {
      setBusyFile(null);
    }
  };

  const confirmRemove = async () => {
    if (!world || !confirmTarget || busyFile || linked) return;
    const entry = confirmTarget;
    setBusyFile(entry.fileName);
    try {
      unwrap(await commands.worldsDatapacksRemove(instanceId, world.folder, entry.fileName));
      toast.success(t("datapacks.removed", { name: entry.name }));
      setConfirmTarget(null);
      await load();
    } catch (error) {
      reportError(error, "移除数据包");
    } finally {
      setBusyFile(null);
    }
  };

  const browse = () => {
    if (!world) return;
    const params = new URLSearchParams({
      kind: "datapack",
      from: "instance",
      instance: instanceId,
      world: world.folder,
    });
    onClose();
    navigate(`/discover?${params.toString()}`);
  };

  return (
    <Dialog
      open={world !== null}
      onClose={onClose}
      title={t("datapacks.title", { name: world?.name ?? "" })}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={browse}>
            <Compass className="size-4" aria-hidden />
            {t("datapacks.browse")}
          </Button>
          <Button variant="primary" onClick={onClose}>
            {t("common.close")}
          </Button>
        </>
      }
    >
      {items === null ? (
        <div className="flex h-36 items-center justify-center">
          <LightSpinner className="size-6 text-accent" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={t("datapacks.empty")}
          hint={t("datapacks.emptyHint")}
          action={
            <Button variant="secondary" size="sm" onClick={browse}>
              <Compass className="size-4" aria-hidden />
              {t("datapacks.browse")}
            </Button>
          }
        />
      ) : (
        <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-panel border border-line bg-surface">
          {items.map((entry) => (
            <li key={entry.fileName} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium text-sm">{entry.name}</span>
                  {entry.isDir && <Tag tone="neutral">{t("datapacks.folder")}</Tag>}
                </div>
                <p className="truncate font-mono text-fg-muted text-xs">
                  {entry.fileName}
                  {entry.size != null ? ` · ${formatSize(entry.size)}` : ""}
                </p>
              </div>
              <Switch
                label={entry.name}
                checked={entry.enabled}
                disabled={busyFile === entry.fileName}
                onChange={(checked) => void toggle(entry, checked)}
              />
              {!linked && (
                <IconButton
                  label={t("datapacks.remove")}
                  size="sm"
                  disabled={busyFile === entry.fileName}
                  onClick={() => setConfirmTarget(entry)}
                >
                  <Trash2 className="size-4 text-fg-muted hover:text-danger" aria-hidden />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {linked && items && items.length > 0 && (
        <p className="mt-2.5 text-fg-muted text-xs">{t("datapacks.linkedReadonly")}</p>
      )}
      <Dialog
        open={confirmTarget !== null}
        onClose={() => !busyFile && setConfirmTarget(null)}
        title={t("datapacks.confirmRemoveTitle", { name: confirmTarget?.name ?? "" })}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={busyFile !== null}
              onClick={() => setConfirmTarget(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="danger"
              disabled={busyFile !== null}
              onClick={() => void confirmRemove()}
            >
              {t("datapacks.confirmTrashBtn")}
            </Button>
          </>
        }
      >
        <p className="text-fg-muted text-sm leading-relaxed">
          {t("datapacks.confirmRemoveHint", { file: confirmTarget?.fileName ?? "" })}
        </p>
      </Dialog>
    </Dialog>
  );
}
