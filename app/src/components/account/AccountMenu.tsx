import {
  Check,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Shirt,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountHealthStatus, AccountView } from "@/lib/bindings";
import { duration, ease, spring } from "@/lib/motion";
import { useAccountStore, useCurrentAccount, useSkin } from "@/stores/accounts";
import { PlayerHead } from "../PlayerHead";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { Tag } from "../ui/Tag";
import { Tooltip } from "../ui/Tooltip";

const SkinFigure = lazy(async () => ({
  default: (await import("./SkinFigure")).SkinFigure,
}));

function healthDotClass(status: AccountHealthStatus | undefined): string {
  switch (status) {
    case "ready":
      return "bg-success";
    case "needsRelogin":
    case "networkError":
      return "bg-warning";
    case "verifying":
      return "bg-accent animate-pulse";
    default:
      return "bg-fg-muted/45";
  }
}

/**
 * 右上角的账号胶囊（像素头像 + 名字 + 账号类型）和点开的账号弹层：
 * 上面是 2D 人物、名字、会话健康、皮肤与安全中心入口；下面是切换账号、二次确认退出和添加账号。
 */
export function AccountMenu({
  immersive = false,
  iconOnly = false,
}: {
  immersive?: boolean;
  iconOnly?: boolean;
}) {
  const { t } = useTranslation();
  const current = useCurrentAccount();
  const skin = useSkin(current);
  const open = useAccountStore((s) => s.menuOpen);
  const setOpen = useAccountStore((s) => s.setMenuOpen);
  const setAddOpen = useAccountStore((s) => s.setAddOpen);
  const prewarm = useAccountStore((s) => s.prewarm);
  const healthStatus = useAccountStore((s) => (current ? s.health[current.id]?.status : undefined));
  const needsAttention = Boolean(
    current && (healthStatus === "needsRelogin" || healthStatus === "networkError"),
  );
  const [refreshing, setRefreshing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const handleRefreshSession = async () => {
    if (!current || refreshing) return;
    setRefreshing(true);
    try {
      const next = await prewarm(current.id);
      if (!next || next.status === "needsRelogin") {
        setOpen(false);
        setAddOpen(true);
      }
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);

  const name = current?.name ?? t("account.signInShort");
  const triggerAriaLabel = current
    ? needsAttention
      ? `${name} · ${t("home.dock.needsAuth")}`
      : `${name} · ${t("account.microsoft.label")}`
    : t("account.signInShort");
  const tooltipLabel = current
    ? needsAttention
      ? `${name} · ${t("home.dock.needsAuth")}`
      : `${name} · ${t("account.menu")}`
    : t("account.signInShort");

  const triggerButton = iconOnly ? (
    <button
      type="button"
      aria-label={triggerAriaLabel}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={() => (current ? setOpen(!open) : setAddOpen(true))}
      className={`lumi-melted-icon group/avatar relative grid size-9 place-items-center rounded-icon ${
        open ? "is-active" : ""
      } ${
        current
          ? ""
          : immersive
            ? "text-on-hero-muted hover:text-on-hero"
            : "text-accent hover:text-accent-hover"
      }`}
    >
      {current ? (
        <span className="lumi-avatar-tilt relative inline-flex shrink-0">
          <span
            className={`block size-[30px] overflow-hidden rounded-full ring-1 ${
              needsAttention
                ? "ring-warning"
                : immersive
                  ? "ring-hero-chip-line/80"
                  : "ring-line-strong"
            }`}
          >
            <PlayerHead name={current.name} skin={skin} className="size-full rounded-none" />
          </span>
          <span
            aria-hidden
            className={`absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ${
              immersive ? "ring-hero-scrim/90" : "ring-surface"
            } ${healthDotClass(healthStatus)}`}
          />
        </span>
      ) : (
        <LogIn className="size-[18px]" aria-hidden />
      )}
    </button>
  ) : (
    <button
      type="button"
      aria-label={triggerAriaLabel}
      title={current && needsAttention ? t("home.dock.needsAuth") : undefined}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={() => (current ? setOpen(!open) : setAddOpen(true))}
      className={`relative flex h-9 items-center rounded-control transition-[background-color,border-color,color,box-shadow] duration-(--motion-press) ${
        current
          ? immersive
            ? `lumi-glass-subtle gap-2 border pr-3 pl-1 text-on-hero text-sm hover:border-line-accent ${
                needsAttention ? "border-warning/75" : "border-hero-chip-line/70"
              } ${open ? "border-line-accent bg-hero-chip-hover" : "hover:bg-hero-chip-hover"}`
            : `gap-2 border pr-3 pl-1 text-fg text-sm shadow-raised hover:bg-surface-hover ${
                needsAttention ? "border-warning/70" : "border-line"
              } ${open ? "bg-surface-hover" : "bg-surface"}`
          : immersive
            ? "lumi-glass-subtle gap-1.5 border border-line-accent bg-accent/20 px-3 font-medium text-on-hero text-xs shadow-raised hover:bg-accent/30"
            : "gap-1.5 border border-line-accent bg-accent-soft px-3 font-medium text-accent-text text-xs shadow-raised hover:bg-accent/22"
      }`}
    >
      {current ? (
        <>
          <span className="relative inline-flex shrink-0">
            <PlayerHead name={current.name} skin={skin} className="size-[30px] rounded-icon" />
            <span
              aria-hidden
              className={`absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ${
                immersive ? "ring-hero-scrim/90" : "ring-surface"
              } ${healthDotClass(healthStatus)}`}
            />
          </span>
          <span className="max-w-28 truncate font-medium">{name}</span>
        </>
      ) : (
        <>
          <LogIn className="size-3.5 shrink-0 text-accent" aria-hidden />
          <span className="whitespace-nowrap">{name}</span>
        </>
      )}
    </button>
  );

  return (
    <div ref={rootRef} className="relative">
      {iconOnly ? (
        <Tooltip label={tooltipLabel} side="bottom">
          {triggerButton}
        </Tooltip>
      ) : (
        triggerButton
      )}
      <AnimatePresence>
        {open && current && (
          <motion.div
            role="dialog"
            aria-label={t("account.menu")}
            className="absolute top-full right-0 z-(--z-popover) mt-1.5 w-80 origin-top-right overflow-hidden rounded-panel border border-line bg-overlay text-fg shadow-overlay"
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: spring.sheet }}
            exit={{
              opacity: 0,
              transition: { duration: duration.press, ease: ease.in },
              pointerEvents: "none",
            }}
          >
            <CurrentCard key={current.id} account={current} skin={skin} />
            {needsAttention && (
              <div className="flex items-center justify-between gap-2 border-warning/30 border-t bg-warning-soft px-4 py-2 text-xs">
                <span className="flex min-w-0 items-center gap-1.5 text-fg">
                  <ShieldAlert className="size-3.5 shrink-0 text-warning" aria-hidden />
                  <span className="truncate">{t("home.dock.needsAuth")}</span>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={refreshing}
                  onClick={() => void handleRefreshSession()}
                >
                  <RefreshCw className={`size-3 ${refreshing ? "animate-spin" : ""}`} aria-hidden />
                  {t("account.refreshSession")}
                </Button>
              </div>
            )}
            <AccountList currentId={current.id} />
            <div className="border-line border-t p-2">
              <Button
                variant="ghost"
                className="w-full justify-start"
                onClick={() => setAddOpen(true)}
              >
                <Plus className="size-4" aria-hidden />
                {t("account.add")}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** 弹层上半：2D 人物、名字、皮肤工坊与安全中心入口。 */
function CurrentCard({ account, skin }: { account: AccountView; skin: string | null }) {
  const { t } = useTranslation();
  const openSkin = useAccountStore((s) => s.openSkin);
  const setSecurityOpen = useAccountStore((s) => s.setSecurityOpen);
  const healthStatus = useAccountStore((s) => s.health[account.id]?.status);
  return (
    <div className="flex items-center gap-4 p-4">
      <div className="grid h-36 w-20 shrink-0 place-items-center rounded-panel bg-surface-2">
        {skin ? (
          <Suspense fallback={<PlayerHead name={account.name} className="size-12" />}>
            <SkinFigure skin={skin} model={account.skinModel} className="h-32" />
          </Suspense>
        ) : (
          <PlayerHead name={account.name} className="size-12" />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <p className="w-full truncate font-semibold text-base">{account.name}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Tag className="flex items-center gap-1">
            <span className={`size-1.5 rounded-full ${healthDotClass(healthStatus)}`} aria-hidden />
            {t("account.microsoft.label")}
          </Tag>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={() => openSkin(account.id)}>
            <Shirt className="size-3.5" aria-hidden />
            {t("skin.preview")}
          </Button>
          <IconButton label={t("security.open")} size="sm" onClick={() => setSecurityOpen(true)}>
            <ShieldCheck className="size-3.5 text-accent" aria-hidden />
          </IconButton>
        </div>
      </div>
    </div>
  );
}

/** 切换 Microsoft 账号（退出采用轻量两次点击确认）。 */
function AccountList({ currentId }: { currentId: string }) {
  const { t } = useTranslation();
  const accounts = useAccountStore((s) => s.accounts);
  const select = useAccountStore((s) => s.select);
  const remove = useAccountStore((s) => s.remove);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmRemoveId) return;
    const timer = window.setTimeout(() => setConfirmRemoveId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmRemoveId]);

  return (
    <div className="border-line border-t p-2">
      <p className="px-2 pt-1 pb-1.5 text-fg-muted text-xs">{t("account.list")}</p>
      <ul className="flex max-h-60 flex-col gap-0.5 overflow-y-auto">
        {accounts.map((account) => (
          <AccountRow
            key={account.id}
            account={account}
            selected={account.id === currentId}
            confirming={confirmRemoveId === account.id}
            onSelect={() => {
              setConfirmRemoveId(null);
              void select(account.id);
            }}
            onRequestRemove={() => setConfirmRemoveId(account.id)}
            onConfirmRemove={() => {
              setConfirmRemoveId(null);
              void remove(account.id);
            }}
          />
        ))}
      </ul>
    </div>
  );
}

function AccountRow({
  account,
  selected,
  confirming,
  onSelect,
  onRequestRemove,
  onConfirmRemove,
}: {
  account: AccountView;
  selected: boolean;
  confirming: boolean;
  onSelect: () => void;
  onRequestRemove: () => void;
  onConfirmRemove: () => void;
}) {
  const { t } = useTranslation();
  const skin = useSkin(account);
  const status = useAccountStore((s) => s.health[account.id]?.status);
  return (
    <li
      className={`group flex items-center gap-1 rounded-row pr-1 transition-colors duration-(--motion-press) ${
        selected ? "bg-accent-soft" : "hover:bg-surface-hover"
      }`}
    >
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left"
      >
        <PlayerHead name={account.name} skin={skin} className="size-7" />
        <span
          className={`min-w-0 flex-1 truncate text-sm ${selected ? "font-medium text-accent" : ""}`}
        >
          {account.name}
        </span>
        <span className={`size-1.5 shrink-0 rounded-full ${healthDotClass(status)}`} aria-hidden />
      </button>
      {confirming ? (
        <button
          type="button"
          onClick={onConfirmRemove}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-control bg-danger px-2 font-medium text-2xs text-on-danger"
        >
          <Check className="size-3" aria-hidden />
          {t("account.confirmSignOut")}
        </button>
      ) : (
        <IconButton
          label={t("account.signOut")}
          size="sm"
          danger
          className="opacity-70 transition-opacity hover:opacity-100 focus-visible:opacity-100"
          onClick={onRequestRemove}
        >
          <LogOut className="size-3.5" aria-hidden />
        </IconButton>
      )}
    </li>
  );
}
