import { m } from "motion/react";
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef, useState } from "react";
import { subscribeAmbient } from "@/lib/ambientClock";
import { useMagnetic } from "@/lib/interactions";
import { playLumiSound } from "@/lib/sound";
import { LumiIcon } from "../art/LumiIcon";
import { Truncated } from "./HoverCard";

const burstAngles = [-165, -140, -115, -90, -65, -40, -15, 10];

type Size = "md" | "lg";
type Variant = "accent" | "neutral";

const sizes: Record<Size, { button: string; icon: string; glyph: 16 | 20; label: string }> = {
  // 图标框是整数像素，里面的三角按对应网格画（40 → 20、28 → 16），不用百分比算出小数像素
  lg: { button: "h-14 gap-3.5 pr-9 pl-2.5", icon: "size-10", glyph: 20, label: "text-xl" },
  md: { button: "h-11 gap-3 pr-6 pl-2", icon: "size-7", glyph: 16, label: "text-base" },
};

const variants: Record<Variant, { button: string; icon: string }> = {
  accent: {
    button: "lumi-btn-solid bg-accent text-on-accent hover:bg-accent-hover shadow-cta",
    icon: "bg-on-accent/18 text-on-accent ring-1 ring-on-accent/35 ring-inset",
  },
  /** 次要的大按钮（游戏运行中的「结束游戏」）：浮层材质，压在截图上自动是黑曜石，不再是一块实心白板 */
  neutral: {
    button: "lumi-mat-float",
    icon: "bg-surface-hover text-fg",
  },
};

interface CtaButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  label: string;
  /** 按钮里第二行的小字，比如「直接进入『新的世界』」 */
  sub?: string;
  /** 圆圈里的图标，默认是播放 */
  icon?: ReactNode;
  size?: Size;
  variant?: Variant;
  /** 直达世界时散开 8 颗微光尘埃 */
  burst?: boolean;
}

/**
 * 主行动按钮（CTA）：
 * - 主色星晕（--shadow-cta）+ 1px 顶脊光取代浑浊 4px 灰白外环；
 * - 半透明微光内腔核取代沉闷深斑圆盘；
 * - 悬停 25° 光学折射扫光 + 轻磁吸（high 档）+ 按下统一的 lumi-press，缩放走「仪式」弹簧曲线 --motion-spring-ritual（松手回弹）+ 8 颗微尘迸发。
 */
export function CtaButton({
  label,
  sub,
  icon,
  size = "lg",
  variant = "accent",
  className = "",
  burst = false,
  onClick,
  onPointerMove,
  onPointerLeave,
  disabled,
  ...props
}: CtaButtonProps) {
  const s = sizes[size];
  const v = variants[variant];
  const [press, setPress] = useState({ count: 0, burst: false });
  const magnetic = useMagnetic(variant === "accent" && !disabled ? 4 : 0);
  const breathRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (variant !== "accent") return;
    const el = breathRef.current;
    if (!el) return;
    return subscribeAmbient((elapsed) => {
      const wave = 0.5 - 0.5 * Math.cos((elapsed * Math.PI * 2) / 3);
      el.style.opacity = (0.25 + 0.47 * wave).toFixed(3);
      const scale = 0.84 + 0.28 * wave;
      el.style.transform = `scale3d(${scale.toFixed(4)}, ${scale.toFixed(4)}, 1)`;
    });
  }, [variant]);

  return (
    <m.button
      type="button"
      disabled={disabled}
      {...(props as Record<string, unknown>)}
      style={{ ...props.style, x: magnetic.x, y: magnetic.y }}
      onPointerMove={(event) => {
        onPointerMove?.(event);
        magnetic.handlers.onPointerMove(event);
      }}
      onPointerLeave={(event) => {
        onPointerLeave?.(event);
        magnetic.handlers.onPointerLeave();
      }}
      className={`lumi-cta lumi-press group/cta [transition:background-color_var(--motion-press)_var(--motion-ease-out),color_var(--motion-press)_var(--motion-ease-out),opacity_var(--motion-press)_var(--motion-ease-out),scale_360ms_var(--motion-spring-ritual)] relative isolate inline-flex shrink-0 items-center overflow-visible whitespace-nowrap rounded-pill font-semibold disabled:pointer-events-none disabled:opacity-45 ${s.button} ${v.button} ${className}`}
      onClick={(event) => {
        if (variant === "accent") {
          setPress((previous) => ({ count: previous.count + 1, burst }));
          playLumiSound("launch");
        }
        onClick?.(event);
      }}
    >
      {press.count > 0 && (
        <span
          key={press.count}
          aria-hidden
          className="lumi-cta-press pointer-events-none absolute inset-0"
        >
          <span className="lumi-cta-ring absolute inset-0 rounded-pill border border-accent" />
          {press.burst &&
            burstAngles.map((angle) => (
              <span
                key={angle}
                className="lumi-cta-ray absolute top-1/2 left-7"
                style={{ transform: `rotate(${angle}deg)` }}
              >
                <span className="lumi-cta-particle block size-2 rounded-pill" />
              </span>
            ))}
        </span>
      )}

      <span
        className={`lumi-cta-core relative grid shrink-0 place-items-center rounded-pill ${s.icon} ${v.icon}`}
      >
        {variant === "accent" && (
          <>
            <span
              ref={breathRef}
              aria-hidden
              className="lumi-cta-breath absolute inset-0 rounded-pill bg-on-accent/15"
            />
            <span
              aria-hidden
              className="lumi-cta-orbit pointer-events-none absolute -inset-1 rounded-pill border border-dashed border-on-accent/35 opacity-0"
            />
          </>
        )}
        {icon ?? <LumiIcon name="play" size={s.glyph} className="lumi-cta-play-svg relative" />}
      </span>

      <span className="relative flex flex-col items-start leading-tight">
        <span className={`tracking-[0.12em] ${s.label}`}>{label}</span>
        {sub && (
          <Truncated
            className="max-w-64 truncate font-normal text-2xs tracking-normal opacity-90"
            text={sub}
          />
        )}
      </span>
    </m.button>
  );
}
