import { Download, Images } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { LightSpinner } from "@/components/ui/LightSpinner";
import { Tag } from "@/components/ui/Tag";
import { unwrap } from "@/lib/api";
import { type AlbumEntryView, commands } from "@/lib/bindings";
import { imageAt } from "@/lib/cover";
import { reportError } from "@/lib/report";

export interface WorldAlbumTarget {
  folder: string;
  name: string;
}

function loadImg(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * 世界成长相册与前后对比滑块弹窗（懒加载）：
 * 展示按游戏内天数归档的阶段快照，支持选中两日做 `clip-path` 对比滑动与纯本地 Canvas PNG 导出。
 */
export function WorldAlbumDialog({
  instanceId,
  world,
  onClose,
}: {
  instanceId: string;
  world: WorldAlbumTarget | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [entries, setEntries] = useState<AlbumEntryView[] | null>(null);
  const [beforeIdx, setBeforeIdx] = useState(0);
  const [afterIdx, setAfterIdx] = useState(0);
  const [split, setSplit] = useState(50);
  const [exporting, setExporting] = useState(false);

  const folder = world?.folder;
  useEffect(() => {
    if (!folder) {
      setEntries(null);
      return;
    }
    let cancelled = false;
    commands
      .worldsAlbumList(instanceId, folder)
      .then(unwrap)
      .then((list) => {
        if (cancelled) return;
        setEntries(list);
        setBeforeIdx(0);
        setAfterIdx(Math.max(0, list.length - 1));
        setSplit(50);
      })
      .catch((error: unknown) => {
        if (!cancelled) setEntries([]);
        reportError(error, "读取世界成长相册");
      });
    return () => {
      cancelled = true;
    };
  }, [instanceId, folder]);

  const before = entries?.[beforeIdx] ?? null;
  const after = entries?.[afterIdx] ?? null;

  const exportComparison = async () => {
    if (!world || !before || !after || exporting) return;
    setExporting(true);
    try {
      const [leftImg, rightImg] = await Promise.all([
        loadImg(imageAt(before.url, 1280)),
        loadImg(imageAt(after.url, 1280)),
      ]);
      const canvas = document.createElement("canvas");
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.fillStyle = "#0e1116";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const drawHalf = (img: HTMLImageElement | null, x: number, w: number) => {
        if (!img) return;
        const scale = Math.max(w / img.naturalWidth, canvas.height / img.naturalHeight);
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, 0, w, canvas.height);
        ctx.clip();
        ctx.drawImage(img, x + (w - dw) / 2, (canvas.height - dh) / 2, dw, dh);
        ctx.restore();
      };

      const splitX = Math.round((canvas.width * split) / 100);
      drawHalf(rightImg, 0, canvas.width);
      drawHalf(leftImg, 0, splitX);

      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.fillRect(splitX - 1, 0, 2, canvas.height);

      ctx.fillStyle = "rgba(14,17,22,0.72)";
      ctx.fillRect(24, 24, 340, 56);
      ctx.fillStyle = "#f4f6fa";
      ctx.font = '600 22px "Segoe UI Variable", "Microsoft YaHei UI", system-ui, sans-serif';
      ctx.fillText(world.name, 40, 58);

      const badge = (text: string, x: number) => {
        ctx.fillStyle = "rgba(14,17,22,0.78)";
        ctx.fillRect(x, canvas.height - 64, 150, 40);
        ctx.fillStyle = "#ffffff";
        ctx.font = '600 18px "Segoe UI Variable", "Microsoft YaHei UI", system-ui, sans-serif';
        ctx.fillText(text, x + 16, canvas.height - 38);
      };
      badge(t("album.day", { n: before.day }), 24);
      badge(t("album.day", { n: after.day }), canvas.width - 174);

      const dataUrl = canvas.toDataURL("image/png");
      const saved = unwrap(
        await commands.worldsSaveShareCard(`${world.name}-growth-album.png`, dataUrl),
      );
      if (saved) toast.success(t("album.exported"));
    } catch (error) {
      reportError(error, "导出世界成长对比图");
    } finally {
      setExporting(false);
    }
  };

  return (
    <Dialog
      open={world !== null}
      onClose={onClose}
      title={t("album.title", { name: world?.name ?? "" })}
      wider
      footer={
        <>
          {before && after && (
            <Button
              variant="secondary"
              disabled={exporting}
              onClick={() => void exportComparison()}
            >
              <Download className="size-4" aria-hidden />
              {t("album.export")}
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            {t("common.close")}
          </Button>
        </>
      }
    >
      {entries === null ? (
        <div className="flex h-56 items-center justify-center">
          <LightSpinner className="size-6 text-accent" />
        </div>
      ) : entries.length === 0 ? (
        <EmptyState icon={Images} title={t("album.empty")} hint={t("album.emptyHint")} />
      ) : (
        <div className="flex flex-col gap-4">
          {before && after && (
            <>
              <div className="relative aspect-video overflow-hidden rounded-panel border border-line bg-surface-recessed shadow-raised">
                <img
                  src={imageAt(after.url, 1280)}
                  alt={t("album.day", { n: after.day })}
                  className="absolute inset-0 size-full object-cover"
                />
                <img
                  src={imageAt(before.url, 1280)}
                  alt={t("album.day", { n: before.day })}
                  style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
                  className="absolute inset-0 size-full object-cover"
                />
                <div
                  aria-hidden
                  style={{ left: `${split}%` }}
                  className="pointer-events-none absolute inset-y-0 w-0.5 bg-on-hero shadow-overlay"
                />
                <Tag tone="hero" className="absolute bottom-3 left-3">
                  {t("album.beforeDay", { n: before.day })}
                </Tag>
                <Tag tone="hero" className="absolute right-3 bottom-3">
                  {t("album.afterDay", { n: after.day })}
                </Tag>
              </div>
              <label className="flex items-center gap-3 text-xs text-fg-muted">
                <span className="shrink-0">{t("album.compareSlider")}</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={split}
                  onChange={(e) => setSplit(Number(e.target.value))}
                  aria-label={t("album.compareSlider")}
                  className="h-1.5 w-full cursor-pointer accent-accent"
                />
                <span className="w-10 shrink-0 text-right tabular-nums">{split}%</span>
              </label>
            </>
          )}
          <div className="flex flex-col gap-2">
            <p className="text-fg-muted text-xs">{t("album.pickHint")}</p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {entries.map((entry, idx) => {
                const isLeft = idx === beforeIdx;
                const isRight = idx === afterIdx;
                return (
                  <button
                    key={entry.file}
                    type="button"
                    onClick={() => {
                      if (idx < afterIdx) setBeforeIdx(idx);
                      else setAfterIdx(idx);
                    }}
                    className={`group relative w-32 shrink-0 cursor-pointer overflow-hidden rounded-item border text-left transition-colors duration-(--motion-press) ${
                      isLeft || isRight
                        ? "border-accent ring-1 ring-accent"
                        : "border-line hover:border-line-accent"
                    }`}
                  >
                    <img
                      src={imageAt(entry.url, 320)}
                      alt={t("album.day", { n: entry.day })}
                      className="aspect-video w-full object-cover"
                      loading="lazy"
                    />
                    <div className="flex items-center justify-between gap-1 bg-surface px-2 py-1 text-2xs">
                      <span className="font-medium tabular-nums">
                        {t("album.day", { n: entry.day })}
                      </span>
                      {isLeft && <Tag tone="accent">A</Tag>}
                      {isRight && !isLeft && <Tag tone="accent">B</Tag>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
