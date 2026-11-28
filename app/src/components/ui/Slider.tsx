import { type CSSProperties, useState } from "react";

interface SliderProps {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  /** 松手（或键盘改完）时调用：保存设置放在这里，拖动过程中不反复保存 */
  onCommit?: (value: number) => void;
  label: string;
  /** 读屏与气泡提示文本，例如「6 GB」 */
  valueText?: string;
  disabled?: boolean;
}

/**
 * 2.0 滑块：胶囊轨道，拖动时实时在滑块把手上方浮现数值光环气泡（lumi-num）。
 */
export function Slider({
  value,
  min,
  max,
  step,
  onChange,
  onCommit,
  label,
  valueText,
  disabled = false,
}: SliderProps) {
  const [dragging, setDragging] = useState(false);
  const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  const fill = ratio * 100;

  return (
    <div className="relative flex w-full items-center">
      {dragging && !disabled && (
        <span
          aria-hidden
          className="lumi-num pointer-events-none absolute -top-7 -translate-x-1/2 rounded-badge border border-line bg-overlay px-2 py-0.5 text-2xs font-medium text-fg shadow-raised"
          style={{ left: `calc(${fill}% + ${9 - ratio * 18}px)` }}
        >
          {valueText ?? value}
        </span>
      )}
      <input
        type="range"
        className="ui-slider w-full"
        style={{ "--fill": `${fill}%` } as CSSProperties}
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        aria-label={label}
        aria-valuetext={valueText}
        onPointerDown={() => setDragging(true)}
        onPointerUp={(event) => {
          setDragging(false);
          onCommit?.(Number(event.currentTarget.value));
        }}
        onPointerCancel={() => setDragging(false)}
        onBlur={() => setDragging(false)}
        onChange={(event) => onChange(Number(event.target.value))}
        onKeyUp={(event) => onCommit?.(Number(event.currentTarget.value))}
      />
    </div>
  );
}
