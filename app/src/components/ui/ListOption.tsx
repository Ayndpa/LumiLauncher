import type { HTMLAttributes, ReactNode } from "react";

/** 行尾的选中勾：16px、选中色，按 16 网格自己画（和 CheckBadge 同一个勾） */
export function OptionCheck({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={`size-4 shrink-0 text-sel-fg ${className}`}
      fill="none"
      aria-hidden
    >
      <path
        d="M3.75 8.25 6.5 11l5.75-6.25"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface ListOptionProps extends Omit<HTMLAttributes<HTMLElement>, "role"> {
  /** 选中（现在用的这一项）：主色浅底 + 选中色字 + 行尾勾 */
  selected: boolean;
  /** 键盘或鼠标移到的那一项（灰底）；不传时只跟鼠标悬停 */
  active?: boolean;
  /**
   * `option`（下拉、列表框里，默认）、`menuitemradio`（菜单里）、`radio`（radiogroup 里的一行）、
   * `button`（普通列表行，用 aria-pressed）
   */
  role?: "option" | "menuitemradio" | "radio" | "button";
  /** 行尾的勾（默认显示）；行尾要放别的东西时关掉 */
  check?: boolean;
  /** 渲染成 `div`（虚拟列表、外层自己管焦点的下拉）还是 `button`（默认） */
  as?: "button" | "div";
  disabled?: boolean;
  /** 圆角：面板、菜单里 `panel-inner`（默认），独立列表里 `row` */
  shape?: "panel-inner" | "row";
  /** 排列：一行横排（默认，行尾放勾）或上下两行（`stack`，记录列表这种左栏，不放勾） */
  layout?: "row" | "stack";
  children: ReactNode;
}

/**
 * 唯一的列表 / 下拉选中项（Select、实例选择、分组、账户列表……）：平时无底，移到灰底，
 * 选中主色浅底 + 选中色字 + 行尾勾（样子在 global.css 的 lumi-option，跟着 aria 状态走）。
 * 行里的排列（图标、两行字）由调用方给 children 和 className。
 */
export function ListOption({
  selected,
  active,
  role = "option",
  check = true,
  as = "button",
  disabled = false,
  shape = "panel-inner",
  layout = "row",
  className = "",
  children,
  ...props
}: ListOptionProps) {
  const state =
    role === "button"
      ? { "aria-pressed": selected }
      : role === "menuitemradio" || role === "radio"
        ? { "aria-checked": selected }
        : { "aria-selected": selected };
  const look = `lumi-option lumi-press-wide flex w-full cursor-pointer text-left disabled:pointer-events-none disabled:opacity-45 ${
    layout === "stack" ? "flex-col gap-1" : "items-center gap-2.5"
  } ${shape === "row" ? "rounded-row" : "rounded-panel-inner"} ${className}`;
  const content = (
    <>
      {children}
      {check && layout === "row" && selected && <OptionCheck />}
    </>
  );
  if (as === "div") {
    return (
      <div
        role={role}
        aria-disabled={disabled || undefined}
        data-active={active || undefined}
        className={look}
        {...state}
        {...props}
      >
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      role={role === "button" ? undefined : role}
      disabled={disabled}
      data-active={active || undefined}
      className={look}
      {...state}
      {...(props as HTMLAttributes<HTMLButtonElement>)}
    >
      {content}
    </button>
  );
}
