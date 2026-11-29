import { type LucideIcon, Search, X } from "lucide-react";
import { motion } from "motion/react";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { duration, ease, spring } from "@/lib/motion";
import { LumiIcon } from "../art/LumiIcon";
import { Dialog } from "../ui/Dialog";
import { Truncated } from "../ui/HoverCard";
import { IconButton } from "../ui/IconButton";

export interface ShellSection<T extends string> {
  id: T;
  icon: LucideIcon;
  label: string;
}

export interface ShellSearchItem<T extends string> {
  id: string;
  section: T;
  label: string;
  keywords?: string;
}

/**
 * 3.0 空间设置工作室外壳（全局设置与实例设置共用）：
 * 左侧微凹导航栏（圆角检索胶囊 + 2.5px 左侧主色灯条指示 + 底部快捷键徽标），
 * 右侧粘性光学顶栏（当前分栏图标徽章 + 标题 + 关闭「×」）与充裕呼吸感卡片流。
 */
export function SettingsShell<T extends string>({
  open,
  onClose,
  title,
  subtitle,
  sections,
  current,
  onSection,
  onSelectItem,
  searchItems,
  footer,
  headerAction,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** 标题下面的一行小字（实例设置写实例名） */
  subtitle?: string;
  sections: ShellSection<T>[];
  current: T;
  onSection: (id: T) => void;
  /** 可选设置项命中回调（用于在切页同时传递目标控件 ID 展开高级区/高亮） */
  onSelectItem?: (item: ShellSearchItem<T>) => void;
  /** 可选设置项索引：提供时在左栏顶部渲染「搜索设置」输入框 */
  searchItems?: ShellSearchItem<T>[];
  /** 左栏最下面的一行小字（快捷键） */
  footer?: string;
  /** 右边标题那一行最右的操作（实例设置的「打开全局设置」） */
  headerAction?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const navId = useId();
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const sectionLabels = useMemo(
    () => new Map(sections.map((section) => [section.id, section.label])),
    [sections],
  );
  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!needle || !searchItems?.length) return [];
    return searchItems.filter((item) => {
      const sectionLabel = sectionLabels.get(item.section) ?? "";
      return `${item.label} ${sectionLabel} ${item.keywords ?? ""}`.toLowerCase().includes(needle);
    });
  }, [needle, searchItems, sectionLabels]);

  const activeSection = sections.find((s) => s.id === current);
  const ActiveIcon = activeSection?.icon;
  const label = activeSection?.label ?? "";

  return (
    <Dialog open={open} onClose={onClose} title={title} bare className="h-[640px] max-w-[940px]">
      <div className="grid h-full min-h-0 grid-cols-[224px_minmax(0,1fr)]">
        <nav className="flex min-h-0 min-w-0 flex-col border-line-hairline border-r bg-surface-2/85 px-3 pt-5 pb-3.5">
          <div className="px-2.5 pb-3">
            <h2 className="font-semibold text-lg tracking-tight text-fg">{title}</h2>
            {subtitle && (
              <Truncated as="p" text={subtitle} className="mt-0.5 truncate text-fg-muted text-xs" />
            )}
          </div>
          {searchItems && searchItems.length > 0 && (
            <div className="mb-3 flex h-8 items-center gap-2 rounded-control border border-line-hairline bg-surface px-3 shadow-recessed transition-colors duration-(--motion-press) focus-within:border-line-accent focus-within:bg-overlay-card">
              <Search className="size-3.5 shrink-0 text-fg-muted" aria-hidden />
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("settings.searchPlaceholder")}
                aria-label={t("settings.searchPlaceholder")}
                className="min-w-0 flex-1 bg-transparent text-fg text-xs outline-none placeholder:text-fg-muted focus-visible:shadow-none focus-visible:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label={t("content.clearFilter")}
                  className="grid size-4 shrink-0 place-items-center rounded-icon text-fg-muted transition-colors duration-(--motion-press) hover:bg-surface-hover hover:text-fg"
                >
                  <X className="size-3" aria-hidden />
                </button>
              )}
            </div>
          )}
          <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-0.5">
            {needle ? (
              matches.length > 0 ? (
                matches.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (onSelectItem) {
                        onSelectItem(item);
                      } else {
                        onSection(item.section);
                      }
                      setQuery("");
                    }}
                    className="flex flex-col items-start gap-0.5 rounded-row px-3 py-2 text-left transition-[background-color,scale] duration-(--motion-press) hover:bg-surface-hover active:scale-[0.985]"
                  >
                    <span className="w-full truncate font-medium text-fg text-xs">
                      {item.label}
                    </span>
                    <span className="w-full truncate text-2xs text-fg-muted">
                      {sectionLabels.get(item.section)}
                    </span>
                  </button>
                ))
              ) : (
                <p className="px-3 py-6 text-center text-fg-muted text-xs">
                  {t("settings.searchEmpty")}
                </p>
              )
            ) : (
              sections.map(({ id, icon: Icon, label: sectionLabel }) => {
                const active = id === current;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    data-autofocus={active ? true : undefined}
                    onClick={() => onSection(id)}
                    className={`group/nav relative flex h-9 shrink-0 items-center gap-2.5 rounded-row px-3 text-left text-sm transition-[background-color,color,box-shadow,scale] duration-(--motion-press) active:scale-[0.985] ${
                      active
                        ? "bg-accent-soft font-medium text-accent-text shadow-raised ring-1 ring-line-accent/25 ring-inset"
                        : "text-fg-muted hover:bg-surface-hover hover:text-fg"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId={`settings-nav-rail-${navId}`}
                        aria-hidden
                        className="absolute top-1.5 bottom-1.5 left-1 w-[2.5px] rounded-control bg-accent"
                        transition={spring.snap}
                      />
                    )}
                    {id === "java" ? (
                      <LumiIcon
                        name="coffee"
                        active={active}
                        className={`lumi-kinetic-coffee size-4 shrink-0 transition-colors duration-(--motion-press) ${
                          active ? "text-accent-text" : "text-fg-muted"
                        }`}
                      />
                    ) : (
                      <Icon
                        className={`size-4 shrink-0 transition-colors duration-(--motion-press) ${
                          active ? "text-accent-text" : "text-fg-muted"
                        }`}
                        aria-hidden
                      />
                    )}
                    <span className="truncate">{sectionLabel}</span>
                  </button>
                );
              })
            )}
          </div>
          {footer && (
            <div className="mt-3 shrink-0 border-line-hairline border-t px-1 pt-3">
              <p className="lumi-num inline-flex items-center rounded-badge border border-line-hairline bg-surface/75 px-2.5 py-1 text-2xs text-fg-muted">
                {footer}
              </p>
            </div>
          )}
        </nav>
        {/* 粘性顶栏：当前分栏图标 + 标题与关闭「×」始终贴顶，不随右侧设置长内容滚走 */}
        <div className="relative flex min-h-0 min-w-0 flex-col bg-overlay">
          <div className="sticky top-0 z-(--z-sticky) flex min-h-14 shrink-0 items-center justify-between gap-4 border-line-hairline border-b bg-overlay px-7 pr-14">
            <div className="flex min-w-0 items-center gap-2.5">
              {ActiveIcon && (
                <motion.span
                  key={current}
                  aria-hidden
                  initial={{ scale: 0.82, rotate: -10, opacity: 0.6 }}
                  animate={{ scale: 1, rotate: 0, opacity: 1 }}
                  transition={spring.snap}
                  className="lumi-settings-badge grid size-7 shrink-0 place-items-center rounded-row border border-line-hairline bg-accent-soft text-accent-text"
                >
                  {activeSection?.id === "java" ? (
                    <LumiIcon name="coffee" active className="lumi-kinetic-coffee size-4" />
                  ) : (
                    <ActiveIcon className="size-4" />
                  )}
                </motion.span>
              )}
              <h2 className="truncate font-semibold text-lg tracking-tight text-fg">{label}</h2>
            </div>
            {headerAction}
            <IconButton
              label={t("settings.close")}
              onClick={onClose}
              className="group/close absolute top-3 right-3"
              data-dialog-close
            >
              <X className="lumi-icon-close size-4" aria-hidden />
            </IconButton>
          </div>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            <motion.div
              key={current}
              className="flex min-w-0 flex-col gap-6 px-7 pt-6 pb-8"
              initial={{ opacity: 0, y: 4 }}
              animate={{
                opacity: 1,
                y: 0,
                transition: { duration: duration.toggle, ease: ease.out },
              }}
            >
              {children}
            </motion.div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
