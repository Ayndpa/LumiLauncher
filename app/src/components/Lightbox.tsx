import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { duration, ease, spring } from "@/lib/motion";
import { IconButton } from "./ui/IconButton";

/** 大图：地址和图下面的一行字（可以没有） */
export interface LightboxImage {
  url: string;
  title?: string | null;
}

/** 点开一张图：铺满窗口看大图，左右切换，Esc 或点空白处关掉。挂到 body 上，不会被开着模糊的内容板困住 */
export function Lightbox({
  images,
  index,
  onIndex,
  onClose,
}: {
  images: LightboxImage[];
  index: number | null;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  useEffect(() => {
    if (index === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight") onIndex((index + 1) % images.length);
      if (event.key === "ArrowLeft") onIndex((index - 1 + images.length) % images.length);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, images.length, onIndex, onClose]);
  const image = index === null ? undefined : images[index];
  return createPortal(
    <AnimatePresence>
      {image && index !== null && (
        <motion.div
          className="fixed inset-0 z-(--z-lightbox) flex flex-col items-center justify-center gap-3 bg-scrim px-10 pt-8 pb-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: duration.overlay, ease: ease.out } }}
          exit={{
            opacity: 0,
            transition: { duration: duration.press, ease: ease.in },
            pointerEvents: "none",
          }}
          onClick={onClose}
        >
          <motion.img
            key={image.url}
            src={image.url}
            alt={image.title ?? ""}
            className="max-h-[72vh] max-w-full rounded-panel object-contain lumi-image-lift"
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1, transition: spring.silky }}
            onClick={(event) => event.stopPropagation()}
          />
          <div
            className="flex items-center gap-3 text-on-hero text-sm"
            onClick={(event) => event.stopPropagation()}
          >
            {image.title && <p className="truncate">{image.title}</p>}
            {images.length > 1 && (
              <span className="lumi-num rounded-badge lumi-mat-float px-2 py-0.5 text-2xs text-on-hero-muted">
                {index + 1} / {images.length}
              </span>
            )}
          </div>
          {images.length > 1 && (
            <div
              className="flex max-w-full items-center gap-1.5 overflow-x-auto rounded-panel lumi-mat-float p-1.5"
              onClick={(event) => event.stopPropagation()}
            >
              {images.slice(0, 24).map((thumb, idx) => (
                <button
                  key={`${thumb.url}:${idx}`}
                  type="button"
                  onClick={() => onIndex(idx)}
                  aria-label={`${idx + 1}`}
                  aria-current={idx === index}
                  className={`relative h-10 w-16 shrink-0 cursor-pointer overflow-hidden rounded-badge border transition-[opacity,border-color,transform] duration-(--motion-press) ${
                    idx === index
                      ? "scale-105 border-accent ring-1 ring-accent opacity-100"
                      : "border-transparent opacity-60 hover:opacity-95"
                  }`}
                >
                  <img src={thumb.url} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              ))}
            </div>
          )}
          <div className="absolute top-4 right-4">
            <IconButton label={t("discover.project.close")} variant="hero" onClick={onClose}>
              <X className="size-4" aria-hidden />
            </IconButton>
          </div>
          {images.length > 1 && (
            <>
              <div className="-translate-y-1/2 absolute top-1/2 left-4">
                <IconButton
                  label={t("discover.project.prev")}
                  variant="hero"
                  onClick={(event) => {
                    event.stopPropagation();
                    onIndex((index - 1 + images.length) % images.length);
                  }}
                >
                  <ChevronLeft className="size-5" aria-hidden />
                </IconButton>
              </div>
              <div className="-translate-y-1/2 absolute top-1/2 right-4">
                <IconButton
                  label={t("discover.project.next")}
                  variant="hero"
                  onClick={(event) => {
                    event.stopPropagation();
                    onIndex((index + 1) % images.length);
                  }}
                >
                  <ChevronRight className="size-5" aria-hidden />
                </IconButton>
              </div>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
