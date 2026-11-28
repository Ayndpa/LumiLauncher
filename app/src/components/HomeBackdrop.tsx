import { motion } from "motion/react";
import { lazy, Suspense, useEffect, useState } from "react";
import { LightField } from "@/components/art/LightField";
import { useHeroTone } from "@/lib/cover";
import { duration, ease } from "@/lib/motion";
import { type Backdrop, useEffectsLevel } from "@/stores/app";
import { WorldPicture } from "./WorldPicture";

const SceneBackground = lazy(async () => ({
  default: (await import("@/components/art/SceneBackground")).SceneBackground,
}));

/** 窗口变宽时才换一张更大的图（缩小不换，免得拖动窗口时一直重新取图） */
function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    let timer = 0;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setWidth((w) => Math.max(w, window.innerWidth)), 300);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.clearTimeout(timer);
    };
  }, []);
  return width;
}

/**
 * 首页 2.0 自适应去雾背景：
 * - 复用 32×32 亮度探针（data-hero-tone="bright-photo" | "dark-photo"），彻底根除浅色首页乳白雾霾；
 * - 收窄顶栏与左侧渐变，释放 65%+ 纯净世界截图张力；
 * - 右下角注入柔和主色氛围渗出（--ambient-bleed），不用实时模糊。
 */
export function HomeBackdrop({ backdrop, ready }: { backdrop: Backdrop | null; ready: boolean }) {
  const animated = useEffectsLevel() === "rich";
  const width = useWindowWidth();
  const [loaded, setLoaded] = useState(false);
  const heroTone = useHeroTone(backdrop?.url);

  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden"
      data-home-backdrop={backdrop?.kind ?? "default"}
      data-hero-tone={backdrop ? heroTone : "bright-photo"}
      initial={animated ? { opacity: 0 } : false}
      animate={{
        opacity: 1,
        transition: { duration: animated ? duration.page : 0, ease: ease.out },
      }}
      exit={{
        opacity: 0,
        transition: { duration: animated ? duration.page : 0, ease: ease.inOut },
      }}
    >
      {backdrop ? (
        <>
          <WorldPicture
            url={backdrop.url}
            kind={backdrop.kind}
            fit={backdrop.fit}
            width={width}
            onLoad={() => setLoaded(true)}
            className={`transition-opacity duration-(--motion-page) ease-out ${
              backdrop.kind !== "icon" && backdrop.fit !== "contain" ? "lumi-hero-breathe" : ""
            } ${loaded ? "opacity-100" : "opacity-0"}`}
          />
          <div className="absolute inset-0 bg-hero-tint" />
          {ready && animated && (
            <LightField count={7} seed={47} area="low" className="absolute inset-0 opacity-65" />
          )}
        </>
      ) : (
        <div className="absolute inset-0 bg-linear-to-b from-sky-top to-sky-bottom">
          {ready && (
            <Suspense fallback={null}>
              <SceneBackground kind="home" showInLite />
            </Suspense>
          )}
          {ready && animated && (
            <LightField count={18} seed={41} area="low" className="absolute inset-0" />
          )}
        </div>
      )}

      {/* 收窄顶部与左侧渐变，释放 65%+ 原图画面 */}
      <div className="absolute inset-x-0 top-0 h-24 bg-linear-to-b from-hero-scrim/68 via-hero-scrim/24 via-60% to-transparent" />
      <div className="absolute inset-y-0 left-0 w-44 bg-linear-to-r from-hero-scrim/62 via-hero-scrim/20 via-60% to-transparent" />

      {/* 底部非线性去雾托字遮罩：亮景收窄至 38%，暗景保护文字与底部快捷带可读性同时保留通透原图 */}
      <div
        className={`absolute inset-x-0 bottom-0 bg-linear-to-t from-hero-scrim from-0% to-transparent ${
          backdrop && heroTone === "dark-photo"
            ? "h-[46%] via-hero-scrim/62 via-32% via-hero-scrim/18 via-68%"
            : "h-[38%] via-hero-scrim/56 via-28% via-hero-scrim/14 via-64%"
        }`}
      />

      {/* 右下角主色氛围微光渗出 */}
      <div
        className="absolute right-0 bottom-0 h-72 w-96"
        style={{
          background:
            "radial-gradient(circle at 82% 86%, var(--ambient-bleed) 0%, transparent 70%)",
        }}
      />
    </motion.div>
  );
}
