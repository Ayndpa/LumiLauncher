import { Keyboard, RefreshCw, Search, Unlink } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { TextInput } from "@/components/ui/Field";
import { LightSpinner } from "@/components/ui/LightSpinner";
import { Notice } from "@/components/ui/Notice";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { Tag } from "@/components/ui/Tag";
import { unwrap } from "@/lib/api";
import { commands, type InstanceSummary, type KeybindReport } from "@/lib/bindings";
import { reportError } from "@/lib/report";

interface KeyCap {
  id: string;
  label: string;
  wide?: boolean;
}

const KEYBOARD_ROWS: KeyCap[][] = [
  [
    { id: "grave.accent", label: "`" },
    { id: "1", label: "1" },
    { id: "2", label: "2" },
    { id: "3", label: "3" },
    { id: "4", label: "4" },
    { id: "5", label: "5" },
    { id: "6", label: "6" },
    { id: "7", label: "7" },
    { id: "8", label: "8" },
    { id: "9", label: "9" },
    { id: "0", label: "0" },
    { id: "minus", label: "-" },
    { id: "equal", label: "=" },
  ],
  [
    { id: "tab", label: "Tab", wide: true },
    { id: "q", label: "Q" },
    { id: "w", label: "W" },
    { id: "e", label: "E" },
    { id: "r", label: "R" },
    { id: "t", label: "T" },
    { id: "y", label: "Y" },
    { id: "u", label: "U" },
    { id: "i", label: "I" },
    { id: "o", label: "O" },
    { id: "p", label: "P" },
    { id: "left.bracket", label: "[" },
    { id: "right.bracket", label: "]" },
  ],
  [
    { id: "a", label: "A" },
    { id: "s", label: "S" },
    { id: "d", label: "D" },
    { id: "f", label: "F" },
    { id: "g", label: "G" },
    { id: "h", label: "H" },
    { id: "j", label: "J" },
    { id: "k", label: "K" },
    { id: "l", label: "L" },
    { id: "semicolon", label: ";" },
    { id: "apostrophe", label: "'" },
  ],
  [
    { id: "left.shift", label: "Shift", wide: true },
    { id: "z", label: "Z" },
    { id: "x", label: "X" },
    { id: "c", label: "C" },
    { id: "v", label: "V" },
    { id: "b", label: "B" },
    { id: "n", label: "N" },
    { id: "m", label: "M" },
    { id: "comma", label: "," },
    { id: "period", label: "." },
    { id: "slash", label: "/" },
  ],
  [
    { id: "left.control", label: "Ctrl", wide: true },
    { id: "left.alt", label: "Alt", wide: true },
    { id: "space", label: "Space", wide: true },
    { id: "right.alt", label: "RAlt", wide: true },
    { id: "right.control", label: "RCtrl", wide: true },
  ],
];

/** 将浏览器 KeyboardEvent.code 转为 Minecraft options.txt 的 `key.keyboard.*` 编码。 */
function domCodeToMcKey(code: string): string | null {
  if (code.startsWith("Key") && code.length === 4) {
    return `key.keyboard.${code.slice(3).toLowerCase()}`;
  }
  if (code.startsWith("Digit") && code.length === 6) {
    return `key.keyboard.${code.slice(5)}`;
  }
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) {
    return `key.keyboard.${code.toLowerCase()}`;
  }
  const map: Record<string, string> = {
    Space: "key.keyboard.space",
    Tab: "key.keyboard.tab",
    Backquote: "key.keyboard.grave.accent",
    Minus: "key.keyboard.minus",
    Equal: "key.keyboard.equal",
    BracketLeft: "key.keyboard.left.bracket",
    BracketRight: "key.keyboard.right.bracket",
    Backslash: "key.keyboard.backslash",
    Semicolon: "key.keyboard.semicolon",
    Quote: "key.keyboard.apostrophe",
    Comma: "key.keyboard.comma",
    Period: "key.keyboard.period",
    Slash: "key.keyboard.slash",
    ShiftLeft: "key.keyboard.left.shift",
    ShiftRight: "key.keyboard.right.shift",
    ControlLeft: "key.keyboard.left.control",
    ControlRight: "key.keyboard.right.control",
    AltLeft: "key.keyboard.left.alt",
    AltRight: "key.keyboard.right.alt",
    Enter: "key.keyboard.enter",
    Backspace: "key.keyboard.backspace",
    Delete: "key.keyboard.delete",
    Insert: "key.keyboard.insert",
    Home: "key.keyboard.home",
    End: "key.keyboard.end",
    PageUp: "key.keyboard.page.up",
    PageDown: "key.keyboard.page.down",
    ArrowUp: "key.keyboard.up",
    ArrowDown: "key.keyboard.down",
    ArrowLeft: "key.keyboard.left",
    ArrowRight: "key.keyboard.right",
  };
  return map[code] ?? null;
}

export function LabKeybindRadar({ instance }: { instance: InstanceSummary }) {
  const { t } = useTranslation();
  const [report, setReport] = useState<KeybindReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selectedKeyId, setSelectedKeyId] = useState<string | null>(null);
  const [onlyConflicts, setOnlyConflicts] = useState(false);
  const [query, setQuery] = useState("");
  const [capturingOptionKey, setCapturingOptionKey] = useState<string | null>(null);

  const scan = useCallback(async () => {
    setLoading(true);
    try {
      const data = unwrap(await commands.labKeybindsScan(instance.id));
      setReport(data);
    } catch (error) {
      reportError(error, t("lab.tools.keybinds.title"));
    } finally {
      setLoading(false);
    }
  }, [instance.id, t]);

  useEffect(() => {
    setSelectedKeyId(null);
    setCapturingOptionKey(null);
    void scan();
  }, [scan]);

  const applyKeybind = useCallback(
    async (optionKey: string, newRawCode: string) => {
      setBusy(true);
      try {
        const next = unwrap(await commands.labKeybindsSet(instance.id, optionKey, newRawCode));
        setReport(next);
        setCapturingOptionKey(null);
        toast.success(t("lab.keybinds.savedToast"));
      } catch (error) {
        reportError(error, t("lab.keybinds.rebindBtn"));
      } finally {
        setBusy(false);
      }
    },
    [instance.id, t],
  );

  // 键盘按键捕获模式
  useEffect(() => {
    if (!capturingOptionKey) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setCapturingOptionKey(null);
        return;
      }
      const mcCode = domCodeToMcKey(event.code);
      if (!mcCode) {
        toast.error(t("lab.keybinds.unsupportedKey"));
        return;
      }
      void applyKeybind(capturingOptionKey, mcCode);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [applyKeybind, capturingOptionKey, t]);

  const keyCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of report?.entries ?? []) {
      if (entry.keyId === "unbound") continue;
      map.set(entry.keyId, (map.get(entry.keyId) ?? 0) + 1);
    }
    return map;
  }, [report]);

  const visibleEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (report?.entries ?? []).filter((entry) => {
      if (selectedKeyId && entry.keyId !== selectedKeyId) return false;
      if (onlyConflicts && !entry.isConflict) return false;
      if (!q) return true;
      return (
        entry.label.toLowerCase().includes(q) ||
        entry.optionKey.toLowerCase().includes(q) ||
        entry.displayKey.toLowerCase().includes(q) ||
        (entry.modSource?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [onlyConflicts, query, report, selectedKeyId]);

  if (loading) {
    return (
      <div className="lumi-mat-panel flex items-center justify-center gap-2.5 rounded-panel py-14 text-fg-muted text-sm">
        <LightSpinner className="size-4 text-accent-text" />
        <span>{t("common.loading")}</span>
      </div>
    );
  }

  if (!report || !report.hasOptionsFile) {
    return (
      <EmptyState
        icon={Keyboard}
        title={t("lab.keybinds.noOptionsTitle")}
        hint={t("lab.keybinds.noOptionsHint")}
        action={
          <Button variant="secondary" onClick={() => void scan()}>
            <RefreshCw className="size-4" aria-hidden />
            <span>{t("lab.keybinds.rescanBtn")}</span>
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* 汇总统计条 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Tag tone="neutral">{t("lab.keybinds.statTotal", { count: report.totalBindings })}</Tag>
          <Tag tone={report.conflictKeys > 0 ? "danger" : "success"}>
            {t("lab.keybinds.statConflicts", {
              keys: report.conflictKeys,
              entries: report.conflictEntries,
            })}
          </Tag>
        </div>

        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void scan()}>
          <RefreshCw className="size-4" aria-hidden />
          <span>{t("lab.keybinds.rescanBtn")}</span>
        </Button>
      </div>

      {capturingOptionKey && (
        <Notice tone="info" title={t("lab.keybinds.capturingTitle")}>
          {t("lab.keybinds.capturingHint")}
        </Notice>
      )}

      {/* 交互式键位热图 */}
      <section className="lumi-mat-panel flex flex-col gap-3 rounded-panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionTitle title={t("lab.keybinds.heatmapTitle")} />
          {selectedKeyId && (
            <Button variant="ghost" size="sm" onClick={() => setSelectedKeyId(null)}>
              {t("lab.keybinds.clearKeyFilter")}
            </Button>
          )}
        </div>

        <div className="flex flex-col gap-1.5 overflow-x-auto pb-1">
          {KEYBOARD_ROWS.map((row, rIdx) => (
            <div key={`row-${rIdx}`} className="flex items-center gap-1.5">
              {row.map((cap) => {
                const count = keyCounts.get(cap.id) ?? 0;
                const active = selectedKeyId === cap.id;
                const toneClass =
                  count > 1
                    ? "bg-danger-soft text-danger border-danger/45"
                    : count === 1
                      ? "bg-surface-chip text-fg border-line-strong"
                      : "bg-surface-chip text-fg-muted border-line-subtle";
                return (
                  <button
                    key={cap.id}
                    type="button"
                    aria-pressed={active}
                    data-selected={active || undefined}
                    onClick={() => setSelectedKeyId((prev) => (prev === cap.id ? null : cap.id))}
                    className={`lumi-choice lumi-press relative flex h-10 flex-col items-center justify-center rounded-row border px-2 text-xs font-medium transition-[background-color,border-color,color,scale] duration-(--motion-press) ${
                      cap.wide ? "min-w-16 flex-1" : "w-11 shrink-0"
                    } ${toneClass}`}
                  >
                    <span>{cap.label}</span>
                    {count > 1 && <span className="text-2xs leading-none">{count}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </section>

      {/* 键位明细与一键改键 */}
      <section className="lumi-mat-panel flex flex-col gap-3 rounded-panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-52 flex-1 max-w-sm">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-fg-muted"
              aria-hidden
            />
            <TextInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("lab.keybinds.searchPlaceholder")}
              aria-label={t("lab.keybinds.searchPlaceholder")}
              className="pl-10"
            />
          </div>

          <Button
            variant={onlyConflicts ? "primary" : "secondary"}
            size="sm"
            onClick={() => setOnlyConflicts((v) => !v)}
          >
            {t("lab.keybinds.onlyConflictsBtn")}
          </Button>
        </div>

        <ul className="flex max-h-96 flex-col gap-2 overflow-y-auto pr-1">
          {visibleEntries.map((entry) => {
            const isCapturing = capturingOptionKey === entry.optionKey;
            return (
              <li
                key={entry.optionKey}
                className="lumi-mat-well flex flex-wrap items-center justify-between gap-3 rounded-row px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium text-fg text-sm">{entry.label}</span>
                    {entry.modSource && <Tag tone="neutral">{entry.modSource}</Tag>}
                    {entry.isConflict && (
                      <Tag tone="danger">
                        {t("lab.keybinds.conflictBadge", { count: entry.conflictCount })}
                      </Tag>
                    )}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-fg-muted text-2xs">
                    {entry.optionKey}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Tag tone={entry.isConflict ? "danger" : "accent"}>{entry.displayKey}</Tag>
                  <Button
                    variant={isCapturing ? "primary" : "outline"}
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      setCapturingOptionKey((prev) =>
                        prev === entry.optionKey ? null : entry.optionKey,
                      )
                    }
                  >
                    {isCapturing ? t("lab.keybinds.pressAnyKey") : t("lab.keybinds.rebindBtn")}
                  </Button>
                  {entry.keyId !== "unbound" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => void applyKeybind(entry.optionKey, "key.keyboard.unknown")}
                    >
                      <Unlink className="size-4" aria-hidden />
                      <span>{t("lab.keybinds.unbindBtn")}</span>
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
