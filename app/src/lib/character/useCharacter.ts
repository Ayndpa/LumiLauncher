// 首页人物的驱动：持有唯一一个大脑，每帧算一次，2D 木偶和 3D 预览各自订阅、照着画。
// 游戏运行或窗口失焦（data-lumi-paused）、页面隐藏时整条循环停住；减少动效 / 流畅模式时不跑循环，只算静态姿态。

import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/mediaQuery";
import {
  CharacterBrain,
  type CharacterOutput,
  type CharacterPose,
  type CharacterWorld,
  type LauncherActivity,
} from "./brain";

type FrameListener = (out: CharacterOutput, live: boolean) => void;

export interface CharacterDriver {
  /** 最新一帧 */
  current(): CharacterOutput;
  /**
   * 每帧回调；返回取消订阅。`live = false` 表示循环停着（游戏中、失焦、减少动效），
   * 这一帧是静态姿态，渲染端应直接摆到位、不做过渡。
   */
  onFrame(listener: FrameListener): () => void;
  /** 点了人物（`hop = false` 只加能量） */
  click(hop?: boolean): void;
}

/** 低频变化的部分（给 React 画火把、雨、Zzz 这类小精灵用；每帧变的不放这里） */
export interface CharacterScene {
  pose: CharacterPose;
  item: CharacterOutput["item"];
  particles: CharacterOutput["particles"];
  light: CharacterOutput["light"];
  lightning: boolean;
}

function motionReduced(): boolean {
  const { fx, reduceMotion } = document.documentElement.dataset;
  return fx === "lite" || reduceMotion === "true" || prefersReducedMotion();
}

function loopPaused(): boolean {
  const { lumiPaused, lumiIdle } = document.documentElement.dataset;
  return document.hidden || lumiPaused === "true" || lumiIdle === "true";
}

const POINTER_RANGE_X = 420;
const POINTER_RANGE_Y = 320;
/** 交互活跃态（移动鼠标、悬停、点击、启动中）封顶 60 FPS，消除 144–300Hz 屏无效空转 */
const ACTIVE_FRAME_MS = 1000 / 60;
/** 静置呼吸态平滑降频至 24 FPS（4.4s 慢呼吸肉眼与 300Hz 无差，省 92% 算力） */
const IDLE_FRAME_MS = 1000 / 24;
/** 最近一次交互后维持 60 FPS 的宽限时长 */
const INTERACT_GRACE_MS = 2500;

export function useCharacter({
  anchor,
  hovered,
  activity,
  world,
}: {
  /** 人物所在的元素：鼠标位置相对它的中心算 */
  anchor: RefObject<HTMLElement | null>;
  hovered: boolean;
  activity: LauncherActivity;
  world: CharacterWorld | null;
}): { driver: CharacterDriver; scene: CharacterScene } {
  const brainRef = useRef<CharacterBrain | null>(null);
  if (!brainRef.current) brainRef.current = new CharacterBrain(Math.random, performance.now());
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const lastInteractAtRef = useRef<number>(performance.now());
  const inputRef = useRef({ hovered, activity, world });
  inputRef.current = { hovered, activity, world };
  const listeners = useRef(new Set<FrameListener>());
  const liveRef = useRef(false);
  const outRef = useRef<CharacterOutput | null>(null);
  const [scene, setScene] = useState<CharacterScene>({
    pose: "idle",
    item: null,
    particles: null,
    light: "day",
    lightning: false,
  });
  const sceneRef = useRef(scene);
  const tickRef = useRef<() => void>(() => {});

  // 算一帧：广播给渲染端，低频部分变了才更新 React
  tickRef.current = () => {
    const brain = brainRef.current;
    if (!brain) return;
    const { hovered: h, activity: a, world: w } = inputRef.current;
    const out = brain.update({
      now: performance.now(),
      pointer: pointerRef.current,
      hovered: h,
      activity: a,
      world: w,
      reduced: motionReduced(),
    });
    outRef.current = out;
    for (const listener of listeners.current) listener(out, liveRef.current);
    const prev = sceneRef.current;
    if (
      prev.pose !== out.pose ||
      prev.item !== out.item ||
      prev.particles !== out.particles ||
      prev.light !== out.light ||
      prev.lightning !== out.lightning
    ) {
      const next = {
        pose: out.pose,
        item: out.item,
        particles: out.particles,
        light: out.light,
        lightning: out.lightning,
      };
      sceneRef.current = next;
      setScene(next);
    }
  };

  // 鼠标位置：用 ResizeObserver + resize 缓存锚点矩形，杜绝 1000Hz pointermove 同步触发 getBoundingClientRect 回流
  useEffect(() => {
    let cachedRect: DOMRect | null = anchor.current?.getBoundingClientRect() ?? null;
    const updateRect = () => {
      cachedRect = anchor.current?.getBoundingClientRect() ?? null;
    };
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateRect) : null;
    if (ro && anchor.current) ro.observe(anchor.current);

    const onMove = (event: PointerEvent) => {
      if (!liveRef.current) return;
      if (!cachedRect) cachedRect = anchor.current?.getBoundingClientRect() ?? null;
      if (!cachedRect) return;
      lastInteractAtRef.current = performance.now();
      pointerRef.current = {
        x: (event.clientX - (cachedRect.left + cachedRect.width / 2)) / POINTER_RANGE_X,
        y: (event.clientY - (cachedRect.top + cachedRect.height * 0.3)) / POINTER_RANGE_Y,
      };
    };
    const onLeave = () => {
      pointerRef.current = null;
    };
    window.addEventListener("resize", updateRect, { passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", updateRect);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, [anchor]);

  // 主循环：高刷屏限帧（活跃 60 FPS / 静置呼吸 24 FPS），暂停、静驻或减少动效时停住
  useEffect(() => {
    let raf = 0;
    let lastTick = 0;
    const frame = (now: number) => {
      const { hovered: h, activity: a } = inputRef.current;
      const active = h || a !== "idle" || now - lastInteractAtRef.current < INTERACT_GRACE_MS;
      const minInterval = active ? ACTIVE_FRAME_MS : IDLE_FRAME_MS;
      // 预留 1.5ms 垂直同步抖动容差，避免 60Hz 屏误跳过帧
      if (now - lastTick >= minInterval - 1.5) {
        lastTick = now;
        tickRef.current();
      }
      raf = window.requestAnimationFrame(frame);
    };
    const sync = () => {
      window.cancelAnimationFrame(raf);
      raf = 0;
      liveRef.current = !loopPaused() && !motionReduced();
      lastTick = performance.now();
      // 停住前也算一帧，让静态姿态（坐下打盹、站好）对得上现在的状态
      tickRef.current();
      if (liveRef.current) raf = window.requestAnimationFrame(frame);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-lumi-paused", "data-lumi-idle", "data-fx", "data-reduce-motion"],
    });
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  // 状态、世界变了：循环停着时也立刻算一帧
  useEffect(() => {
    lastInteractAtRef.current = performance.now();
    tickRef.current();
  }, [activity, world?.timeOfDay, world?.weather, hovered]);

  const driver = useMemo<CharacterDriver>(
    () => ({
      current: () => {
        if (!outRef.current) tickRef.current();
        return outRef.current as CharacterOutput;
      },
      onFrame: (listener) => {
        listeners.current.add(listener);
        if (outRef.current) listener(outRef.current, false);
        return () => {
          listeners.current.delete(listener);
        };
      },
      click: (hop = true) => {
        lastInteractAtRef.current = performance.now();
        brainRef.current?.click(performance.now(), hop);
        tickRef.current();
      },
    }),
    [],
  );

  return { driver, scene };
}
