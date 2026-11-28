import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Entry } from "@/lib/discover";

function hashHue(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 360;
}

/**
 * 发现内容 3.0 · 满出血双模封面舞台（彻底根治 RLCraft 纯灰死块与 Zombie Invade 39 倍糊拉伸）：
 * - 模式 A（有真实画廊大图且加载成功）：满出血高清摄影 + 悬停微推镜，加载失败自动降级至模式 B；
 * - 模式 B（无画廊图或图源异常）：编辑级居中图标陈列舞台（名称哈希低饱和 OKLCH 光晕 + 微点阵 + 居中高清图标）；
 * - 平台来源以极简微徽记落位封面右上角，彻底释放卡片正文 100% 标题宽度。
 */
export function CardCoverStage({
  entry,
  actions,
  onStageMode,
}: {
  entry: Entry;
  /** 左上角瞬态操作（收藏 / 更多），悬停或聚焦显现 */
  actions?: ReactNode;
  /** 通知父卡片当前是否已由封面舞台居中展示图标，避免正文重复画小图标 */
  onStageMode?: (isIconStage: boolean) => void;
}) {
  const { t } = useTranslation();
  const { hit } = entry;
  const [galleryFailed, setGalleryFailed] = useState(false);
  const [galleryLoaded, setGalleryLoaded] = useState(false);

  const hasPhoto = Boolean(hit.galleryUrl && !galleryFailed);
  const showIconStage = !hasPhoto;
  const hue = hashHue(hit.projectId || hit.title);

  return (
    <div
      className="relative aspect-[16/9] w-full overflow-hidden"
      style={{
        background: `linear-gradient(142deg, oklch(0.2 0.032 ${hue}) 0%, oklch(0.28 0.052 ${hue}) 100%)`,
      }}
    >
      {/* 细腻底纹与中心柔光（仅作摄影加载底衬与模式 B 编辑舞台背景，零糊图拉伸） */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(circle at 50% 48%, oklch(0.72 0.11 ${hue} / 0.24) 0%, transparent 66%), radial-gradient(oklch(0.95 0.02 ${hue} / 0.12) 1px, transparent 1px)`,
          backgroundSize: "100% 100%, 18px 18px",
        }}
      />

      {hasPhoto && hit.galleryUrl && (
        <img
          src={hit.galleryUrl}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={() => {
            setGalleryLoaded(true);
            onStageMode?.(false);
          }}
          onError={() => {
            setGalleryFailed(true);
            onStageMode?.(true);
          }}
          className={`hover-zoom absolute inset-0 size-full object-cover transition-[opacity,scale] duration-(--motion-page) ease-out group-hover:scale-[1.03] ${
            galleryLoaded ? "opacity-100" : "opacity-0"
          }`}
        />
      )}

      {/* 模式 B：无画廊图时的居中高清图标陈列舞台 */}
      {showIconStage && (
        <div className="relative grid size-full place-items-center">
          <div
            className="grid place-items-center rounded-panel p-2 transition-transform duration-(--motion-enter) ease-out group-hover:scale-105"
            style={{
              background: `radial-gradient(circle, oklch(0.76 0.12 ${hue} / 0.22) 0%, transparent 72%)`,
            }}
          >
            {hit.iconUrl ? (
              <img
                src={hit.iconUrl}
                alt=""
                loading="lazy"
                decoding="async"
                className="size-16 rounded-panel object-cover shadow-overlay ring-1 ring-hero-chip-line/70"
              />
            ) : (
              <div className="grid size-16 place-items-center rounded-panel bg-accent-soft font-semibold text-2xl text-accent shadow-overlay ring-1 ring-hero-chip-line/70">
                {Array.from(hit.title.trim())[0]?.toUpperCase() ?? "?"}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 顶部微暗角，托起右上平台微徽记与左上瞬态操作 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-linear-to-b from-scrim/55 to-transparent"
      />

      {/* 左上瞬态操作（收藏 / 更多） */}
      {actions && (
        <div
          className="absolute top-2.5 left-2.5 z-10 flex items-center gap-1 opacity-0 transition-opacity duration-(--motion-press) group-hover:opacity-100 focus-within:opacity-100"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {actions}
        </div>
      )}

      {/* 右上平台来源极简徽记 */}
      <div className="pointer-events-none absolute top-2.5 right-2.5 z-10 flex items-center gap-1">
        {entry.sources.map((s) => (
          <span
            key={s}
            className="lumi-glass-subtle rounded-badge border border-hero-chip-line/60 px-1.5 py-0.5 text-2xs font-medium text-on-hero leading-none"
          >
            {t(`discover.sourceName.${s}`)}
          </span>
        ))}
      </div>
    </div>
  );
}
