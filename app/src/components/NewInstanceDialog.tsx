import {
  ArrowRightLeft,
  FileDown,
  FolderInput,
  Lightbulb,
  type LucideIcon,
  Search,
  Sparkles,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { unwrap } from "@/lib/api";
import { commands } from "@/lib/bindings";
import { reportError } from "@/lib/report";
import { useFolderStore } from "@/stores/folders";
import type { PackSourceRef } from "./ImportPackDialog";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { TextInput } from "./ui/Field";
import { IconTile } from "./ui/IconTile";

const CreateInstanceDialog = lazy(async () => ({
  default: (await import("./CreateInstanceDialog")).CreateInstanceDialog,
}));
const ImportPackDialog = lazy(async () => ({
  default: (await import("./ImportPackDialog")).ImportPackDialog,
}));

function Choice({
  icon: Icon,
  title,
  hint,
  disabled = false,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="group lumi-press-wide flex cursor-pointer items-start gap-3 rounded-panel lumi-mat-card p-3.5 text-left disabled:cursor-not-allowed disabled:opacity-60"
    >
      <IconTile icon={Icon} />
      <span className="min-w-0">
        <span className="block font-medium">{title}</span>
        <span className="block text-fg-muted text-xs leading-relaxed">{hint}</span>
      </span>
    </button>
  );
}

/**
 * 新建实例的统一入口：
 * - 顶部快捷搜索框直达在线整合包发现页
 * - 四大操作卡：全新创建、导入整合包文件、导入/关联文件夹、扫描本机其他启动器
 * - 底部显式拖放导入小贴士
 */
export function NewInstanceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // 第一次选了才加载后续弹窗，打开过就挂着，保留关闭动画。
  const [creating, setCreating] = useState<boolean | null>(null);
  const [importSource, setImportSource] = useState<PackSourceRef | null | undefined>();
  const [searchQuery, setSearchQuery] = useState("");
  const [pickingFolder, setPickingFolder] = useState(false);
  const openForeign = useFolderStore((s) => s.openForeign);

  const goDiscover = () => {
    const q = searchQuery.trim();
    setSearchQuery("");
    onClose();
    navigate(q ? `/discover?kind=modpack&q=${encodeURIComponent(q)}` : "/discover?kind=modpack");
  };

  const pickFolder = async () => {
    setPickingFolder(true);
    try {
      const found = unwrap(await commands.linkedRootsPick());
      if (found) {
        onClose();
        useFolderStore.getState().show(found);
      }
    } catch (error) {
      reportError(error, "导入或关联文件夹");
    } finally {
      setPickingFolder(false);
    }
  };

  return (
    <>
      <Dialog open={open} onClose={onClose} title={t("newInstance.title")}>
        <div className="flex flex-col gap-3">
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              goDiscover();
            }}
          >
            <div className="relative min-w-0 flex-1">
              <Search
                className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-3 size-4 text-fg-muted"
                aria-hidden
              />
              <TextInput
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t("newInstance.quickSearchPlaceholder")}
                aria-label={t("newInstance.quickSearchPlaceholder")}
                className="pl-9"
              />
            </div>
            <Button type="submit" variant="secondary" size="sm">
              {t("newInstance.quickSearchGo")}
            </Button>
          </form>

          <div className="flex flex-col gap-2">
            <Choice
              icon={Sparkles}
              title={t("newInstance.fresh")}
              hint={t("newInstance.freshHint")}
              onClick={() => {
                onClose();
                setCreating(true);
              }}
            />
            <Choice
              icon={FileDown}
              title={t("newInstance.file")}
              hint={t("newInstance.fileHint")}
              onClick={() => {
                onClose();
                setImportSource({ kind: "file" });
              }}
            />
            <Choice
              icon={FolderInput}
              title={t("newInstance.folder")}
              hint={t("newInstance.folderHint")}
              disabled={pickingFolder}
              onClick={() => void pickFolder()}
            />
            <Choice
              icon={ArrowRightLeft}
              title={t("newInstance.foreign")}
              hint={t("newInstance.foreignHint")}
              onClick={() => {
                onClose();
                openForeign();
              }}
            />
          </div>

          <div className="flex items-start gap-2 rounded-panel lumi-mat-well px-3.5 py-2.5 text-fg-muted text-xs leading-relaxed">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <p>{t("newInstance.dragTip")}</p>
          </div>
        </div>
      </Dialog>
      <Suspense fallback={null}>
        {creating !== null && (
          <CreateInstanceDialog open={creating} onClose={() => setCreating(false)} />
        )}
        {importSource !== undefined && (
          <ImportPackDialog source={importSource} onClose={() => setImportSource(null)} />
        )}
      </Suspense>
    </>
  );
}
