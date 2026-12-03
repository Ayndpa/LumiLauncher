import { useCallback, useState } from "react";
import { unwrap } from "@/lib/api";
import { type BodyFormat, type ContentSource, commands } from "@/lib/bindings";

export type ChangelogEntry = { body: string; format: BodyFormat } | "loading" | "empty";

export interface VersionChangelogItem {
  id: string;
  changelog?: string | null;
  changelogFormat?: BodyFormat;
}

/**
 * 共享版本更新日志展开 + CurseForge 按需懒拉取 Hook。
 * 用于整合包更新弹窗、模组版本切换弹窗与项目版本列表。
 */
export function useVersionChangelog(
  source: ContentSource | null | undefined,
  projectId: string | null | undefined,
) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [entries, setEntries] = useState<Record<string, ChangelogEntry>>({});

  const reset = useCallback(() => {
    setExpandedId(null);
    setEntries({});
  }, []);

  const toggle = useCallback(
    (item: VersionChangelogItem) => {
      if (expandedId === item.id) {
        setExpandedId(null);
        return;
      }
      setExpandedId(item.id);
      if (item.changelog) {
        setEntries((prev) => ({
          ...prev,
          [item.id]: { body: item.changelog ?? "", format: item.changelogFormat ?? "markdown" },
        }));
        return;
      }
      if (!source || !projectId) {
        setEntries((prev) => ({ ...prev, [item.id]: "empty" }));
        return;
      }
      if (entries[item.id] !== undefined) return;

      setEntries((prev) => ({ ...prev, [item.id]: "loading" }));
      commands
        .discoverVersionChangelog(source, projectId, item.id)
        .then(unwrap)
        .then((body) => {
          const trimmed = body.trim();
          setEntries((prev) => ({
            ...prev,
            [item.id]: trimmed
              ? { body: trimmed, format: item.changelogFormat ?? "html" }
              : "empty",
          }));
        })
        .catch(() => {
          setEntries((prev) => ({ ...prev, [item.id]: "empty" }));
        });
    },
    [entries, expandedId, projectId, source],
  );

  return {
    expandedId,
    setExpandedId,
    entries,
    toggle,
    reset,
  };
}
