import { Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { unwrap } from "@/lib/api";
import {
  type ClaimFolderInfo,
  type CurseForgeKeyStatus,
  commands,
  type DownloadSettings as DownloadConfig,
  type EndpointProbe,
  type TransferMetrics,
} from "@/lib/bindings";
import { logError, reportError } from "@/lib/report";
import { Button } from "../ui/Button";
import { TextInput } from "../ui/Field";
import { Truncated } from "../ui/HoverCard";
import { LightSpinner } from "../ui/LightSpinner";
import { Switch } from "../ui/Switch";
import { Group, Row } from "./parts";

export const CONCURRENCY_CHOICES = ["8", "16", "32", "64"] as const;
export const SEGMENT_CHOICES = ["4", "8", "16", "24", "32"] as const;
export const DISK_WRITER_CHOICES = ["2", "4", "8", "12", "16", "24"] as const;

export function isPublicHttps443Url(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512 || /\s/.test(trimmed)) return false;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password || url.search || url.hash) return false;
  if (url.port && url.port !== "443") return false;
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost")) return false;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const octets = ipv4.slice(1).map((n) => Number.parseInt(n, 10));
    if (octets.some((o) => o > 255)) return false;
    const [a, b] = octets as [number, number, number, number];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    ) {
      return false;
    }
  } else if (host.includes(":")) {
    if (
      host === "::" ||
      host === "::1" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("::ffff:")
    ) {
      return false;
    }
  } else if (
    !host.includes(".") ||
    host.startsWith(".") ||
    host.endsWith(".") ||
    host.includes("..") ||
    host.endsWith(".local") ||
    host.endsWith(".lan") ||
    host.endsWith(".internal") ||
    host.endsWith(".arpa") ||
    host.endsWith(".home.arpa")
  ) {
    return false;
  }
  return true;
}

export const SPEED_PRESETS = [
  { kib: 0, labelKey: "settings.speedUnlimited" },
  { kib: 5 * 1024, label: "5 MB/s" },
  { kib: 10 * 1024, label: "10 MB/s" },
  { kib: 20 * 1024, label: "20 MB/s" },
] as const;

export const ADVANCED_IDS = new Set([
  "concurrency",
  "segments",
  "diskWriters",
  "speedLimit",
  "localReuse",
  "doh",
  "customMirror",
  "curseforgeKey",
]);

export function parsePort(text: string, fallback: number): number {
  const parsed = Number.parseInt(text.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 65535) return fallback;
  return parsed;
}

/** 高级下载区内的 CurseForge API Key 配置行（自托管读取/保存/测试/清空状态） */
export function CurseforgeKeyRow() {
  const { t } = useTranslation();
  const [cfKeyStatus, setCfKeyStatus] = useState<CurseForgeKeyStatus>({
    source: "none",
    inMemoryOnly: false,
  });
  const [cfKeyDraft, setCfKeyDraft] = useState("");
  const [cfKeyBusy, setCfKeyBusy] = useState(false);

  useEffect(() => {
    let active = true;
    commands
      .curseforgeKeyStatus()
      .then((status) => {
        if (active) setCfKeyStatus(status);
      })
      .catch((error: unknown) => logError(error, "读取 CurseForge 密钥状态"));
    return () => {
      active = false;
    };
  }, []);

  const saveCurseforgeKey = async () => {
    const trimmed = cfKeyDraft.trim();
    if (!trimmed) {
      toast.error(t("settings.curseforgeKeyEmpty"));
      return;
    }
    setCfKeyBusy(true);
    try {
      const next = unwrap(await commands.curseforgeKeySet(trimmed));
      setCfKeyStatus(next);
      setCfKeyDraft("");
      toast.success(
        next.inMemoryOnly
          ? t("settings.curseforgeKeyMemoryOnly")
          : t("settings.curseforgeKeySaved"),
      );
    } catch (error) {
      reportError(error, "保存 CurseForge API Key");
    } finally {
      setCfKeyBusy(false);
    }
  };

  const clearCurseforgeKey = async () => {
    if (cfKeyStatus.source !== "custom") return;
    setCfKeyBusy(true);
    try {
      const next = unwrap(await commands.curseforgeKeySet(null));
      setCfKeyStatus(next);
      setCfKeyDraft("");
      toast.success(t("settings.curseforgeKeyCleared"));
    } catch (error) {
      reportError(error, "清空 CurseForge API Key");
    } finally {
      setCfKeyBusy(false);
    }
  };

  const testCurseforgeKey = async () => {
    setCfKeyBusy(true);
    try {
      const ok = unwrap(await commands.curseforgeKeyTest());
      if (ok) toast.success(t("settings.curseforgeKeyTestOk"));
      else toast.error(t("settings.curseforgeKeyTestFail"));
    } catch (error) {
      reportError(error, "测试 CurseForge API Key");
    } finally {
      setCfKeyBusy(false);
    }
  };

  return (
    <div id="setting-row-curseforgeKey">
      <Row
        label={t("settings.curseforgeKey")}
        hint={t("settings.curseforgeKeyHint")}
        control={
          <span className="text-fg-muted text-xs">
            {cfKeyStatus.source === "custom"
              ? cfKeyStatus.inMemoryOnly
                ? t("settings.curseforgeKeyCustomMemory")
                : t("settings.curseforgeKeyCustom")
              : cfKeyStatus.source === "builtIn"
                ? t("settings.curseforgeKeyBuiltIn")
                : t("settings.curseforgeKeyUnset")}
          </span>
        }
      />
      {cfKeyStatus.source === "custom" && cfKeyStatus.inMemoryOnly && (
        <p className="px-4 pb-2 text-warning text-xs">{t("settings.curseforgeKeyMemoryOnly")}</p>
      )}
      <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
        <div className="min-w-52 flex-1">
          <TextInput
            type="password"
            autoComplete="off"
            value={cfKeyDraft}
            onChange={(e) => setCfKeyDraft(e.target.value)}
            placeholder={t("settings.curseforgeKeyPlaceholder")}
            aria-label={t("settings.curseforgeKey")}
            onKeyDown={(e) => {
              if (e.key === "Enter") void saveCurseforgeKey();
            }}
          />
        </div>
        <Button
          variant="secondary"
          size="sm"
          disabled={cfKeyBusy}
          onClick={() => void saveCurseforgeKey()}
        >
          {t("settings.curseforgeKeySave")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={cfKeyBusy || cfKeyStatus.source === "none"}
          onClick={() => void testCurseforgeKey()}
        >
          {t("settings.dohTest")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={cfKeyBusy || cfKeyStatus.source !== "custom"}
          onClick={() => void clearCurseforgeKey()}
        >
          {t("settings.curseforgeKeyClear")}
        </Button>
      </div>
    </div>
  );
}

/** 网络连通性诊断卡片 */
export function NetworkDiagnosticsGroup({
  download,
  runtime,
  probes,
  probesBusy,
  onRunDiagnostics,
}: {
  download: DownloadConfig;
  runtime: TransferMetrics | null;
  probes: EndpointProbe[] | null;
  probesBusy: boolean;
  onRunDiagnostics: () => Promise<void>;
}) {
  const { t } = useTranslation();

  const copyDiagnostics = async () => {
    if (!probes) return;
    const lines = [
      `Proxy: ${download.proxy.mode}${download.proxy.mode === "custom" ? ` (${download.proxy.scheme})` : ""} | DoH: ${download.dohEnabled ? "on" : "off"} | Concurrency: ${download.concurrencyMode}(${download.maxConcurrency}) | Segment: ${download.segmentMode} | Disk: ${runtime?.diskKind ?? "unknown"} (${download.diskWriteMode}:${download.maxDiskWriters})`,
      ...probes.map((probe) => {
        const status = t(`settings.netDiagStatus.${probe.status}`);
        const latency = probe.latencyMs != null ? `${Math.round(probe.latencyMs)} ms` : "-";
        const ver = probe.httpVersion ? ` · ${probe.httpVersion}` : "";
        const extra = probe.httpStatus != null ? `HTTP ${probe.httpStatus}` : (probe.error ?? "");
        return `- ${t(`settings.netDiagEndpoint.${probe.id}`)} (${probe.host}): ${status} · ${latency}${ver}${extra ? ` · ${extra}` : ""}`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast.success(t("settings.netDiagCopied"));
    } catch (error) {
      reportError(error, "复制网络诊断结果");
    }
  };

  return (
    <Group title={t("settings.netDiagGroup")}>
      <div id="setting-row-netdiag">
        <Row
          label={t("settings.netDiagLabel")}
          hint={t("settings.netDiagHint")}
          control={
            <div className="flex items-center gap-2">
              {probes && (
                <Button variant="ghost" onClick={() => void copyDiagnostics()}>
                  <Copy className="size-4" aria-hidden />
                  {t("settings.netDiagCopy")}
                </Button>
              )}
              <Button
                variant="secondary"
                disabled={probesBusy}
                onClick={() => void onRunDiagnostics()}
              >
                {probesBusy && <LightSpinner className="size-4" />}
                {probesBusy ? t("settings.netDiagRunning") : t("settings.netDiagRun")}
              </Button>
            </div>
          }
        />
        {probes && (
          <ul className="flex flex-col gap-1.5 px-4 py-3 text-xs">
            {probes.map((probe) => {
              const dotClass =
                probe.status === "ok"
                  ? "bg-accent"
                  : probe.status === "restricted"
                    ? "bg-warning"
                    : "bg-danger";
              const textClass =
                probe.status === "ok"
                  ? "text-fg"
                  : probe.status === "restricted"
                    ? "text-warning"
                    : "text-danger";
              return (
                <li key={probe.id} className="flex items-center gap-2.5">
                  <span className={`size-2 shrink-0 rounded-badge ${dotClass}`} aria-hidden />
                  <span className="w-36 shrink-0 font-medium text-fg">
                    {t(`settings.netDiagEndpoint.${probe.id}`)}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-fg-muted">
                    {probe.host}
                  </span>
                  <span className={`shrink-0 tabular-nums ${textClass}`}>
                    {t(`settings.netDiagStatus.${probe.status}`)}
                    {probe.latencyMs != null ? ` · ${Math.round(probe.latencyMs)} ms` : ""}
                    {probe.httpVersion ? ` · ${probe.httpVersion}` : ""}
                    {probe.status !== "ok" && probe.httpStatus != null
                      ? ` (${probe.httpStatus})`
                      : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Group>
  );
}

/** 补件认领目录与移动行为配置组 */
export function ClaimFolderGroup({
  moveClaimedFiles,
  onMoveClaimedChange,
}: {
  moveClaimedFiles: boolean;
  onMoveClaimedChange: (next: boolean) => void;
}) {
  const { t } = useTranslation();
  const [folder, setFolder] = useState<ClaimFolderInfo | null>(null);

  useEffect(() => {
    let active = true;
    commands
      .claimFolderInfo()
      .then((view) => {
        if (active) setFolder(view);
      })
      .catch((error: unknown) => logError(error, "读取补件文件夹"));
    return () => {
      active = false;
    };
  }, []);

  const chooseFolder = async () => {
    try {
      const chosen = unwrap(await commands.claimFolderChoose());
      if (chosen) setFolder(chosen);
    } catch (error) {
      reportError(error, "选择补件文件夹");
    }
  };

  const resetFolder = async () => {
    try {
      setFolder(unwrap(await commands.claimFolderReset()));
    } catch (error) {
      reportError(error, "恢复默认补件文件夹");
    }
  };

  return (
    <Group title={t("settings.claimGroup")}>
      <div id="setting-row-claim">
        <Row
          label={t("settings.claimFolder")}
          hint={t("settings.claimFolderHint")}
          control={
            <div className="flex min-w-0 items-center gap-2">
              <Truncated
                text={folder?.path ?? ""}
                className="max-w-52 select-text truncate text-fg-muted text-xs"
              >
                {folder?.custom ? folder.path : t("settings.claimFolderSystem")}
              </Truncated>
              {folder?.custom && (
                <Button variant="ghost" onClick={() => void resetFolder()}>
                  {t("settings.claimFolderReset")}
                </Button>
              )}
              <Button variant="secondary" onClick={() => void chooseFolder()}>
                {t("settings.claimFolderChange")}
              </Button>
            </div>
          }
        />
        <Row
          label={t("settings.moveClaimed")}
          hint={t("settings.moveClaimedHint")}
          control={
            <Switch
              label={t("settings.moveClaimed")}
              checked={moveClaimedFiles}
              onChange={onMoveClaimedChange}
            />
          }
        />
      </div>
    </Group>
  );
}
