import { motion } from "motion/react";
import { lazy, Suspense, useEffect, useState } from "react";
import { LightField } from "@/components/art/LightField";
import type { HeroTone } from "@/lib/cover";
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
 * 首页 2.5 电影宽银幕背景：
 * - 真实截图/自动封面/自定义横图：100% 全幅电影呈像 + 32×32 自适应去雾探针（data-hero-tone）；
 * - 仅有 64×64 原版小图标的世界：不再把马赛克绿雾裸铺全屏，改为以该世界 OKLCH 主色实时染色的昼夜微光天穹画布；
 * - 启动游戏瞬间触发细腻 1.035× 电影推镜入界效果，纯 transform 零模糊。
 */
export function HomeBackdrop({
  backdrop,
  ready,
  heroTone = "bright-photo",
  launching = false,
}: {
  backdrop: Backdrop | null;
  ready: boolean;
  heroTone?: HeroTone;
  launching?: boolean;
}) {
  const animated = useEffectsLevel() === "rich";
  const width = useWindowWidth();
  const [loaded, setLoaded] = useState(false);
  const hasPhoto = Boolean(backdrop && backdrop.kind !== "icon");

  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden"
      data-home-backdrop={backdrop?.kind ?? "default"}
      data-hero-tone={hasPhoto ? heroTone : "bright-photo"}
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
      <div
        className={`absolute inset-0 transition-transform duration-(--motion-ritual) ease-out ${
          animated && launching ? "scale-[1.045]" : "scale-100"
        }`}
      >
        {hasPhoto && backdrop ? (
          <>
            {/* 中景实景画幅：预缩放 1.045 防视差露边，驱动 0.55x 相机微位移 */}
            <div
              className="absolute inset-0 transition-transform duration-(--motion-page) ease-out"
              style={{
                transform:
                  "scale(1.045) translate3d(calc(var(--cam-x, 0) * -12px), calc(var(--cam-y, 0) * -8px), 0)",
              }}
            >
              <WorldPicture
                url={backdrop.url}
                kind={backdrop.kind}
                fit={backdrop.fit}
                width={width}
                onLoad={() => setLoaded(true)}
                className={`transition-opacity duration-(--motion-page) ease-out ${
                  backdrop.fit !== "contain" ? "lumi-hero-breathe" : ""
                } ${loaded ? "opacity-100" : "opacity-0"}`}
              />
            </div>
            <div className="absolute inset-0 bg-hero-tint" />
            {ready && animated && (
              <div
                className="absolute inset-0 transition-transform duration-(--motion-page) ease-out"
                style={{
                  transform:
                    "translate3d(calc(var(--cam-x, 0) * 20px), calc(var(--cam-y, 0) * 14px), 0)",
                }}
              >
                <LightField
                  count={6}
                  seed={47}
                  area="low"
                  className="absolute inset-0 opacity-60"
                />
              </div>
            )}
          </>
        ) : (
          <div className="absolute inset-0 bg-linear-to-b from-sky-top to-sky-bottom">
            {/* 远景氛围微光层：0.25x 缓动视差 */}
            <div
              className="absolute inset-0 transition-transform duration-(--motion-page) ease-out"
              style={{
                background:
                  "radial-gradient(ellipse 75% 58% at 72% 38%, var(--glow) 0%, transparent 72%)",
                transform:
                  "translate3d(calc(var(--cam-x, 0) * -6px), calc(var(--cam-y, 0) * -4px), 0)",
              }}
            />
            {ready && (
              <div
                className="absolute inset-0 transition-transform duration-(--motion-page) ease-out"
                style={{
                  transform:
                    "scale(1.04) translate3d(calc(var(--cam-x, 0) * -12px), calc(var(--cam-y, 0) * -7px), 0)",
                }}
              >
                <Suspense fallback={null}>
                  <SceneBackground kind="home" showInLite />
                </Suspense>
              </div>
            )}
            {ready && animated && (
              <div
                className="absolute inset-0 transition-transform duration-(--motion-page) ease-out"
                style={{
                  transform:
                    "translate3d(calc(var(--cam-x, 0) * 22px), calc(var(--cam-y, 0) * 14px), 0)",
                }}
              >
                <LightField
                  count={14}
                  seed={41}
                  area="low"
                  className="absolute inset-0 opacity-80"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* 极轻顶部与左侧电影暗角，让顶栏与隐形纵轨无缝融景，释放 72%+ 纯净画面 */}
      <div className="absolute inset-x-0 top-0 h-20 bg-linear-to-b from-hero-scrim/52 via-hero-scrim/16 via-60% to-transparent" />
      <div className="absolute inset-y-0 left-0 w-28 bg-linear-to-r from-hero-scrim/42 via-hero-scrim/12 via-60% to-transparent" />

      {/* 底部非线性电影托字暗角：自然托起无框标题、主按钮与底部胶片光轨 */}
      <div className="absolute inset-x-0 bottom-0 h-[42%] bg-linear-to-t from-hero-scrim/92 from-0% via-hero-scrim/48 via-32% via-hero-scrim/12 via-68% to-transparent" />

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
