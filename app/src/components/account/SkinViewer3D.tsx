import { useEffect, useRef, useState } from "react";
import type { SkinModel } from "@/lib/bindings";
import { logError } from "@/lib/report";
import { useGameStore } from "@/stores/game";
import { SkinFigure } from "./SkinFigure";

export type SkinPose = "walk" | "idle" | "wave" | "run";
export type SkinLighting = "studio" | "daylight" | "twilight";

type SkinViewModule = typeof import("skinview3d");

function createPoseAnimation(skinview3d: SkinViewModule, pose: SkinPose) {
  switch (pose) {
    case "idle":
      return new skinview3d.IdleAnimation();
    case "wave":
      return new skinview3d.WaveAnimation();
    case "run": {
      const anim = new skinview3d.RunningAnimation();
      anim.speed = 0.85;
      return anim;
    }
    default: {
      const walk = new skinview3d.WalkingAnimation();
      walk.speed = 0.6;
      return walk;
    }
  }
}

function applyLighting(viewer: import("skinview3d").SkinViewer, lighting: SkinLighting): void {
  if (lighting === "daylight") {
    viewer.globalLight.intensity = 2.6;
    viewer.cameraLight.intensity = 1.6;
  } else if (lighting === "twilight") {
    viewer.globalLight.intensity = 1.4;
    viewer.cameraLight.intensity = 1.1;
  } else {
    viewer.globalLight.intensity = 2.1;
    viewer.cameraLight.intensity = 1.4;
  }
}

/**
 * 3D 皮肤工坊（skinview3d，MIT，严格按需懒加载不占首屏）：
 * 支持行走/静止/挥手/奔跑 4 种姿态 + 影棚/日光/暮色 3 档氛围光，
 * 并内置 visibilitychange 暂停与 webglcontextlost 显存保护。
 */
export default function SkinViewer3D({
  skin,
  cape = null,
  model,
  width,
  height,
  still = false,
  pose = "walk",
  lighting = "studio",
}: {
  skin: string;
  cape?: string | null;
  model: SkinModel;
  width: number;
  height: number;
  /** 不放动画（减少动效） */
  still?: boolean;
  pose?: SkinPose;
  lighting?: SkinLighting;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<import("skinview3d").SkinViewer | null>(null);
  const modRef = useRef<SkinViewModule | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const hasRunningGame = useGameStore((s) =>
    Object.values(s.sessions).some((session) => session.state.kind !== "exited"),
  );
  const paused = still || hasRunningGame;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;

    const onContextLost = (event: Event) => {
      event.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => setContextLost(false);
    const onVisibility = () => {
      const viewer = viewerRef.current;
      if (!viewer) return;
      const shouldPause = document.hidden || pausedRef.current;
      if (viewer.animation) {
        viewer.animation.paused = shouldPause;
      }
      viewer.controls.autoRotate = !shouldPause;
    };

    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);
    document.addEventListener("visibilitychange", onVisibility);

    import("skinview3d")
      .then((skinview3d) => {
        if (disposed || !canvasRef.current) return;
        modRef.current = skinview3d;
        const viewer = new skinview3d.SkinViewer({
          canvas: canvasRef.current,
          width,
          height,
          zoom: 0.85,
          fov: 45,
        });
        viewer.controls.enablePan = false;
        viewerRef.current = viewer;
        void viewer.loadSkin(skin, { model: model === "slim" ? "slim" : "default" });
        if (cape) {
          void viewer.loadCape(cape);
        }
        applyLighting(viewer, lighting);
        if (!pausedRef.current) {
          viewer.animation = createPoseAnimation(skinview3d, pose);
          viewer.controls.autoRotate = true;
          viewer.controls.autoRotateSpeed = 1.0;
        }
        viewer.playerObject.rotation.y = -0.45;
      })
      .catch((error: unknown) => logError(error, "加载 3D 皮肤预览"));

    return () => {
      disposed = true;
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      document.removeEventListener("visibilitychange", onVisibility);
      viewerRef.current?.dispose();
      viewerRef.current = null;
      modRef.current = null;
    };
  }, []);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer
      .loadSkin(skin, { model: model === "slim" ? "slim" : "default" })
      ?.catch((error: unknown) => logError(error, "3D 预览换皮肤"));
  }, [skin, model]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (cape) {
      viewer.loadCape(cape)?.catch((error: unknown) => logError(error, "3D 预览切换披风"));
    } else {
      viewer.resetCape();
    }
  }, [cape]);

  useEffect(() => {
    const viewer = viewerRef.current;
    const mod = modRef.current;
    if (!viewer || !mod) return;
    if (paused) {
      viewer.animation = null;
      viewer.controls.autoRotate = false;
    } else {
      viewer.animation = createPoseAnimation(mod, pose);
      viewer.controls.autoRotate = true;
    }
  }, [pose, paused]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    applyLighting(viewer, lighting);
  }, [lighting]);

  useEffect(() => {
    viewerRef.current?.setSize(width, height);
  }, [width, height]);

  if (contextLost) {
    return (
      <div className="flex items-center justify-center" style={{ width, height }}>
        <SkinFigure skin={skin} model={model} className="h-full max-h-48" />
      </div>
    );
  }

  return <canvas ref={canvasRef} className="cursor-grab active:cursor-grabbing" />;
}
