import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { InstanceSummary } from "@/lib/bindings";
import { Button } from "../../ui/Button";
import { LightSpinner } from "../../ui/LightSpinner";
import { Select } from "../../ui/Select";

export function ImportPicker({
  instances,
  busy,
  onImport,
}: {
  instances: InstanceSummary[];
  busy: boolean;
  onImport: (instanceId: string) => void;
}) {
  const { t } = useTranslation();
  const [selectedId, setSelectedId] = useState(instances[0]?.id ?? "");

  useEffect(() => {
    if (instances.length > 0 && !instances.some((item) => item.id === selectedId)) {
      setSelectedId(instances[0]?.id ?? "");
    }
  }, [instances, selectedId]);

  if (instances.length === 0) return null;

  return (
    <div className="flex items-center gap-2">
      <div className="w-44">
        <Select
          label={t("settings.syncPage.sourceInstance")}
          value={selectedId}
          onChange={setSelectedId}
          options={instances.map((item) => ({ value: item.id, label: item.name }))}
        />
      </div>
      <Button
        variant="secondary"
        size="sm"
        disabled={busy || !selectedId}
        onClick={() => selectedId && onImport(selectedId)}
      >
        {busy && <LightSpinner className="size-4" />}
        {t("settings.syncPage.importFromInstance")}
      </Button>
    </div>
  );
}

/** 渲染单条目录配置项（滑块 / 开关 / 下拉） */
