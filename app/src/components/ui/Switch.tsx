import { motion } from "motion/react";
import { useState } from "react";
import { spring } from "@/lib/motion";
import { playLumiSound } from "@/lib/sound";

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  /** 锁住（比如游戏开着时不能改模组）：变淡、点不动 */
  disabled?: boolean;
}

/** 2.0 触感开关：按压蓄力微拉长（scaleX 1.22），松手以 spring.snap 弹射至目标态。 */
export function Switch({ checked, onChange, label, disabled = false }: SwitchProps) {
  const [pressing, setPressing] = useState(false);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onPointerDown={() => {
        if (!disabled) setPressing(true);
      }}
      onPointerUp={() => setPressing(false)}
      onPointerLeave={() => setPressing(false)}
      onPointerCancel={() => setPressing(false)}
      onClick={() => {
        playLumiSound(checked ? "toggleOff" : "toggleOn");
        onChange(!checked);
      }}
      className={`relative h-6 w-10 shrink-0 rounded-full border transition-[background-color,border-color,opacity] duration-(--motion-toggle) disabled:opacity-45 ${
        checked ? "border-accent bg-accent" : "border-line-strong bg-surface-recessed"
      }`}
    >
      <motion.span
        className={`absolute top-[2px] left-[2px] size-[18px] rounded-full shadow-raised ${
          checked ? "origin-right bg-on-accent" : "origin-left bg-fg-muted"
        }`}
        animate={{
          x: checked ? 16 : 0,
          scaleX: pressing ? 1.22 : 1,
        }}
        transition={spring.snap}
      />
    </button>
  );
}
