import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { unwrap } from "@/lib/api";
import {
  commands,
  type GameVersionCategory,
  type GameVersionEntry,
  type LinkedRootView,
  type LoaderKind,
  type LoaderVersion,
  type LooseFolderView,
} from "@/lib/bindings";
import { fallbackLoaderChoice, isLoaderCompatible, LOADER_LABELS } from "@/lib/loaders";
import { reportError } from "@/lib/report";
import { useFolderStore } from "@/stores/folders";
import { useGameStore } from "@/stores/game";
import { LoaderBadgeIcon } from "./art/LoaderBadgeIcon";
import { ForeignImportDialog } from "./ForeignImportDialog";
import { ActionChip } from "./ui/ActionChip";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";
import { Field, TextInput } from "./ui/Field";
import { Select } from "./ui/Select";
import { Tag } from "./ui/Tag";

type LoaderChoice = "vanilla" | LoaderKind;

interface CatalogResult {
  key: string;
  versions: LoaderVersion[] | "unsupported" | "error";
}

const CATEGORIES: { id: GameVersionCategory; labelKey: string }[] = [
  { id: "release", labelKey: "create.category.release" },
  { id: "snapshot", labelKey: "create.category.snapshot" },
  { id: "aprilFools", labelKey: "create.category.aprilFools" },
  { id: "ancient", labelKey: "create.category.ancient" },
];

const LOADER_CHOICES: { id: LoaderChoice; labelKey?: string }[] = [
  { id: "vanilla", labelKey: "create.vanilla" },
  { id: "neoforge" },
  { id: "fabric" },
  { id: "forge" },
  { id: "quilt" },
  { id: "legacyfabric" },
  { id: "babric" },
];

function orderCategoryEntries(
  entries: GameVersionEntry[],
  category: GameVersionCategory,
): GameVersionEntry[] {
  const list = entries.filter((entry) => entry.category === category);
  if (category === "release") {
    const idx = list.findIndex((entry) => entry.isLatestRelease);
    if (idx > 0) {
      const latest = list[idx];
      if (latest) return [latest, ...list.slice(0, idx), ...list.slice(idx + 1)];
    }
  } else if (category === "snapshot") {
    const idx = list.findIndex((entry) => entry.isLatestSnapshot);
    if (idx > 0) {
      const latest = list[idx];
      if (latest) return [latest, ...list.slice(0, idx), ...list.slice(idx + 1)];
    }
  }
  return list;
}

/** 「添加 .minecraft 文件夹」：别家的游戏目录（导入窗口里选到的、拖进来的），点一下就挂上 */
function AddGameRootDialog() {
  const { t } = useTranslation();
  const root = useFolderStore((s) => s.gameRoot);
  const close = useFolderStore((s) => s.closeGameRoot);
  const refreshInstances = useGameStore((s) => s.refreshInstances);
  const [busy, setBusy] = useState(false);
  // 关上的动画里内容还要在
  const [shown, setShown] = useState<LinkedRootView | null>(root);
  useEffect(() => {
    if (root) setShown(root);
  }, [root]);

  const add = async () => {
    if (!root) return;
    setBusy(true);
    try {
      const added = unwrap(await commands.linkedRootsAdd(root.id));
      toast.success(t("linked.added", { name: added.name, count: added.versions }));
      const after = useFolderStore.getState().afterAdd;
      close();
      after?.();
      await refreshInstances();
    } catch (error) {
      reportError(error, "挂上别的启动器的目录");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={root !== null}
      onClose={close}
      title={t("linked.confirm.title")}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void add()}>
            {t("linked.confirm.ok")}
          </Button>
        </>
      }
    >
      <p className="text-fg-muted text-sm">{t("linked.confirm.body")}</p>
      {shown && (
        <p className="mt-3 select-text break-all text-fg-muted text-xs">
          {t(`launchers.${shown.launcher}`)} · {t("linked.versions", { count: shown.versions })} ·{" "}
          {shown.path}
        </p>
      )}
    </Dialog>
  );
}

/** 「导入散装文件夹」：含 mods / saves / config 等文件的文件夹，选好游戏版本与加载器后复制为独立新实例 */
function LooseFolderImportDialog() {
  const { t } = useTranslation();
  const folder = useFolderStore((s) => s.looseFolder);
  const close = useFolderStore((s) => s.closeLooseFolder);
  const [shown, setShown] = useState<LooseFolderView | null>(folder);
  const [entries, setEntries] = useState<GameVersionEntry[]>([]);
  const [category, setCategory] = useState<GameVersionCategory>("release");
  const [pickedGameVersion, setPickedGameVersion] = useState<string | null>(null);
  const [loader, setLoader] = useState<LoaderChoice>("vanilla");
  const [catalog, setCatalog] = useState<CatalogResult | null>(null);
  const [picked, setPicked] = useState<{ key: string; version: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!folder) return;
    setShown(folder);
    setName(folder.name);
    setCategory("release");
    setPickedGameVersion(null);
    setPicked(null);
    setCatalog(null);
    // 含模组时默认预选 Fabric（常见轻量加载器），用户可一键切 NeoForge / Forge / 原版
    setLoader(folder.modCount > 0 ? "fabric" : "vanilla");
  }, [folder]);

  useEffect(() => {
    if (!folder || entries.length > 0) return;
    let current = true;
    commands
      .catalogGameVersionEntries()
      .then(unwrap)
      .then((list) => {
        if (current) setEntries(list);
      })
      .catch((error: unknown) => {
        if (current) reportError(error, "读取游戏版本列表");
      });
    return () => {
      current = false;
    };
  }, [folder, entries.length]);

  const visibleEntries = useMemo(
    () => orderCategoryEntries(entries, category),
    [entries, category],
  );
  const gameVersion =
    pickedGameVersion && visibleEntries.some((v) => v.id === pickedGameVersion)
      ? pickedGameVersion
      : (visibleEntries[0]?.id ?? "");
  const effectiveLoader: LoaderChoice = gameVersion
    ? fallbackLoaderChoice(loader, gameVersion)
    : loader;

  const key = `${gameVersion}:${effectiveLoader}:${attempt}`;
  useEffect(() => {
    if (!folder || !gameVersion || effectiveLoader === "vanilla") return;
    let current = true;
    commands
      .catalogLoaderVersions(gameVersion, effectiveLoader)
      .then(unwrap)
      .then((list) => {
        if (current) setCatalog({ key, versions: list ?? "unsupported" });
      })
      .catch((error: unknown) => {
        if (!current) return;
        setCatalog({ key, versions: "error" });
        reportError(error, "读取加载器版本列表");
      });
    return () => {
      current = false;
    };
  }, [folder, gameVersion, effectiveLoader, key]);

  const catalogVersions = catalog?.key === key ? catalog.versions : undefined;
  const loaderVersions = Array.isArray(catalogVersions) ? catalogVersions : undefined;
  const pickedVersion = picked?.key === key ? picked.version : undefined;
  const loaderVersion = loaderVersions?.some((v) => v.version === pickedVersion)
    ? (pickedVersion ?? "")
    : ((loaderVersions?.find((v) => v.stable) ?? loaderVersions?.[0])?.version ?? "");
  const isVanilla = effectiveLoader === "vanilla";
  const canImport =
    !busy &&
    folder !== null &&
    name.trim() !== "" &&
    gameVersion !== "" &&
    (isVanilla || loaderVersion !== "");

  const submit = async () => {
    if (!folder || !canImport) return;
    setBusy(true);
    try {
      unwrap(
        await commands.looseFolderImport(
          folder.id,
          name.trim(),
          gameVersion,
          isVanilla ? null : { kind: effectiveLoader, version: loaderVersion },
        ),
      );
      toast.success(t("looseFolder.started", { name: name.trim() }));
      const after = useFolderStore.getState().afterLoose;
      close();
      after?.();
    } catch (error) {
      reportError(error, "导入散装文件夹");
    } finally {
      setBusy(false);
    }
  };

  const latestLabel = t("create.latestBadge");
  const summaryTags = shown
    ? [
        shown.modCount > 0 ? t("looseFolder.mods", { count: shown.modCount }) : null,
        shown.saveCount > 0 ? t("looseFolder.saves", { count: shown.saveCount }) : null,
        shown.hasConfig ? t("looseFolder.config") : null,
        shown.hasResourcepacks ? t("looseFolder.resourcepacks") : null,
        shown.hasShaderpacks ? t("looseFolder.shaderpacks") : null,
      ].filter((tag): tag is string => tag !== null)
    : [];

  return (
    <Dialog
      open={folder !== null}
      onClose={close}
      title={t("looseFolder.title")}
      wide
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" disabled={!canImport} onClick={() => void submit()}>
            {t("looseFolder.confirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-fg-muted text-sm">{t("looseFolder.body")}</p>
        {shown && (
          <div className="flex flex-col gap-2 rounded-panel lumi-mat-well px-3.5 py-2.5">
            {summaryTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {summaryTags.map((tag) => (
                  <Tag key={tag} tone="accent">
                    {tag}
                  </Tag>
                ))}
              </div>
            )}
            <p className="select-text break-all text-fg-muted text-xs">{shown.path}</p>
          </div>
        )}

        <Field label={t("create.name")}>
          <TextInput
            value={name}
            maxLength={48}
            placeholder={shown?.name ?? ""}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>

        <Field label={t("create.gameVersion")}>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((cat) => (
                <ActionChip
                  key={cat.id}
                  label={t(cat.labelKey)}
                  selected={category === cat.id}
                  onClick={() => {
                    setCategory(cat.id);
                    setPickedGameVersion(null);
                    setPicked(null);
                    setCatalog(null);
                  }}
                />
              ))}
            </div>
            <Select
              label={t("create.gameVersion")}
              value={gameVersion}
              disabled={visibleEntries.length === 0}
              placeholder={t("common.loading")}
              searchable
              searchPlaceholder={t("create.searchVersion")}
              emptySearchText={t("create.noSearchMatch")}
              onChange={(next) => {
                setPickedGameVersion(next);
                setPicked(null);
                setCatalog(null);
                setLoader((prev) => fallbackLoaderChoice(prev, next));
              }}
              options={visibleEntries.map((entry) => ({
                value: entry.id,
                label:
                  entry.isLatestRelease || entry.isLatestSnapshot
                    ? `${entry.id} (${latestLabel})`
                    : entry.id,
              }))}
            />
          </div>
        </Field>

        <Field label={t("create.loader")} hint={t("looseFolder.loaderHint")}>
          <div className="flex flex-wrap gap-1.5">
            {LOADER_CHOICES.map((choice) => {
              const compatible =
                choice.id === "vanilla" ||
                !gameVersion ||
                isLoaderCompatible(choice.id, gameVersion);
              const label =
                choice.id === "vanilla" ? t("create.vanilla") : LOADER_LABELS[choice.id];
              return (
                <ActionChip
                  key={choice.id}
                  label={label}
                  icon={
                    <LoaderBadgeIcon
                      loader={choice.id === "vanilla" ? null : choice.id}
                      className="size-4 shrink-0"
                    />
                  }
                  selected={effectiveLoader === choice.id}
                  disabled={!compatible}
                  onClick={() => {
                    setLoader(choice.id);
                    setPicked(null);
                  }}
                />
              );
            })}
          </div>
        </Field>

        {!isVanilla && (
          <Field label={t("create.loaderVersion", { loader: LOADER_LABELS[effectiveLoader] })}>
            {catalogVersions === "unsupported" ? (
              <p className="text-fg-muted text-xs">{t("create.loaderUnsupported")}</p>
            ) : catalogVersions === "error" ? (
              <div className="flex items-center gap-2 text-fg-muted text-xs">
                <span>{t("create.loaderFailed")}</span>
                <Button size="sm" variant="ghost" onClick={() => setAttempt((a) => a + 1)}>
                  {t("common.retry")}
                </Button>
              </div>
            ) : (
              <Select
                label={t("create.loaderVersion", { loader: LOADER_LABELS[effectiveLoader] })}
                value={loaderVersion}
                disabled={!loaderVersions}
                placeholder={t("common.loading")}
                searchable
                searchPlaceholder={t("create.searchLoaderVersion")}
                emptySearchText={t("create.noSearchMatch")}
                onChange={(version) => setPicked({ key, version })}
                options={(loaderVersions ?? []).map((v) => ({
                  value: v.version,
                  label: v.stable ? v.version : `${v.version} (beta)`,
                }))}
              />
            )}
          </Field>
        )}
      </div>
    </Dialog>
  );
}

/**
 * 别家启动器的文件夹认出来以后弹的窗口，哪里都能叫出来（stores/folders.ts）：
 * 「添加 .minecraft 文件夹」、「从别的启动器导入」与「导入散装文件夹」。
 */
export function FolderDialogs() {
  const foreign = useFolderStore((s) => s.foreign);
  const closeForeign = useFolderStore((s) => s.closeForeign);
  return (
    <>
      <ForeignImportDialog open={foreign !== null} first={foreign ?? []} onClose={closeForeign} />
      <AddGameRootDialog />
      <LooseFolderImportDialog />
    </>
  );
}
