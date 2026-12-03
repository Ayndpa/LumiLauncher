import {
  Box,
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  FolderArchive,
  Globe,
  Palette,
  Settings2,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ExportFormat, ExportGroup, ExportItemView } from "@/lib/bindings";
import { formatSize } from "@/lib/format";
import { Checkbox } from "../../ui/Checkbox";
import { Truncated } from "../../ui/HoverCard";
import { Tag } from "../../ui/Tag";

/** 语义层展示顺序（隐私组单独置底为保护卡片） */
export const SEMANTIC_GROUPS: Exclude<ExportGroup, "privacy">[] = [
  "mods",
  "disabledMods",
  "modConfigs",
  "gameOptions",
  "resourcePacks",
  "shaderPacks",
  "worlds",
  "other",
];

export const GROUP_ICON: Record<Exclude<ExportGroup, "privacy">, typeof Box> = {
  mods: Box,
  disabledMods: Box,
  modConfigs: SlidersHorizontal,
  gameOptions: Settings2,
  resourcePacks: Palette,
  shaderPacks: Sparkles,
  worlds: Globe,
  other: FolderArchive,
};

export interface TreeDirNode {
  kind: "dir";
  path: string;
  name: string;
  children: TreeNode[];
  itemKeys: string[];
  totalSize: number;
}

export interface TreeLeafNode {
  kind: "leaf";
  path: string;
  name: string;
  item: ExportItemView;
}

export type TreeNode = TreeDirNode | TreeLeafNode;

export function buildFileTree(items: ExportItemView[]): TreeNode[] {
  interface MutableDir {
    path: string;
    name: string;
    dirs: Map<string, MutableDir>;
    leaves: TreeLeafNode[];
  }

  const root: MutableDir = { path: "", name: "", dirs: new Map(), leaves: [] };

  for (const item of items) {
    const parts = item.key.split("/").filter(Boolean);
    if (parts.length <= 1) {
      root.leaves.push({
        kind: "leaf",
        path: item.key,
        name: item.folder ? `${item.label.replace(/\/$/, "")}/` : item.label,
        item,
      });
      continue;
    }
    let cursor = root;
    let prefix = "";
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i] ?? "";
      prefix = prefix ? `${prefix}/${seg}` : seg;
      let next = cursor.dirs.get(seg);
      if (!next) {
        next = { path: prefix, name: seg, dirs: new Map(), leaves: [] };
        cursor.dirs.set(seg, next);
      }
      cursor = next;
    }
    const leafName = item.folder
      ? `${item.label.replace(/\/$/, "")}/`
      : (parts[parts.length - 1] ?? item.label);
    cursor.leaves.push({
      kind: "leaf",
      path: item.key,
      name: leafName,
      item,
    });
  }

  const finalize = (dir: MutableDir): TreeNode[] => {
    const dirs: TreeDirNode[] = Array.from(dir.dirs.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((child) => {
        const children = finalize(child);
        const itemKeys: string[] = [];
        let totalSize = 0;
        for (const node of children) {
          if (node.kind === "dir") {
            itemKeys.push(...node.itemKeys);
            totalSize += node.totalSize;
          } else {
            itemKeys.push(node.item.key);
            totalSize += node.item.size ?? 0;
          }
        }
        return {
          kind: "dir",
          path: child.path,
          name: child.name,
          children,
          itemKeys,
          totalSize,
        };
      });
    const leaves = [...dir.leaves].sort((a, b) => a.name.localeCompare(b.name));
    return [...dirs, ...leaves];
  };

  return finalize(root);
}

export function isLinkedInFormat(
  item: ExportItemView,
  format: ExportFormat,
  modrinthSet: Set<string>,
  curseforgeSet: Set<string>,
): boolean {
  if (!item.isContentFile || item.disabled) return false;
  if (format === "modrinth") return item.modrinthLinked || modrinthSet.has(item.key);
  if (format === "curseForge") return item.curseforgeLinked || curseforgeSet.has(item.key);
  return false;
}

/** 语义层分组折叠行：三态勾选 + 展开逐项微调 */
export function SemanticGroupRow({
  group,
  items,
  selected,
  format,
  modrinthSet,
  curseforgeSet,
  expanded,
  onToggleExpand,
  onToggleKeys,
}: {
  group: Exclude<ExportGroup, "privacy">;
  items: ExportItemView[];
  selected: Set<string>;
  format: ExportFormat;
  modrinthSet: Set<string>;
  curseforgeSet: Set<string>;
  expanded: boolean;
  onToggleExpand: () => void;
  onToggleKeys: (keys: string[], on: boolean) => void;
}) {
  const { t } = useTranslation();
  const Icon = GROUP_ICON[group];
  const selectedCount = items.reduce((n, item) => n + (selected.has(item.key) ? 1 : 0), 0);
  const all = items.length > 0 && selectedCount === items.length;
  const mixed = selectedCount > 0 && selectedCount < items.length;
  const groupBytes = items.reduce(
    (sum, item) =>
      sum +
      (selected.has(item.key) && !isLinkedInFormat(item, format, modrinthSet, curseforgeSet)
        ? (item.size ?? 0)
        : 0),
    0,
  );
  const title = t(`export.groups.${group}`);

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-surface-hover">
        <Checkbox
          checked={all}
          mixed={mixed}
          label={t("export.selectAll", { title })}
          onChange={(on) =>
            onToggleKeys(
              items.map((i) => i.key),
              on,
            )
          }
        />
        <button
          type="button"
          onClick={onToggleExpand}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <Icon className="h-4 w-4 shrink-0 text-fg-muted" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="font-medium text-fg text-sm">{title}</span>
              <span className="rounded-badge bg-surface-chip px-1.5 py-0.5 text-2xs text-fg-muted tabular-nums">
                {selectedCount}/{items.length}
              </span>
            </div>
            <p className="truncate text-fg-muted text-xs">{t(`export.groups.${group}Hint`)}</p>
          </div>
          <span className="shrink-0 text-fg-muted text-xs tabular-nums">
            {formatSize(groupBytes)}
          </span>
          {expanded ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-fg-muted" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-fg-muted" />
          )}
        </button>
      </div>
      {expanded && (
        <ul className="max-h-44 divide-y divide-line overflow-y-auto border-line border-t bg-mat-well">
          {items.map((item) => {
            const linked = isLinkedInFormat(item, format, modrinthSet, curseforgeSet);
            return (
              <li key={item.key} className="flex items-center gap-2.5 py-1.5 pr-3.5 pl-10 text-xs">
                <Checkbox
                  checked={selected.has(item.key)}
                  label={item.key}
                  onChange={(on) => onToggleKeys([item.key], on)}
                />
                <Truncated className="min-w-0 flex-1 truncate text-fg" text={item.key}>
                  {group === "modConfigs" || group === "other" ? item.key : item.label}
                </Truncated>
                {linked && (
                  <Tag tone="accent">
                    {format === "modrinth" ? t("export.tagModrinth") : t("export.tagCurseForge")}
                  </Tag>
                )}
                {item.disabled && (
                  <span className="shrink-0 rounded-badge bg-surface-chip px-1.5 py-0.5 text-2xs text-fg-muted">
                    {t("export.tagDisabled")}
                  </span>
                )}
                <span className="shrink-0 text-fg-muted tabular-nums">
                  {formatSize(item.size ?? 0)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** 文件树微调层：递归渲染目录与文件节点 */
export function TreeBranch({
  nodes,
  depth,
  selected,
  expandedDirs,
  forceExpand,
  format,
  modrinthSet,
  curseforgeSet,
  onToggleDir,
  onToggleKeys,
}: {
  nodes: TreeNode[];
  depth: number;
  selected: Set<string>;
  expandedDirs: Set<string>;
  forceExpand: boolean;
  format: ExportFormat;
  modrinthSet: Set<string>;
  curseforgeSet: Set<string>;
  onToggleDir: (path: string) => void;
  onToggleKeys: (keys: string[], on: boolean) => void;
}) {
  const { t } = useTranslation();

  return (
    <>
      {nodes.map((node) => {
        if (node.kind === "dir") {
          const selectedCount = node.itemKeys.reduce((n, k) => n + (selected.has(k) ? 1 : 0), 0);
          const all = node.itemKeys.length > 0 && selectedCount === node.itemKeys.length;
          const mixed = selectedCount > 0 && selectedCount < node.itemKeys.length;
          const open = forceExpand || expandedDirs.has(node.path);
          return (
            <div key={`dir:${node.path}`}>
              <div
                className="flex items-center gap-2 py-1.5 pr-3 text-xs transition-colors hover:bg-surface-hover"
                style={{ paddingLeft: `${depth * 16 + 10}px` }}
              >
                <button
                  type="button"
                  onClick={() => onToggleDir(node.path)}
                  aria-label={node.name}
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-pill text-fg-muted hover:bg-hover hover:text-fg"
                >
                  {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                </button>
                <Checkbox
                  checked={all}
                  mixed={mixed}
                  label={node.path}
                  onChange={(on) => onToggleKeys(node.itemKeys, on)}
                />
                <button
                  type="button"
                  onClick={() => onToggleDir(node.path)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                >
                  <Folder className="size-4 shrink-0 text-fg-muted" />
                  <span className="truncate font-medium text-fg">{node.name}/</span>
                  <span className="shrink-0 text-2xs text-fg-muted tabular-nums">
                    {selectedCount}/{node.itemKeys.length}
                  </span>
                </button>
                <span className="shrink-0 text-fg-muted tabular-nums">
                  {formatSize(node.totalSize)}
                </span>
              </div>
              {open && (
                <TreeBranch
                  nodes={node.children}
                  depth={depth + 1}
                  selected={selected}
                  expandedDirs={expandedDirs}
                  forceExpand={forceExpand}
                  format={format}
                  modrinthSet={modrinthSet}
                  curseforgeSet={curseforgeSet}
                  onToggleDir={onToggleDir}
                  onToggleKeys={onToggleKeys}
                />
              )}
            </div>
          );
        }

        const { item } = node;
        const linked = isLinkedInFormat(item, format, modrinthSet, curseforgeSet);
        return (
          <div
            key={`leaf:${item.key}`}
            className="flex items-center gap-2 py-1.5 pr-3 text-xs transition-colors hover:bg-surface-hover"
            style={{ paddingLeft: `${depth * 16 + 34}px` }}
          >
            <Checkbox
              checked={selected.has(item.key)}
              label={item.key}
              onChange={(on) => onToggleKeys([item.key], on)}
            />
            {item.folder ? (
              <Folder className="size-4 shrink-0 text-fg-muted" />
            ) : (
              <FileCode2 className="size-4 shrink-0 text-fg-muted" />
            )}
            <Truncated className="min-w-0 flex-1 truncate text-fg" text={item.key}>
              {node.name}
            </Truncated>
            {linked && (
              <Tag tone="accent">
                {format === "modrinth" ? t("export.tagModrinth") : t("export.tagCurseForge")}
              </Tag>
            )}
            {item.group === "privacy" && (
              <span className="shrink-0 rounded-badge bg-warning-soft px-1.5 py-0.5 text-2xs text-warning">
                {t("export.tagPrivacy")}
              </span>
            )}
            {item.disabled && (
              <span className="shrink-0 rounded-badge bg-surface-chip px-1.5 py-0.5 text-2xs text-fg-muted">
                {t("export.tagDisabled")}
              </span>
            )}
            <span className="shrink-0 text-fg-muted tabular-nums">
              {formatSize(item.size ?? 0)}
            </span>
          </div>
        );
      })}
    </>
  );
}
