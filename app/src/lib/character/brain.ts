// 首页人物的大脑（docs/DESIGN.md 第 6 节「人物大脑」）：一个纯状态机。
//
// 输入：时间、鼠标相对人物的位置、是否悬停、启动器在干什么、世界的时刻和天气、是否减少动效。
// 输出：姿态、视线、眨眼、手里拿什么、身边的粒子、打光、连点能量带来的抖动。
// 2D 木偶（SkinPuppet）和 3D 预览（SkinViewer3D）只负责照着输出画，不各写一套逻辑。
// 随机数从外面注入，单测可以复现。

export type CharacterPose =
  | "idle"
  | "curious"
  | "wave"
  | "hop"
  | "spin"
  | "creeper"
  | "charge"
  | "run"
  | "sit"
  | "sign"
  | "stretch"
  | "lookAround"
  | "scratch"
  | "map";

/** 待机时随机插的小动作 */
export const IDLE_CLIPS = ["stretch", "lookAround", "scratch", "map"] as const;
type IdleClip = (typeof IDLE_CLIPS)[number];

export type LauncherActivity = "idle" | "launching" | "playing" | "downloading";
export type CharacterLight = "dawn" | "day" | "dusk" | "night";

export interface CharacterWorld {
  timeOfDay: CharacterLight;
  weather: "clear" | "rain" | "thunder";
}

export interface CharacterInput {
  /** 毫秒 */
  now: number;
  /** 鼠标相对人物中心的位置，-1…1（左上为负）；鼠标不在窗口里时为 null */
  pointer: { x: number; y: number } | null;
  hovered: boolean;
  activity: LauncherActivity;
  world: CharacterWorld | null;
  /** 减少动效 / 流畅模式：只留最基本的静态姿态 */
  reduced: boolean;
}

export interface CharacterOutput {
  pose: CharacterPose;
  /** 视线：-1…1，渲染端自己加阻尼 */
  gaze: { yaw: number; pitch: number };
  blink: boolean;
  item: "torch" | null;
  particles: "rain" | "zzz" | null;
  light: CharacterLight;
  /** 雷雨天偶尔的一次闪光 */
  lightning: boolean;
  /** 连点的能量（0…5） */
  energy: number;
  /** 连点冲量带来的晃动：相对单位，渲染端自己换算成像素或弧度 */
  shake: { x: number; rot: number; sx: number; sy: number };
  /** 当前姿态已经播了多久（毫秒），渲染端用来算动作进度 */
  poseElapsed: number;
}

/** 单次动作的时长（毫秒） */
export const ONE_SHOT_MS: Partial<Record<CharacterPose, number>> = {
  wave: 1200,
  hop: 560,
  spin: 700,
  creeper: 900,
};
const IDLE_CLIP_MS: Record<IdleClip, number> = {
  stretch: 2200,
  lookAround: 2400,
  scratch: 1800,
  map: 2200,
};
const IDLE_GAP_MIN = 8000;
const IDLE_GAP_MAX = 12000;
const BLINK_GAP_MIN = 3000;
const BLINK_GAP_MAX = 6000;
const BLINK_MS = 120;
const DOUBLE_BLINK_CHANCE = 0.2;
const WAVE_COOLDOWN = 4000;
/** 连点能量：每次 +1，最多 5，每秒衰减 2（参考了 Axolotl 的手感参数，代码自己写） */
const ENERGY_MAX = 5;
const ENERGY_DECAY = 2;
/** 点击之间能量也在衰减：连点 5 下（间隔约 100 毫秒内）就算满 */
const COMBO_AT = 4.5;
const COMBO_COOLDOWN = 500;
const LIGHTNING_GAP_MIN = 6000;
const LIGHTNING_GAP_MAX = 14000;
const LIGHTNING_MS = 120;
const CHARGE_MS = 450;

export class CharacterBrain {
  private random: () => number;
  private last = 0;
  private oneShot: { pose: CharacterPose; until: number; since: number } | null = null;
  private idleClip: { pose: IdleClip; until: number; since: number } | null = null;
  private lastIdleClip: IdleClip | null = null;
  private nextIdleAt = 0;
  private nextBlinkAt = 0;
  private blinkUntil = 0;
  private secondBlinkAt = 0;
  private wasHovered = false;
  private lastWaveAt = Number.NEGATIVE_INFINITY;
  private energy = 0;
  private phase = 0;
  private comboReadyAt = 0;
  private comboToggle = false;
  private nextLightningAt = 0;
  private lightningUntil = 0;
  private poseSince = 0;
  private lastPose: CharacterPose = "idle";

  constructor(random: () => number = Math.random, now = 0) {
    this.random = random;
    this.last = now;
    this.nextIdleAt = now + this.between(IDLE_GAP_MIN, IDLE_GAP_MAX);
    this.nextBlinkAt = now + this.between(BLINK_GAP_MIN, BLINK_GAP_MAX);
    this.nextLightningAt = now + this.between(LIGHTNING_GAP_MIN, LIGHTNING_GAP_MAX);
  }

  private between(min: number, max: number) {
    return min + this.random() * (max - min);
  }

  /**
   * 点了一下人物：跳一下、能量 +1；能量满时出连点彩蛋（转个圈 / 苦力怕假装膨胀）。
   * `hop = false`：只加能量不重新起跳（双击的第二下，避免「双击先跳两下」）。
   */
  click(now: number, hop = true) {
    this.energy = Math.min(ENERGY_MAX, this.energy + 1);
    if (this.energy >= COMBO_AT && now >= this.comboReadyAt) {
      const pose: CharacterPose = this.comboToggle ? "creeper" : "spin";
      this.comboToggle = !this.comboToggle;
      this.oneShot = { pose, since: now, until: now + (ONE_SHOT_MS[pose] ?? 600) };
      this.energy = 0;
      this.comboReadyAt = now + (ONE_SHOT_MS[pose] ?? 600) + COMBO_COOLDOWN;
      return;
    }
    if (!hop) return;
    if (this.oneShot && (this.oneShot.pose === "spin" || this.oneShot.pose === "creeper")) return;
    this.oneShot = { pose: "hop", since: now, until: now + (ONE_SHOT_MS.hop ?? 560) };
  }

  update(input: CharacterInput): CharacterOutput {
    const { now } = input;
    const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000));
    this.last = now;
    const light: CharacterLight = input.world?.timeOfDay ?? "day";
    const item = light === "night" ? "torch" : null;

    if (input.reduced) {
      this.energy = 0;
      return this.emit(now, {
        pose: input.activity === "playing" ? "sit" : "idle",
        gaze: { yaw: 0, pitch: 0 },
        blink: false,
        item,
        particles: null,
        light,
        lightning: false,
        energy: 0,
        shake: { x: 0, rot: 0, sx: 1, sy: 1 },
      });
    }

    // 连点能量与晃动
    this.energy = Math.max(0, this.energy - ENERGY_DECAY * dt);
    const intensity = this.energy / ENERGY_MAX;
    this.phase += dt * (18 + this.energy * 7);
    const wobble = Math.sin(this.phase) * intensity;
    const squash = Math.abs(Math.sin(this.phase * 1.7)) * intensity;
    const shake = {
      x: wobble * 0.035,
      rot: wobble * 0.055,
      sx: 1 + squash * 0.018,
      sy: 1 - squash * 0.025,
    };

    // 悬停：刚划上来时挥手打招呼（4 秒内不重复）
    if (input.hovered && !this.wasHovered && now - this.lastWaveAt > WAVE_COOLDOWN) {
      if (!this.oneShot) {
        this.oneShot = { pose: "wave", since: now, until: now + (ONE_SHOT_MS.wave ?? 1200) };
        this.lastWaveAt = now;
      }
    }
    this.wasHovered = input.hovered;
    if (this.oneShot && now >= this.oneShot.until) this.oneShot = null;

    // 眨眼：3–6 秒一次，偶尔连眨两下
    if (now >= this.nextBlinkAt) {
      this.blinkUntil = now + BLINK_MS;
      this.secondBlinkAt = this.random() < DOUBLE_BLINK_CHANCE ? now + BLINK_MS + 180 : 0;
      this.nextBlinkAt = now + this.between(BLINK_GAP_MIN, BLINK_GAP_MAX);
    }
    if (this.secondBlinkAt && now >= this.secondBlinkAt) {
      this.blinkUntil = now + BLINK_MS;
      this.secondBlinkAt = 0;
    }

    // 雷雨天偶尔一闪
    let lightning = false;
    if (input.world?.weather === "thunder") {
      if (now >= this.nextLightningAt) {
        this.lightningUntil = now + LIGHTNING_MS;
        this.nextLightningAt = now + this.between(LIGHTNING_GAP_MIN, LIGHTNING_GAP_MAX);
      }
      lightning = now < this.lightningUntil;
    }

    // 启动器在忙：姿态跟着状态走（优先级最高）
    let pose: CharacterPose = "idle";
    let particles: CharacterOutput["particles"] =
      input.world?.weather === "rain" || input.world?.weather === "thunder" ? "rain" : null;
    let blink = now < this.blinkUntil;
    const busy = input.activity !== "idle";
    if (input.activity === "launching") {
      // 先下蹲蓄力 450 毫秒，再起跑
      const charged = this.lastPose === "charge" && now - this.poseSince > CHARGE_MS;
      pose = charged || this.lastPose === "run" ? "run" : "charge";
    } else if (input.activity === "playing") {
      pose = "sit";
      particles = "zzz";
      blink = true; // 坐着打盹，闭眼
    } else if (input.activity === "downloading") {
      pose = "sign";
    } else if (this.oneShot) {
      pose = this.oneShot.pose;
    } else if (input.hovered) {
      pose = "curious";
    } else {
      // 待机：每 8–12 秒随机插一段小动作，不重复上一段
      if (this.idleClip && now >= this.idleClip.until) {
        this.idleClip = null;
        this.nextIdleAt = now + this.between(IDLE_GAP_MIN, IDLE_GAP_MAX);
      }
      if (!this.idleClip && now >= this.nextIdleAt) {
        const choices = IDLE_CLIPS.filter((clip) => clip !== this.lastIdleClip);
        const clip = choices[Math.floor(this.random() * choices.length)] ?? "stretch";
        this.idleClip = { pose: clip, since: now, until: now + IDLE_CLIP_MS[clip] };
        this.lastIdleClip = clip;
      }
      if (this.idleClip) pose = this.idleClip.pose;
    }
    if (busy || input.hovered || this.oneShot) {
      // 有别的事时把待机小动作作废，回来后重新计时
      this.idleClip = null;
      if (now >= this.nextIdleAt) this.nextIdleAt = now + this.between(IDLE_GAP_MIN, IDLE_GAP_MAX);
    }

    // 视线：跟着鼠标；「左右张望」时自己扫视；打盹时低头
    let gaze = { yaw: 0, pitch: 0 };
    if (pose === "sit") gaze = { yaw: 0, pitch: 0.5 };
    else if (pose === "lookAround") {
      const t = (now - (this.idleClip?.since ?? now)) / IDLE_CLIP_MS.lookAround;
      gaze = { yaw: Math.sin(t * Math.PI * 2) * 0.9, pitch: -0.1 };
    } else if (pose === "map") gaze = { yaw: 0, pitch: 0.6 };
    else if (input.pointer) {
      gaze = {
        yaw: Math.max(-1, Math.min(1, input.pointer.x)),
        pitch: Math.max(-1, Math.min(1, input.pointer.y)) * 0.6,
      };
    }

    return this.emit(now, {
      pose,
      gaze,
      blink,
      item,
      particles,
      light,
      lightning,
      energy: this.energy,
      shake,
    });
  }

  private emit(now: number, out: Omit<CharacterOutput, "poseElapsed">): CharacterOutput {
    if (this.oneShot && out.pose === this.oneShot.pose) {
      // 单次动作按它自己的起点算（连点「跳」时每次都从头跳）
      this.poseSince = this.oneShot.since;
    } else if (this.idleClip && out.pose === this.idleClip.pose) {
      this.poseSince = this.idleClip.since;
    } else if (out.pose !== this.lastPose) {
      this.poseSince = now;
    }
    this.lastPose = out.pose;
    return { ...out, poseElapsed: now - this.poseSince };
  }
}
