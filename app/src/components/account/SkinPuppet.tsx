import { useEffect, useRef } from "react";
import type { SkinModel } from "@/lib/bindings";
import { documentTheme, readCanvasColors } from "@/lib/canvasPalette";
import { jointOrigin, type PartPose, puppetFrame } from "@/lib/character/puppet2d";
import type { CharacterDriver } from "@/lib/character/useCharacter";
import { logError } from "@/lib/report";
import {
  drawBody,
  drawPart,
  loadSkinImage,
  makeBlinkSkin,
  PUPPET_PARTS,
  type PuppetPart,
  partPieces,
} from "@/lib/skin2d";

/** 叠放顺序：腿在身体后面，手臂在身体前面（挥手、挠头能盖住身体），头最上 */
const LAYERS: PuppetPart[] = ["rightLeg", "leftLeg", "body", "rightArm", "leftArm", "head"];
/** 过渡快慢（每秒逼近的速度）：数字越大跟得越紧 */
const FOLLOW = 22;

const round = (value: number) => Math.round(value * 1000) / 1000;
const pct = (value: number, of: number) => `${round((value / of) * 100)}%`;

function toTransform(pose: PartPose): string {
  return `translate(${pct(pose.tx, 16)}, ${pct(pose.ty, 32)}) rotate(${round(pose.rot)}deg) scale(${round(pose.sx)}, ${round(pose.sy)})`;
}

function approach(prev: PartPose | undefined, target: PartPose, k: number): PartPose {
  if (!prev) return target;
  return {
    rot: prev.rot + (target.rot - prev.rot) * k,
    tx: prev.tx + (target.tx - prev.tx) * k,
    ty: prev.ty + (target.ty - prev.ty) * k,
    sx: prev.sx + (target.sx - prev.sx) * k,
    sy: prev.sy + (target.sy - prev.sy) * k,
  };
}

/**
 * 首页的 2D 木偶：皮肤按部位切成 6 块小画布（16×32，CSS 放大、像素不糊），各自绕关节转。
 * 姿态、视线、眨眼全部来自人物大脑（`lib/character`），这里只负责画；每帧直接写 transform，不触发 React 渲染。
 * 大小由 `className` 定（宽高比 1:2）。
 */
export function SkinPuppet({
  skin,
  model,
  driver,
  torch = false,
  className = "",
}: {
  skin: string;
  model: SkinModel;
  driver: CharacterDriver;
  /** 夜里右手拿火把 */
  torch?: boolean;
  className?: string;
}) {
  const partRefs = useRef<Partial<Record<PuppetPart, HTMLDivElement | null>>>({});
  const canvasRefs = useRef<Partial<Record<PuppetPart, HTMLCanvasElement | null>>>({});
  const figureRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const sourceRef = useRef<{
    image: HTMLImageElement;
    blink: HTMLCanvasElement | null;
    legacy: boolean;
    pieces: ReturnType<typeof partPieces>;
  } | null>(null);
  const blinkRef = useRef(false);
  const arm = model === "slim" ? 3 : 4;

  // 读皮肤、按部位画好；顺便备一张闭眼的、一张白色剪影（苦力怕彩蛋闪白用）
  useEffect(() => {
    let cancelled = false;
    loadSkinImage(skin)
      .then((image) => {
        if (cancelled) return;
        const legacy = image.naturalHeight < 64;
        const pieces = partPieces(model, "front", legacy);
        sourceRef.current = { image, blink: makeBlinkSkin(image), legacy, pieces };
        blinkRef.current = false;
        for (const part of PUPPET_PARTS) {
          const canvas = canvasRefs.current[part];
          if (canvas) drawPart(canvas, image, pieces[part], legacy);
        }
        const flash = flashRef.current;
        const ctx = flash?.getContext("2d");
        if (flash && ctx) {
          drawBody(flash, image, model, "front");
          ctx.globalCompositeOperation = "source-in";
          ctx.fillStyle = readCanvasColors(documentTheme(), { flash: "var(--sprite-flash)" }).flash;
          ctx.fillRect(0, 0, 16, 32);
          ctx.globalCompositeOperation = "source-over";
        }
      })
      .catch((error: unknown) => logError(error, "画 2D 木偶"));
    return () => {
      cancelled = true;
    };
  }, [skin, model]);

  // 每帧照着大脑摆姿势（带脏检查，未变化的值不重复写 DOM style）
  useEffect(() => {
    const current: Partial<Record<PuppetPart | "figure", PartPose>> = {};
    const lastStyle: Partial<Record<PuppetPart | "figure", string>> = {};
    let lastFlash = "";
    let lastMapOpacity = "";
    let lastMapTransform = "";
    let last = performance.now();
    return driver.onFrame((out, live) => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const k = live ? 1 - Math.exp(-dt * FOLLOW) : 1;
      const frame = puppetFrame(out, now);
      for (const part of PUPPET_PARTS) {
        const next = approach(current[part], frame.parts[part], k);
        current[part] = next;
        const css = toTransform(next);
        if (css !== lastStyle[part]) {
          lastStyle[part] = css;
          const element = partRefs.current[part];
          if (element) element.style.transform = css;
        }
      }
      const figure = approach(current.figure, frame.figure, k);
      current.figure = figure;
      const figCss = toTransform(figure);
      if (figCss !== lastStyle.figure) {
        lastStyle.figure = figCss;
        if (figureRef.current) figureRef.current.style.transform = figCss;
      }
      const flashStr = String(round(frame.flash));
      if (flashStr !== lastFlash) {
        lastFlash = flashStr;
        if (flashRef.current) flashRef.current.style.opacity = flashStr;
      }
      const mapOpStr = String(round(frame.map));
      const mapTfStr = `translateY(${round((1 - frame.map) * 12)}%)`;
      if (mapOpStr !== lastMapOpacity || mapTfStr !== lastMapTransform) {
        lastMapOpacity = mapOpStr;
        lastMapTransform = mapTfStr;
        if (mapRef.current) {
          mapRef.current.style.opacity = mapOpStr;
          mapRef.current.style.transform = mapTfStr;
        }
      }
      // 眨眼：换脸那块画布的贴图
      const source = sourceRef.current;
      if (source && out.blink !== blinkRef.current) {
        blinkRef.current = out.blink;
        const head = canvasRefs.current.head;
        if (head) {
          drawPart(
            head,
            out.blink && source.blink ? source.blink : source.image,
            source.pieces.head,
            source.legacy,
          );
        }
      }
    });
  }, [driver]);

  return (
    <div className={`relative aspect-[1/2] ${className}`} aria-hidden>
      <div ref={figureRef} className="absolute inset-0 origin-bottom will-change-transform">
        {LAYERS.map((part) => (
          <div
            key={part}
            ref={(element) => {
              partRefs.current[part] = element;
            }}
            className="absolute inset-0"
            style={{ transformOrigin: jointOrigin(part, arm) }}
          >
            <canvas
              ref={(element) => {
                canvasRefs.current[part] = element;
              }}
              width={16}
              height={32}
              className="absolute inset-0 size-full [image-rendering:pixelated]"
            />
            {part === "rightArm" && torch && <Torch arm={arm} />}
            {part === "body" && <MapSprite ref={mapRef} />}
          </div>
        ))}
        <canvas
          ref={flashRef}
          width={16}
          height={32}
          className="pointer-events-none absolute inset-0 size-full opacity-0 [image-rendering:pixelated]"
        />
      </div>
    </div>
  );
}

/** 看地图时捧在胸前的一张小地图 */
function MapSprite({ ref }: { ref: React.Ref<HTMLDivElement> }) {
  return (
    <div
      ref={ref}
      className="absolute opacity-0"
      style={{ left: pct(4.5, 16), top: pct(15, 32), width: pct(7, 16), height: pct(5, 32) }}
    >
      <div
        className="size-full"
        style={{
          background:
            "linear-gradient(135deg, var(--sprite-paper) 0 58%, color-mix(in oklch, var(--sprite-paper) 78%, var(--sprite-ink)) 58% 100%)",
          boxShadow: "inset 0 0 0 1px color-mix(in oklch, var(--sprite-ink) 40%, transparent)",
        }}
      />
    </div>
  );
}

/** 像素火把：握在右手（画面左边那只手）手心，跟着手臂一起转 */
function Torch({ arm }: { arm: number }) {
  const x = 4 - arm / 2 - 0.5;
  return (
    <div
      className="pointer-events-none absolute"
      style={{ left: pct(x, 16), top: pct(13, 32), width: pct(1, 16), height: pct(7, 32) }}
    >
      <div
        className="lumi-torch-glow absolute rounded-pill"
        style={{
          left: "-450%",
          top: "-140%",
          width: "1000%",
          height: "300%",
          background:
            "radial-gradient(circle, color-mix(in oklch, var(--light-torch) 55%, transparent) 0%, transparent 70%)",
        }}
      />
      <div
        className="absolute inset-x-0 bottom-0 h-[72%]"
        style={{ background: "var(--sprite-wood)" }}
      />
      <div
        className="lumi-torch-flame absolute origin-bottom"
        style={{
          left: "-50%",
          top: 0,
          width: "200%",
          height: "36%",
          background: "var(--sprite-flame)",
        }}
      >
        <div
          className="absolute"
          style={{
            left: "25%",
            top: "30%",
            width: "50%",
            height: "50%",
            background: "var(--sprite-flame-core)",
          }}
        />
      </div>
    </div>
  );
}
