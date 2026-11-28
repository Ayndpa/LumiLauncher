import { motion } from "motion/react";
import { type ButtonHTMLAttributes, type ReactNode, useState } from "react";
import { useMagnetic } from "@/lib/interactions";
import { spring } from "@/lib/motion";
import { playLumiSound } from "@/lib/sound";
import { LumiIcon } from "../art/LumiIcon";
import { Truncated } from "./HoverCard";

const burstAngles = [-165, -140, -115, -90, -65, -40, -15, 10];

type Size = "md" | "lg";
type Variant = "accent" | "neutral";

const sizes: Record<Size, { button: string; icon: string; label: string }> = {
  lg: { button: "h-14 gap-3.5 pr-9 pl-2.5", icon: "size-10", label: "text-xl" },
  md: { button: "h-11 gap-3 pr-6 pl-2", icon: "size-7", label: "text-base" },
};

const variants: Record<Variant, { button: string; icon: string }> = {
  accent: {
    button: "bg-accent text-on-accent hover:bg-accent-hover shadow-cta",
    icon: "bg-on-accent/18 text-on-accent ring-1 ring-on-accent/35 ring-inset",
  },
  neutral: {
    button: "bg-surface text-fg border border-line hover:bg-surface-hover shadow-raised",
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
 * 2.0 招牌主按钮「微光点火仪式」：
 * - 主色星晕（--shadow-cta）+ 1px 顶脊光取代浑浊 4px 灰白外环；
 * - 半透明微光内腔核取代沉闷深斑圆盘；
 * - 悬停 25° 光学折射扫光 + 轻磁吸（high 档）+ 松手 spring.ritual 回弹 + 8 颗微尘迸发。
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
  disabled,
  ...props
}: CtaButtonProps) {
  const s = sizes[size];
  const v = variants[variant];
  const [press, setPress] = useState({ count: 0, burst: false });
  const magnetic = useMagnetic(variant === "accent" && !disabled ? 4 : 0);

  return (
    <motion.button
      type="button"
      disabled={disabled}
      style={{ x: magnetic.x, y: magnetic.y }}
      whileTap={disabled ? undefined : { scale: 0.97 }}
      transition={spring.ritual}
      onPointerMove={magnetic.handlers.onPointerMove}
      onPointerLeave={magnetic.handlers.onPointerLeave}
      className={`lumi-cta group/cta relative isolate inline-flex shrink-0 items-center overflow-visible whitespace-nowrap rounded-cta font-semibold transition-[background-color,color,opacity] duration-(--motion-press) ease-out disabled:pointer-events-none disabled:opacity-45 ${s.button} ${v.button} ${className}`}
      {...(props as Record<string, unknown>)}
      onClick={(event) => {
        if (variant === "accent") {
          setPress((previous) => ({ count: previous.count + 1, burst }));
          playLumiSound("launch");
        }
        onClick?.(event);
      }}
    >
      {/* 25° 光学折射扫光层 */}
      {variant === "accent" && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-cta"
        >
          <span className="absolute inset-y-0 -left-1/2 w-1/2 -translate-x-full skew-x-[-25deg] bg-linear-to-r from-transparent via-(--specular-top) to-transparent transition-transform duration-(--motion-ritual) ease-out group-hover/cta:translate-x-[360%]" />
        </span>
      )}

      {press.count > 0 && (
        <span
          key={press.count}
          aria-hidden
          className="lumi-cta-press pointer-events-none absolute inset-0"
        >
          <span className="lumi-cta-ring absolute inset-0 rounded-cta border border-accent" />
          {press.burst &&
            burstAngles.map((angle) => (
              <span
                key={angle}
                className="lumi-cta-ray absolute top-1/2 left-7"
                style={{ transform: `rotate(${angle}deg)` }}
              >
                <span className="lumi-cta-particle block size-2 rounded-full" />
              </span>
            ))}
        </span>
      )}

      <span className={`relative grid shrink-0 place-items-center rounded-cta ${s.icon} ${v.icon}`}>
        {variant === "accent" && (
          <span
            aria-hidden
            className="lumi-cta-breath absolute inset-0 rounded-cta bg-on-accent/15"
          />
        )}
        {icon ?? (
          <LumiIcon
            name="play"
            className="lumi-cta-icon relative size-[54%] transition-transform duration-(--motion-press) group-hover/cta:translate-x-0.5"
          />
        )}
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
    </motion.button>
  );
}
