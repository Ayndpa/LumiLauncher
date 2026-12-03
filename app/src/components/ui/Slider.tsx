import { type CSSProperties, useEffect, useRef, useState } from "react";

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

const COMMIT_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

/**
 * 胶囊滑块：拖动时在滑块把手上方实时显示当前数值气泡（lumi-num）。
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
  const inputRef = useRef<HTMLInputElement>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  const fill = ratio * 100;

  // 防止指针移出轨道/窗口后松开导致气泡卡死不收起，同时补发最终提交
  useEffect(() => {
    if (!dragging) return;
    const onUp = () => {
      setDragging(false);
      if (inputRef.current) commitRef.current?.(Number(inputRef.current.value));
    };
    const onCancel = () => setDragging(false);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [dragging]);

  return (
    <div className="relative flex w-full items-center">
      {dragging && !disabled && (
        <span
          aria-hidden
          className="lumi-num pointer-events-none absolute -top-7 -translate-x-1/2 rounded-pill lumi-mat-float px-2 py-0.5 text-2xs font-medium"
          style={{ left: `calc(${fill}% + ${9 - ratio * 18}px)` }}
        >
          {valueText ?? value}
        </span>
      )}
      <input
        ref={inputRef}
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
        onBlur={() => setDragging(false)}
        onChange={(event) => onChange(Number(event.target.value))}
        onKeyUp={(event) => {
          if (COMMIT_KEYS.has(event.key)) {
            onCommit?.(Number(event.currentTarget.value));
          }
        }}
      />
    </div>
  );
}
