import { Check, Plus, RefreshCw, ShieldCheck, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { duration, ease } from "@/lib/motion";
import { useAccountStore } from "@/stores/accounts";
import { PlayerHead } from "../PlayerHead";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { IconButton } from "../ui/IconButton";
import { AccountForm } from "./AccountForm";
import { AccountSecurityDialog } from "./AccountSecurityDialog";
import { SkinControls, SkinPreview } from "./SkinPanel";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getClientRects().length > 0,
  );
}

function focusFirst(panel: HTMLElement) {
  if (panel.contains(document.activeElement)) return;
  const items = focusables(panel);
  const target =
    items.find((el) => el.hasAttribute("data-autofocus")) ??
    items.find((el) => !el.hasAttribute("data-dialog-close")) ??
    items[0] ??
    panel;
  target.focus({ preventScroll: true });
}

/** Microsoft 登录、账户安全透明中心与 4B 全窗融化皮肤/披风圣殿（首次打开按需加载）。 */
export function AccountDialogs() {
  return (
    <>
      <AddAccountDialog />
      <SkinDialog />
      <AccountSecurityDialog />
    </>
  );
}

function AddAccountDialog() {
  const { t } = useTranslation();
  const open = useAccountStore((s) => s.addOpen);
  const setOpen = useAccountStore((s) => s.setAddOpen);
  const reason = useAccountStore((s) => s.loginReason);
  const cancel = useAccountStore((s) => s.cancelMicrosoft);
  const close = () => {
    cancel();
    setOpen(false);
  };

  return (
    <Dialog open={open} onClose={close} title={t("account.addTitle")} wide>
      {open && <AccountForm reason={reason} onDone={() => setOpen(false)} />}
    </Dialog>
  );
}

function SkinDialog() {
  const { t } = useTranslation();
  const accountId = useAccountStore((s) => s.skinFor);
  const accounts = useAccountStore((s) => s.accounts);
  const selected = useAccountStore((s) => s.selected);
  const health = useAccountStore((s) => s.health);
  const securityOpen = useAccountStore((s) => s.securityOpen);
  const addOpen = useAccountStore((s) => s.addOpen);
  const openSkin = useAccountStore((s) => s.openSkin);
  const select = useAccountStore((s) => s.select);
  const prewarm = useAccountStore((s) => s.prewarm);
  const setAddOpen = useAccountStore((s) => s.setAddOpen);
  const setSecurityOpen = useAccountStore((s) => s.setSecurityOpen);

  const account = accounts.find((a) => a.id === accountId) ?? null;
  const open = accountId !== null && account !== null;
  const [refreshing, setRefreshing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(() => openSkin(null));
  closeRef.current = () => openSkin(null);
  const nestedOpenRef = useRef(false);
  nestedOpenRef.current = securityOpen || addOpen;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (panelRef.current) focusFirst(panelRef.current);
    const onKeyDown = (event: KeyboardEvent) => {
      if (nestedOpenRef.current) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        closeRef.current();
        return;
      }
      const panel = panelRef.current;
      if (event.key !== "Tab" || !panel) return;
      const items = focusables(panel);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const inside = panel.contains(document.activeElement);
      if (event.shiftKey && (!inside || document.activeElement === first)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  const accountHealth = account ? health[account.id]?.status : undefined;
  const healthTone =
    accountHealth === "ready"
      ? "bg-success"
      : accountHealth === "needsRelogin" || accountHealth === "networkError"
        ? "bg-danger"
        : "bg-fg-muted";
  const healthLabel =
    accountHealth === "ready"
      ? t("security.healthStatus.ready")
      : accountHealth === "needsRelogin"
        ? t("security.healthStatus.needsRelogin")
        : accountHealth === "networkError"
          ? t("security.healthStatus.networkError")
          : t("home.dock.ready");

  const handleRefresh = async () => {
    if (!account || refreshing) return;
    setRefreshing(true);
    try {
      await prewarm(account.id);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <AnimatePresence>
      {open && account && (
        <motion.div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("skin.title", { name: account.name })}
          tabIndex={-1}
          data-hero-tone=""
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: duration.enter, ease: ease.out } }}
          exit={{ opacity: 0, transition: { duration: duration.press, ease: ease.in } }}
          onClick={(e) => {
            if (e.target === e.currentTarget) openSkin(null);
          }}
          className="fixed inset-0 z-(--z-dialog) flex flex-col overflow-hidden bg-bg/72 outline-none backdrop-blur-2xl"
        >
          {/* 顶部轻量标题与关闭按钮 */}
          <div className="mx-auto flex w-full max-w-[1220px] shrink-0 items-center justify-between gap-4 px-8 pt-6 pb-3">
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden
                className="size-2.5 shrink-0 rounded-full bg-accent shadow-[0_0_12px_var(--glow)]"
              />
              <h2 className="truncate font-semibold text-fg text-lg tracking-tight">
                {t("skin.title", { name: account.name })}
              </h2>
            </div>
            <IconButton
              label={t("dialog.close")}
              onClick={() => openSkin(null)}
              className="group/close"
              data-dialog-close
            >
              <X className="lumi-icon-close size-4" aria-hidden />
            </IconButton>
          </div>

          {/* 4B 三列融化空间布局：左账号状态浮板 · 中透明 3D 舞台 · 右皮肤披风操控浮板 */}
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) openSkin(null);
            }}
            className="mx-auto grid min-h-0 w-full max-w-[1220px] flex-1 grid-cols-1 items-center gap-6 overflow-y-auto px-8 pb-8 lg:grid-cols-[296px_minmax(0,1fr)_360px]"
          >
            {/* 左侧浮板：当前账号、会话健康度、快捷切换与安全中心 */}
            <aside className="lumi-spatial-slab flex flex-col gap-4 rounded-dialog border border-line p-5">
              <div className="flex items-center gap-3">
                <PlayerHead
                  name={account.name}
                  className="size-11 shrink-0 rounded-row ring-1 ring-line-hairline"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-base text-fg">{account.name}</div>
                  <div className="text-fg-muted text-xs">{t("account.microsoft.label")}</div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-row border border-line-hairline bg-control-track px-3 py-2">
                <span className="flex min-w-0 items-center gap-2 text-xs">
                  <span aria-hidden className={`size-2 shrink-0 rounded-full ${healthTone}`} />
                  <span className="truncate text-fg">{healthLabel}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  disabled={refreshing}
                  aria-label={t("account.refreshSession")}
                  className="inline-flex shrink-0 items-center gap-1 rounded-control px-2 py-1 text-accent-text text-xs transition-[background-color,scale] duration-(--motion-press) hover:bg-surface-hover active:scale-97 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`size-3.5 ${refreshing ? "animate-spin" : ""}`}
                    aria-hidden
                  />
                  {t("account.refreshSession")}
                </button>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-fg-muted text-xs">{t("account.list")}</span>
                  <button
                    type="button"
                    onClick={() => setAddOpen(true)}
                    className="inline-flex items-center gap-1 rounded-control px-2 py-0.5 text-accent-text text-xs transition-[background-color,scale] duration-(--motion-press) hover:bg-surface-hover active:scale-97"
                  >
                    <Plus className="size-3.5" aria-hidden />
                    {t("account.add")}
                  </button>
                </div>
                <div className="flex max-h-40 flex-col gap-1 overflow-y-auto pr-0.5">
                  {accounts.map((item) => {
                    const current = item.id === account.id;
                    const active = item.id === selected;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          void select(item.id);
                          openSkin(item.id);
                        }}
                        className={`flex items-center gap-2.5 rounded-row px-2.5 py-2 text-left text-xs transition-[background-color,color,scale] duration-(--motion-press) active:scale-[0.985] ${
                          current
                            ? "bg-accent-soft font-medium text-accent-text"
                            : "text-fg hover:bg-surface-hover"
                        }`}
                      >
                        <PlayerHead name={item.name} className="size-6 shrink-0 rounded-badge" />
                        <span className="min-w-0 flex-1 truncate">{item.name}</span>
                        {active && <Check className="size-3.5 shrink-0 text-accent" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <Button variant="secondary" size="sm" onClick={() => setSecurityOpen(true)}>
                <ShieldCheck className="size-4 text-accent" aria-hidden />
                {t("security.open")}
              </Button>
            </aside>

            {/* 中央：完全融入世界氛围的无边框 3D 角色舞台 */}
            <div className="flex items-center justify-center">
              <SkinPreview
                account={account}
                width={300}
                height={420}
                showWorkshopControls
                transparentStage
              />
            </div>

            {/* 右侧浮板：皮肤、披风与影棚灯光控制 */}
            <section className="lumi-spatial-slab max-h-full overflow-y-auto rounded-dialog border border-line p-5">
              <SkinControls account={account} />
            </section>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
