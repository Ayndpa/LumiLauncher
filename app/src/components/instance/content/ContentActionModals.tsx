import { lazy, Suspense } from "react";
import type {
  InspectingModDeps,
  ModTitleInfo,
  PendingModImpact,
} from "@/components/instance/ModImpactDialog";
import type { ContentItem, InstanceSummary } from "@/lib/bindings";

const HistoryDialog = lazy(() => import("@/components/HistoryDialog"));
const ModImpactDialog = lazy(() => import("@/components/instance/ModImpactDialog"));
const ModDepsDetailDialog = lazy(async () => ({
  default: (await import("@/components/instance/ModImpactDialog")).ModDepsDetailDialog,
}));
const SwitchVersionDialog = lazy(async () => ({
  default: (await import("@/components/instance/SwitchVersionDialog")).SwitchVersionDialog,
}));

/** 实例内容页的懒加载次级弹窗集合（历史记录、依赖详情、影响确认、版本切换） */
export function ContentActionModals({
  instance,
  historyOpen,
  onCloseHistory,
  inspectingDeps,
  onCloseDeps,
  onLocateMod,
  pendingImpact,
  impactBusy,
  onCancelImpact,
  onConfirmImpact,
  switchingItem,
  onCloseSwitch,
  titleByFile,
}: {
  instance: InstanceSummary;
  historyOpen: boolean;
  onCloseHistory: () => void;
  inspectingDeps: InspectingModDeps | null;
  onCloseDeps: () => void;
  onLocateMod: (name: string) => void;
  pendingImpact: PendingModImpact | null;
  impactBusy: boolean;
  onCancelImpact: () => void;
  onConfirmImpact: (orphans: string[]) => void;
  switchingItem: ContentItem | null;
  onCloseSwitch: () => void;
  titleByFile: Record<string, ModTitleInfo>;
}) {
  return (
    <>
      {historyOpen && (
        <Suspense fallback={null}>
          <HistoryDialog instanceId={instance.id} open onClose={onCloseHistory} />
        </Suspense>
      )}
      {inspectingDeps && (
        <Suspense fallback={null}>
          <ModDepsDetailDialog
            inspecting={inspectingDeps}
            titleByFile={titleByFile}
            onClose={onCloseDeps}
            onLocate={onLocateMod}
          />
        </Suspense>
      )}
      {pendingImpact && (
        <Suspense fallback={null}>
          <ModImpactDialog
            pending={pendingImpact}
            titleByFile={titleByFile}
            busy={impactBusy}
            onCancel={onCancelImpact}
            onConfirm={onConfirmImpact}
          />
        </Suspense>
      )}
      {switchingItem && (
        <Suspense fallback={null}>
          <SwitchVersionDialog instance={instance} item={switchingItem} onClose={onCloseSwitch} />
        </Suspense>
      )}
    </>
  );
}
