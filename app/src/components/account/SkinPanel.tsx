import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Ban,
  Camera,
  ExternalLink,
  Layers,
  Moon,
  Orbit,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sun,
  Upload,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { unwrap } from "@/lib/api";
import { type AccountView, commands, type SkinModel } from "@/lib/bindings";
import { logError, reportError } from "@/lib/report";
import { useAccountStore, useCape, useSkin } from "@/stores/accounts";
import { useAppStore, useEffectsLevel } from "@/stores/app";
import { PlayerHead } from "../PlayerHead";
import { Button } from "../ui/Button";
import { ChoiceCard } from "../ui/ChoiceCard";
import { HoverHint } from "../ui/HoverCard";
import { IconButton } from "../ui/IconButton";
import { Segmented } from "../ui/Segmented";
import { Tag } from "../ui/Tag";
import { ToggleIconButton } from "../ui/ToggleIconButton";
import { SkinFigure } from "./SkinFigure";
import type { SkinLighting, SkinPose } from "./SkinViewer3D";

// 3D 预览（three.js 很大）只在这里用到，第一次打开时才加载
const SkinViewer3D = lazy(() => import("./SkinViewer3D"));

type UploadModelChoice = "auto" | SkinModel;

const POSES: readonly SkinPose[] = ["idle", "walk", "wave", "run"];

const LIGHTING_OPTIONS: readonly {
  value: SkinLighting;
  icon: typeof Sparkles;
}[] = [
  { value: "studio", icon: Sparkles },
  { value: "daylight", icon: Sun },
  { value: "twilight", icon: Moon },
];

const LIGHTING_BACKDROP: Record<SkinLighting, string> = {
  studio: "bg-linear-to-b from-surface-2/85 via-surface-recessed to-surface-recessed",
  daylight: "bg-linear-to-b from-sky-top/75 via-sky-bottom/35 to-surface-2/90",
  twilight: "bg-linear-to-b from-sky-bottom/75 via-surface-recessed to-bg",
};

/** 像素级官方披风正面缩略图（截取标准 64×32 贴图的 (1,1,10,16) 正面区域） */
function CapeThumb({ hash }: { hash: string }) {
  const url = useCape(hash);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!url || !canvasRef.current) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled || !canvasRef.current) return;
      const ctx = canvasRef.current.getContext("2d");
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, 10, 16);
      // 标准披风 64×32 及高清倍数（128×64 等）按比例换算，远古 22×17 同样落在 (1,1,10,16)
      const unit = img.width >= 64 ? img.width / 64 : 1;
      ctx.drawImage(img, unit, unit, unit * 10, unit * 16, 0, 0, 10, 16);
    };
    img.onerror = () => logError("cape thumb decode failed", "渲染披风缩略图");
    img.src = url;
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (!url) {
    return (
      <span
        aria-hidden
        className="lumi-skeleton h-9 w-6 shrink-0 rounded-badge bg-surface-hover/80"
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={10}
      height={16}
      aria-hidden
      className="h-9 w-6 shrink-0 rounded-badge bg-placeholder lumi-image-lift ring-line-hairline [image-rendering:pixelated]"
    />
  );
}

/** 体型可视化极简矢量剪影（直观区分 4px 宽臂 Steve 与 3px 细臂 Alex） */
function BodySilhouette({ choice }: { choice: UploadModelChoice }) {
  if (choice === "auto") {
    return <Sparkles className="size-4 shrink-0" aria-hidden />;
  }
  const armW = choice === "classic" ? 3.4 : 2.3;
  const leftArmX = choice === "classic" ? 2.4 : 3.5;
  const rightArmX = 14.2;
  return (
    <svg viewBox="0 0 20 20" className="size-4 shrink-0" fill="currentColor" aria-hidden>
      <rect x="7" y="1.5" width="6" height="5.5" rx="1" />
      <rect x="6.5" y="7.8" width="7" height="6.8" rx="0.9" />
      <rect x={leftArmX} y="7.8" width={armW} height="6.4" rx="0.8" opacity="0.88" />
      <rect x={rightArmX} y="7.8" width={armW} height="6.4" rx="0.8" opacity="0.88" />
      <rect x="6.8" y="15.2" width="2.9" height="3.6" rx="0.7" opacity="0.72" />
      <rect x="10.3" y="15.2" width="2.9" height="3.6" rx="0.7" opacity="0.72" />
    </svg>
  );
}

/**
 * 皮肤与披风工坊 3.0 · 旗舰 3D 角色舞台：
 * - 默认英雄 3/4 侧身自然呼吸姿态（静止，不自动旋转），支持 360° 手动拖拽旋转与滚轮缩放；
 * - 底部悬浮 `lumi-mat-float` 工坊控制坞：4 种动作、3 档影棚灯光、外层装饰切换、自动旋转开关、平滑重置视角与透明高清 3D PNG 导出；
 * - 流畅模式自动优雅回退 2D 正反面像素立绘。
 */
export function SkinPreview({
  account,
  width = 200,
  height = 300,
  className = "bg-placeholder",
  showWorkshopControls = false,
  transparentStage = false,
}: {
  account: AccountView;
  width?: number;
  height?: number;
  /** 底色：引导页里是透明舞台，工坊里由灯光氛围接管 */
  className?: string;
  showWorkshopControls?: boolean;
  /** 4B 全窗融化圣殿模式下关闭外框与不透明影棚底，使角色直接立于世界背景前 */
  transparentStage?: boolean;
}) {
  const { t } = useTranslation();
  const skin = useSkin(account);
  const activeCape = account.capes.find((c) => c.active);
  const cape = useCape(activeCape?.hash);
  const effects = useEffectsLevel();
  const reduceMotion = useAppStore((s) => s.settings?.appearance.reduceMotion ?? false);

  const [pose, setPose] = useState<SkinPose>("idle");
  const [lighting, setLighting] = useState<SkinLighting>("studio");
  const [outerLayer, setOuterLayer] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [exporting, setExporting] = useState(false);

  const captureRef = useRef<(() => string | null) | null>(null);
  const handleCaptureReady = useCallback((fn: (() => string | null) | null) => {
    captureRef.current = fn;
  }, []);

  const exportRenderPng = async () => {
    const capture = captureRef.current;
    if (!capture || exporting) return;
    setExporting(true);
    try {
      const dataUrl = capture();
      if (!dataUrl) return;
      const safeName = account.name.replace(/[^\p{L}\p{N}_-]+/gu, "_") || "lumi-skin";
      const saved = unwrap(await commands.worldsSaveShareCard(`${safeName}-3d-skin.png`, dataUrl));
      if (saved) {
        toast.success(t("skin.exportedPng"));
      }
    } catch (error: unknown) {
      reportError(error, "导出 3D 皮肤渲染图");
    } finally {
      setExporting(false);
    }
  };

  // 非工坊模式（如首次运行引导页舞台）：保持通透无多余边框与工具条
  if (!showWorkshopControls) {
    const simpleBox = `grid shrink-0 place-items-center overflow-hidden rounded-panel ${
      className.includes("bg-transparent") ? className : `border border-line-hairline ${className}`
    }`;
    if (!account.hasSkin || !skin) {
      return (
        <div className={`${simpleBox} gap-3 p-4 text-center`} style={{ width, height }}>
          <PlayerHead name={account.name} className="size-16" />
          <p className="text-fg-muted text-xs">{t("skin.none")}</p>
        </div>
      );
    }
    return (
      <div className={simpleBox} style={{ width, height }}>
        {effects === "lite" ? (
          <div className="flex items-end justify-center gap-4">
            <SkinFigure skin={skin} model={account.skinModel} className="h-44" />
            <SkinFigure skin={skin} model={account.skinModel} side="back" className="h-44" />
          </div>
        ) : (
          <Suspense
            fallback={<SkinFigure skin={skin} model={account.skinModel} className="h-48" />}
          >
            <SkinViewer3D
              skin={skin}
              cape={cape}
              model={account.skinModel}
              width={width}
              height={height}
              still={reduceMotion}
              pose="idle"
              lighting="studio"
              autoRotate={false}
            />
          </Suspense>
        )}
      </div>
    );
  }

  // 旗舰 3D 角色工坊舞台（宽敞影棚比例，确保 2 列弹窗内零挤压）
  const stageWidth = Math.max(width, 236);
  const stageHeight = Math.max(height, 368);
  const dockReserve = effects === "lite" ? 0 : 76;
  const canvasHeight = stageHeight - dockReserve;

  const stageShellClass = transparentStage
    ? "border-0 bg-transparent shadow-none"
    : `border border-line-hairline ${LIGHTING_BACKDROP[lighting]}`;

  if (!account.hasSkin || !skin) {
    return (
      <div
        className={`relative flex shrink-0 flex-col items-center justify-center gap-3 overflow-hidden rounded-panel p-4 text-center ${stageShellClass}`}
        style={{ width: stageWidth, height: stageHeight }}
      >
        <PlayerHead name={account.name} className="size-16" />
        <p className="text-fg-muted text-xs">{t("skin.none")}</p>
      </div>
    );
  }

  return (
    <div
      className={`relative flex shrink-0 flex-col overflow-hidden rounded-panel ${stageShellClass}`}
      style={{ width: stageWidth, height: stageHeight }}
    >
      {/* 顶部柔和影棚主光晕 */}
      {!transparentStage && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-44 opacity-80"
          style={{
            background:
              "radial-gradient(ellipse 80% 65% at 50% 10%, color-mix(in oklch, var(--accent) 18%, transparent) 0%, transparent 74%)",
          }}
        />
      )}

      {/* 顶部极轻操控提示 */}
      {effects !== "lite" && (
        <div className="pointer-events-none absolute inset-x-2.5 top-2 z-10 flex items-center justify-center">
          <span className="rounded-pill lumi-mat-float px-2.5 py-0.5 text-2xs text-fg-muted">
            {t("skin.dragHint")}
          </span>
        </div>
      )}

      {/* 舞台中心：3D 角色 + 脚底聚光灯环 */}
      <div
        className="relative flex w-full items-center justify-center pt-4"
        style={{ height: canvasHeight }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute right-7 bottom-3 left-7 h-7 rounded-pill"
          style={{
            background:
              "radial-gradient(ellipse at center, color-mix(in oklch, var(--accent) 36%, transparent) 0%, color-mix(in oklch, var(--bg) 38%, transparent) 55%, transparent 76%)",
          }}
        />
        {effects === "lite" ? (
          <div className="relative flex items-end justify-center gap-4">
            <SkinFigure skin={skin} model={account.skinModel} className="h-44" />
            <SkinFigure skin={skin} model={account.skinModel} side="back" className="h-44" />
          </div>
        ) : (
          <Suspense
            fallback={<SkinFigure skin={skin} model={account.skinModel} className="h-48" />}
          >
            <SkinViewer3D
              skin={skin}
              cape={cape}
              model={account.skinModel}
              width={stageWidth}
              height={canvasHeight - 16}
              still={reduceMotion}
              pose={pose}
              lighting={lighting}
              autoRotate={autoRotate}
              outerLayer={outerLayer}
              resetSignal={resetSignal}
              onCaptureReady={handleCaptureReady}
            />
          </Suspense>
        )}
      </div>

      {/* 底部悬浮液态光学玻璃工坊控制坞 */}
      {effects !== "lite" && (
        <div className="lumi-mat-float absolute inset-x-2 bottom-2 z-10 flex flex-col gap-1.5 rounded-panel p-1.5">
          {/* 行 1：动作姿态胶囊 */}
          <Segmented<SkinPose>
            label={t("skin.poseLabel")}
            size="sm"
            fullWidth
            value={pose}
            onChange={setPose}
            options={POSES.map((p) => ({ value: p, label: t(`skin.pose.${p}`) }))}
          />

          {/* 行 2：灯光氛围 + 外层贴图 / 自动旋转 / 重置视角 / 导出高清图 */}
          <div className="flex items-center justify-between gap-1">
            <Segmented<SkinLighting>
              label={t("skin.lightingLabel")}
              size="sm"
              iconOnly
              value={lighting}
              onChange={setLighting}
              options={LIGHTING_OPTIONS.map(({ value, icon: Icon }) => ({
                value,
                label: t(`skin.lighting.${value}`),
                icon: <Icon className="size-3.5" aria-hidden />,
              }))}
            />

            <span aria-hidden className="h-3.5 w-px bg-line-subtle" />

            <div className="flex items-center gap-0.5">
              <ToggleIconButton
                label={t("skin.outerLayer")}
                on={outerLayer}
                onChange={setOuterLayer}
              >
                <Layers className="size-3.5" aria-hidden />
              </ToggleIconButton>

              <ToggleIconButton
                label={t("skin.autoRotate")}
                on={autoRotate}
                disabled={reduceMotion}
                onChange={setAutoRotate}
              >
                <Orbit className="size-3.5" aria-hidden />
              </ToggleIconButton>

              <HoverHint hint={t("skin.resetView")}>
                <button
                  type="button"
                  aria-label={t("skin.resetView")}
                  onClick={() => setResetSignal((n) => n + 1)}
                  className="grid size-7 place-items-center rounded-pill text-fg-muted transition-colors duration-(--motion-press) hover:bg-surface-hover/70 hover:text-fg"
                >
                  <RotateCcw className="size-3.5" aria-hidden />
                </button>
              </HoverHint>

              <HoverHint hint={t("skin.exportPng")}>
                <button
                  type="button"
                  aria-label={t("skin.exportPng")}
                  disabled={exporting}
                  onClick={() => void exportRenderPng()}
                  className="grid size-7 place-items-center rounded-pill text-fg-muted transition-colors duration-(--motion-press) hover:bg-hover hover:text-fg disabled:opacity-40"
                >
                  <Camera className="size-3.5" aria-hidden />
                </button>
              </HoverHint>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 官方皮肤上传、体型可视化选择、档案同步状态与官方披风画廊检查器。 */
export function SkinControls({ account }: { account?: AccountView | null }) {
  const { t } = useTranslation();
  const skin = useSkin(account);
  const skinBusy = useAccountStore((s) => s.skinBusy);
  const health = useAccountStore((s) => (account ? s.health[account.id] : undefined));
  const refreshProfile = useAccountStore((s) => s.refreshProfile);
  const uploadSkin = useAccountStore((s) => s.uploadSkin);
  const resetSkin = useAccountStore((s) => s.resetSkin);
  const setCape = useAccountStore((s) => s.setCape);
  const [uploadModel, setUploadModel] = useState<UploadModelChoice>("auto");
  const [dragActive, setDragActive] = useState(false);

  if (!account) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-fg-muted text-sm">{t("skin.official")}</p>
        <Button
          variant="outline"
          onClick={() =>
            openUrl("https://www.minecraft.net/msaprofile/mygames/editprofile").catch(
              (error: unknown) => reportError(error, "打开 Minecraft 皮肤管理"),
            )
          }
        >
          <ExternalLink className="size-4" aria-hidden />
          {t("skin.openOfficial")}
        </Button>
      </div>
    );
  }

  const activeCape = account.capes.find((c) => c.active);
  const healthStatus = health?.status ?? "ready";
  const statusDotClass =
    healthStatus === "ready"
      ? "bg-success"
      : healthStatus === "needsRelogin" || healthStatus === "networkError"
        ? "bg-warning"
        : "bg-accent";

  return (
    <div className="flex flex-col gap-3.5">
      {/* Microsoft 官方档案同步状态卡 */}
      <div className="flex items-center gap-2.5 rounded-panel lumi-mat-well px-3 py-2">
        <PlayerHead name={account.name} skin={skin} className="size-8 shrink-0 rounded-row" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={`size-1.5 shrink-0 rounded-pill ${statusDotClass}`} aria-hidden />
            <span className="truncate font-medium text-xs text-fg">{t("skin.syncStatus")}</span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            <span className="text-2xs text-fg-muted">{t("skin.currentModel")}</span>
            <Tag tone="accent">{t(`skin.model.${account.skinModel}`)}</Tag>
          </div>
        </div>
        <IconButton
          size="sm"
          label={t("skin.refresh")}
          disabled={skinBusy}
          onClick={() => void refreshProfile(account.id)}
        >
          <RefreshCw className={`size-3.5 ${skinBusy ? "animate-spin" : ""}`} aria-hidden />
        </IconButton>
      </div>

      {/* 本地皮肤上传主交互区（点击或拖放触发官方皮肤上传） */}
      <button
        type="button"
        disabled={skinBusy}
        onClick={() => void uploadSkin(account.id, uploadModel === "auto" ? null : uploadModel)}
        onDragOver={(event) => {
          event.preventDefault();
          if (!skinBusy) setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragActive(false);
          if (!skinBusy) {
            void uploadSkin(account.id, uploadModel === "auto" ? null : uploadModel);
          }
        }}
        data-dragging={dragActive || undefined}
        className="lumi-dropzone lumi-press-wide flex w-full cursor-pointer flex-col items-center gap-1.5 rounded-panel px-3.5 py-3 text-center disabled:pointer-events-none disabled:opacity-45"
      >
        <span className="grid size-8 place-items-center rounded-row bg-accent-soft text-accent-text">
          <Upload className="size-4" aria-hidden />
        </span>
        <span className="font-medium text-xs text-fg">{t("skin.upload")}</span>
        <span className="text-2xs text-fg-muted leading-snug">{t("skin.uploadHint")}</span>
      </button>

      {/* Classic (Steve) vs Slim (Alex) 可视化体型卡片 */}
      <div className="flex flex-col gap-1.5">
        <p className="font-medium text-xs text-fg">{t("skin.uploadModelLabel")}</p>
        <div
          role="radiogroup"
          aria-label={t("skin.uploadModelLabel")}
          className="grid grid-cols-3 gap-1.5"
        >
          {(["auto", "classic", "slim"] as const).map((choice) => (
            <ChoiceCard
              key={choice}
              selected={uploadModel === choice}
              disabled={skinBusy}
              onClick={() => setUploadModel(choice)}
              className="flex flex-col items-center gap-1 px-2 py-2 text-center"
            >
              <BodySilhouette choice={choice} />
              <span className="font-medium text-2xs leading-tight">
                {t(`skin.modelChoice.${choice}`)}
              </span>
              <span className="text-2xs text-fg-muted leading-tight opacity-85">
                {t(`skin.modelDesc.${choice}`)}
              </span>
            </ChoiceCard>
          ))}
        </div>
      </div>

      {/* 官方披风画廊 */}
      <div className="flex flex-col gap-2 pt-0.5">
        <div className="flex items-center justify-between gap-2">
          <p className="font-medium text-xs text-fg">{t("skin.capesTitle")}</p>
          {account.capes.length > 0 && <Tag className="lumi-num">{account.capes.length}</Tag>}
        </div>

        {account.capes.length === 0 ? (
          <p className="rounded-row lumi-mat-well px-3 py-2 text-fg-muted text-xs">
            {t("skin.noCapes")}
          </p>
        ) : (
          <div
            role="radiogroup"
            aria-label={t("skin.capesTitle")}
            className="grid grid-cols-2 gap-1.5"
          >
            <ChoiceCard
              selected={!activeCape}
              disabled={skinBusy}
              onClick={() => void setCape(account.id, null)}
              className="flex items-center gap-2 p-2"
            >
              <span className="grid h-9 w-6 shrink-0 place-items-center rounded-badge bg-surface-chip text-fg-muted">
                <Ban className="size-3.5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1 pr-4">
                <span className="block truncate font-medium text-xs">{t("skin.capeNone")}</span>
                {!activeCape && (
                  <span className="mt-0.5 block text-2xs">{t("skin.activeBadge")}</span>
                )}
              </span>
            </ChoiceCard>

            {account.capes.map((cape) => (
              <ChoiceCard
                key={cape.id}
                selected={cape.active}
                disabled={skinBusy}
                onClick={() => void setCape(account.id, cape.id)}
                className="flex items-center gap-2 p-2"
              >
                <CapeThumb hash={cape.hash} />
                <span className="min-w-0 flex-1 pr-4">
                  <span className="block truncate font-medium text-xs">{cape.alias}</span>
                  {cape.active && (
                    <span className="mt-0.5 block text-2xs">{t("skin.activeBadge")}</span>
                  )}
                </span>
              </ChoiceCard>
            ))}
          </div>
        )}
      </div>

      {/* 底部次要操作栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-line-hairline border-t pt-2.5">
        <Button
          variant="ghost"
          size="sm"
          className="px-2!"
          disabled={skinBusy || !account.hasSkin}
          onClick={() => void resetSkin(account.id)}
        >
          <RotateCcw className="size-3.5" aria-hidden />
          {t("skin.reset")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="px-2! text-fg-muted"
          onClick={() =>
            openUrl("https://www.minecraft.net/msaprofile/mygames/editprofile").catch(
              (error: unknown) => reportError(error, "打开 Minecraft 皮肤管理"),
            )
          }
        >
          <ExternalLink className="size-3.5" aria-hidden />
          {t("skin.openOfficial")}
        </Button>
      </div>
    </div>
  );
}
