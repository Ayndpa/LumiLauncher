import { useEffect, useRef } from "react";

interface LayerEntry {
  id: number;
  onEscape: () => void;
}

let nextLayerId = 0;
const escapeStack: LayerEntry[] = [];
let keyListenerInstalled = false;

let activeBlurLocks = 0;
const blurLockIds = new Set<number>();

function syncBlurLockFlag() {
  if (typeof document === "undefined") return;
  const root = document.documentElement.dataset;
  if (activeBlurLocks > 0) root.dialogOpen = "";
  else delete root.dialogOpen;
}

function onWindowKeyDownCapture(event: KeyboardEvent) {
  if (event.key !== "Escape" || escapeStack.length === 0) return;
  const top = escapeStack[escapeStack.length - 1];
  if (!top) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  top.onEscape();
}

function ensureKeyListener() {
  if (keyListenerInstalled || typeof window === "undefined") return;
  keyListenerInstalled = true;
  window.addEventListener("keydown", onWindowKeyDownCapture, true);
}

function maybeRemoveKeyListener() {
  if (!keyListenerInstalled || escapeStack.length > 0 || typeof window === "undefined") return;
  keyListenerInstalled = false;
  window.removeEventListener("keydown", onWindowKeyDownCapture, true);
}

/** 注册可被 Escape 关闭的顶层弹层（按打开顺序入栈，Escape 永远只关闭栈顶一层，绝不击穿）。 */
export function registerEscapeLayer(onEscape: () => void): { id: number; unregister: () => void } {
  const id = ++nextLayerId;
  escapeStack.push({ id, onEscape });
  ensureKeyListener();
  return {
    id,
    unregister: () => {
      const idx = escapeStack.findIndex((item) => item.id === id);
      if (idx >= 0) escapeStack.splice(idx, 1);
      maybeRemoveKeyListener();
    },
  };
}

/** 查询给定层 ID 是否当前位于叠层栈顶（用于 Dialog Tab 焦点陷阱互斥）。 */
export function isTopEscapeLayer(id: number): boolean {
  return escapeStack.length > 0 && escapeStack[escapeStack.length - 1]?.id === id;
}

/** 申请/释放全局大面积叠层模糊降级锁（驱动根节点 data-dialog-open，保证同屏模糊 ≤ 2 层）。 */
export function acquireBlurLock(): number {
  const id = ++nextLayerId;
  blurLockIds.add(id);
  activeBlurLocks = blurLockIds.size;
  syncBlurLockFlag();
  return id;
}

export function releaseBlurLock(id: number | null) {
  if (id === null) return;
  if (blurLockIds.delete(id)) {
    activeBlurLocks = blurLockIds.size;
    syncBlurLockFlag();
  }
}

/** React Hook：打开时入栈响应 Escape，关闭或卸载时自动出栈。 */
export function useEscapeLayer(active: boolean, onEscape: () => void): number | null {
  const cbRef = useRef(onEscape);
  cbRef.current = onEscape;
  const idRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active) {
      idRef.current = null;
      return;
    }
    const handle = registerEscapeLayer(() => cbRef.current());
    idRef.current = handle.id;
    return () => {
      handle.unregister();
      idRef.current = null;
    };
  }, [active]);

  return idRef.current;
}

/**
 * React Hook：大面积遮罩叠层模糊降级锁。
 * 打开时立刻申请，关闭时保留直到 AnimatePresence 的 `onExitComplete` 调用 `release()`，
 * 避免背景内容板在弹窗退场前 220ms 提前恢复模糊产生闪跳；组件意外卸载时自动兜底释放。
 */
export function useOverlayBlurLock(open: boolean): () => void {
  const lockIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (open && lockIdRef.current === null) {
      lockIdRef.current = acquireBlurLock();
    }
  }, [open]);

  useEffect(() => {
    return () => {
      releaseBlurLock(lockIdRef.current);
      lockIdRef.current = null;
    };
  }, []);

  return () => {
    releaseBlurLock(lockIdRef.current);
    lockIdRef.current = null;
  };
}
