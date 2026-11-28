import { ArrowUpCircle, ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAccountStore, useCurrentAccount } from "@/stores/accounts";
import { useAppStore } from "@/stores/app";
import { useUpdateStore } from "@/stores/updates";

/**
 * 首页 3.0 · 事件驱动诊断微胶囊（GTA 6 原则：一切正常时 0 常驻角标）：
 * 仅在有可用更新或正版令牌需要关注时，于右上安全位轻浮最多 2 枚液态玻璃微胶囊，处理即隐。
 */
export function TelemetryPills({ dimmed = false }: { dimmed?: boolean }) {
  const { t } = useTranslation();
  const openSettings = useAppStore((s) => s.openSettings);
  const updateStatus = useUpdateStore((s) => s.status);
  const currentAccount = useCurrentAccount();
  const setAccountMenuOpen = useAccountStore((s) => s.setMenuOpen);
  const setAddAccountOpen = useAccountStore((s) => s.setAddOpen);
  const accountHealth = useAccountStore((s) =>
    currentAccount ? s.health[currentAccount.id]?.status : undefined,
  );

  const hasUpdate = updateStatus.kind === "available" || updateStatus.kind === "handoff";
  const accountNeedsAttention =
    !currentAccount || accountHealth === "needsRelogin" || accountHealth === "networkError";

  if (!hasUpdate && !accountNeedsAttention) return null;

  return (
    <div
      className={`pointer-events-auto absolute top-4 right-[clamp(24px,4vw,48px)] z-(--z-sticky) flex flex-wrap items-center justify-end gap-2 transition-opacity duration-(--motion-enter) ${
        dimmed ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      {accountNeedsAttention && (
        <button
          type="button"
          onClick={() => (currentAccount ? setAccountMenuOpen(true) : setAddAccountOpen(true))}
          className="lumi-glass-subtle inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-control border border-hero-chip-line/70 px-3 text-2xs font-medium text-on-hero transition-colors duration-(--motion-press) hover:border-line-accent"
        >
          <ShieldAlert className="size-3.5 text-warning" aria-hidden />
          <span>{currentAccount ? t("home.dock.needsAuth") : t("home.dock.noAccount")}</span>
        </button>
      )}
      {hasUpdate && (
        <button
          type="button"
          onClick={() => openSettings("about")}
          className="lumi-glass-subtle inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-control border border-line-accent/65 px-3 text-2xs font-medium text-on-hero transition-colors duration-(--motion-press) hover:border-line-accent"
        >
          <ArrowUpCircle className="size-3.5 text-accent" aria-hidden />
          <span>{t("home.quickStrip.updateAvailable")}</span>
        </button>
      )}
    </div>
  );
}
