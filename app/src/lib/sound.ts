// 微光轻声景：纯 Web Audio 合成的 9 种 C 大调五声雪晶晶体柔音，45ms 防抖 + 2.4kHz 低通，零第三方依赖、零网络、默认关闭。

const SOUND_KEY = "mcl.soundEffects";
const DEBOUNCE_MS = 45;

export type SoundKind =
  | "tick"
  | "toggleOn"
  | "toggleOff"
  | "tab"
  | "launch"
  | "complete"
  | "rollback"
  | "themeIris"
  | "error"
  | "toggle";

const listeners = new Set<() => void>();
let cached: boolean | null = null;
let audioCtx: AudioContext | null = null;
let sharedFilter: BiquadFilterNode | null = null;
const lastPlayedAt = new Map<SoundKind, number>();
const BACKGROUND_SOUNDS = new Set<SoundKind>(["complete", "error"]);

function readPreference(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) === "1";
  } catch {
    return false;
  }
}

export function getSoundEnabled(): boolean {
  if (cached === null) cached = readPreference();
  return cached;
}

export function setSoundEnabled(enabled: boolean): void {
  cached = enabled;
  try {
    localStorage.setItem(SOUND_KEY, enabled ? "1" : "0");
  } catch {
    // 存储不可用时仅在本次会话生效
  }
  for (const listener of listeners) listener();
  if (enabled) playLumiSound("toggleOn");
}

export function subscribeSoundEnabled(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

interface Tone {
  freq: number;
  start: number;
  duration: number;
  gain: number;
  type?: OscillatorType;
}

const VOICES: Record<SoundKind, Tone[]> = {
  // 轻触晶体
  tick: [{ freq: 1046.5, start: 0, duration: 0.06, gain: 0.018, type: "sine" }],
  // 开启拨片（上行五声）
  toggleOn: [
    { freq: 659.25, start: 0, duration: 0.09, gain: 0.022, type: "sine" },
    { freq: 987.77, start: 0.035, duration: 0.14, gain: 0.024, type: "sine" },
  ],
  // 关闭拨片（下行五声）
  toggleOff: [
    { freq: 783.99, start: 0, duration: 0.08, gain: 0.02, type: "sine" },
    { freq: 523.25, start: 0.035, duration: 0.12, gain: 0.018, type: "sine" },
  ],
  // 页签切换
  tab: [{ freq: 880, start: 0, duration: 0.08, gain: 0.016, type: "sine" }],
  // 点火启动仪式：柔和上扬的 C 大调五声共鸣
  launch: [
    { freq: 523.25, start: 0, duration: 0.24, gain: 0.036, type: "sine" },
    { freq: 783.99, start: 0.055, duration: 0.28, gain: 0.03, type: "sine" },
    { freq: 1046.5, start: 0.09, duration: 0.24, gain: 0.016, type: "triangle" },
  ],
  // 完成：清澈双音
  complete: [
    { freq: 659.25, start: 0, duration: 0.18, gain: 0.03, type: "sine" },
    { freq: 987.77, start: 0.06, duration: 0.24, gain: 0.026, type: "sine" },
  ],
  // 回滚复原
  rollback: [
    { freq: 783.99, start: 0, duration: 0.15, gain: 0.028, type: "sine" },
    { freq: 587.33, start: 0.06, duration: 0.16, gain: 0.028, type: "sine" },
    { freq: 880, start: 0.13, duration: 0.26, gain: 0.03, type: "sine" },
  ],
  // 昼夜虹膜转场
  themeIris: [
    { freq: 587.33, start: 0, duration: 0.16, gain: 0.022, type: "sine" },
    { freq: 880, start: 0.045, duration: 0.22, gain: 0.024, type: "sine" },
  ],
  // 温和提示音（不刺耳）
  error: [
    { freq: 392.0, start: 0, duration: 0.14, gain: 0.026, type: "triangle" },
    { freq: 329.63, start: 0.07, duration: 0.2, gain: 0.024, type: "sine" },
  ],
  // 兼容旧试听键
  toggle: [{ freq: 783.99, start: 0, duration: 0.16, gain: 0.026, type: "sine" }],
};

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) audioCtx = new Ctor();
  return audioCtx;
}

/** 播放一枚极轻柔的微光晶体声景（带 45ms 防抖与单例 2.4kHz 低通滤波；游戏运行中静音后台提示音）。 */
export function playLumiSound(kind: SoundKind): void {
  if (!getSoundEnabled()) return;
  if (
    typeof document !== "undefined" &&
    document.documentElement.dataset.lumiState === "playing" &&
    BACKGROUND_SOUNDS.has(kind)
  ) {
    return;
  }
  const nowMs = Date.now();
  const prevMs = lastPlayedAt.get(kind);
  if (prevMs !== undefined && nowMs - prevMs < DEBOUNCE_MS) return;
  lastPlayedAt.set(kind, nowMs);

  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => undefined);
    }
    const now = ctx.currentTime;
    if (!sharedFilter && typeof ctx.createBiquadFilter === "function") {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(2400, now);
      f.connect(ctx.destination);
      sharedFilter = f;
    }
    const output = sharedFilter ?? ctx.destination;

    for (const tone of VOICES[kind]) {
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.type = tone.type ?? "sine";
      osc.frequency.setValueAtTime(tone.freq, now + tone.start);

      amp.gain.setValueAtTime(0.0001, now + tone.start);
      amp.gain.exponentialRampToValueAtTime(tone.gain, now + tone.start + 0.018);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + tone.start + tone.duration);

      osc.connect(amp);
      amp.connect(output);
      osc.start(now + tone.start);
      osc.stop(now + tone.start + tone.duration + 0.02);
    }
  } catch {
    // 音频设备异常不打扰界面主流程
  }
}
