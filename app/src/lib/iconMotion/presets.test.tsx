import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LumiIcon, type LumiIconSize } from "@/components/art/LumiIcon";
import { LUMI_ICON_V2_NAMES, LumiIconV2, type LumiIconV2Size } from "@/components/art/LumiIconV2";
import { POP_SOFT, popFor } from "./director";
import {
  ALL_MOTIONS,
  DEFAULT_MOTION,
  type IconClip,
  type IconMotion,
  LUMI_ICON_NAMES,
  LUMI_ICON_V2_MOTIONS,
  motionFor,
} from "./presets";

/** 从一个 transform 里读出各函数的数值，判断它是不是「静止」：平移 0、缩放 1、转角是 15° 的倍数（6 齿齿轮停在 60°、八道光停在 45°，看起来都和静止一样） */
function restState(transform: string, allowTurned: boolean): boolean {
  for (const [, fn, args] of transform.matchAll(/([a-zA-Z]+)\(([^)]*)\)/g)) {
    const values = (args ?? "")
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number.parseFloat);
    if (fn?.startsWith("translate") && values.some((v) => v !== 0)) return false;
    if (fn?.startsWith("scale") && values.some((v) => v !== 1)) return false;
    if (fn === "rotate") {
      const deg = values[0] ?? 0;
      if (allowTurned ? deg % 15 !== 0 : deg !== 0) return false;
    }
  }
  return true;
}

const motions = Object.entries(ALL_MOTIONS).filter(
  (entry): entry is [string, IconMotion] => entry[1] !== "none",
);

function clips(): [string, IconClip][] {
  const out: [string, IconClip][] = [];
  for (const [name, motion] of motions) {
    for (const [selector, part] of Object.entries(motion.parts)) {
      for (const [kind, clip] of Object.entries(part)) {
        if (clip) out.push([`${name} ${selector} ${kind}`, clip]);
      }
    }
  }
  return out;
}

describe("图标动作表", () => {
  it("每个自绘图标都登记了按部件的动作", () => {
    for (const name of LUMI_ICON_NAMES) {
      const motion = motionFor([`lumi-kinetic-${name}`]);
      expect(motion, name).not.toBe("none");
      expect(Object.keys((motion as IconMotion).parts).length, name).toBeGreaterThan(0);
    }
  });

  it("每个动作都从静止开始、回到静止结束（叠加播放、随时开始随时停都不跳）", () => {
    for (const [label, clip] of clips()) {
      const first = clip.keyframes[0];
      const last = clip.keyframes.at(-1);
      if (typeof first?.transform === "string") {
        expect(restState(first.transform, false), `${label} 第一帧 ${first.transform}`).toBe(true);
      }
      if (typeof last?.transform === "string") {
        expect(restState(last.transform, true), `${label} 最后一帧 ${last.transform}`).toBe(true);
      }
    }
  });

  it("时长：入场不超过 1 秒、点击不超过 0.8 秒；循环不短于 0.8 秒（停留时不吵）", () => {
    for (const [name, motion] of motions) {
      for (const [selector, part] of Object.entries(motion.parts)) {
        if (part.enter)
          expect(part.enter.duration, `${name} ${selector}`).toBeLessThanOrEqual(1000);
        if (part.activate) {
          expect(part.activate.duration, `${name} ${selector}`).toBeLessThanOrEqual(800);
        }
        if (part.idle)
          expect(part.idle.duration, `${name} ${selector}`).toBeGreaterThanOrEqual(800);
      }
    }
  });

  it("每个图标同时动的部件最多 3 个（多了眼睛跟不过来）", () => {
    for (const [name, motion] of motions) {
      const parts = Object.keys(motion.parts).filter((selector) => selector !== ":scope");
      expect(parts.length, `${name}: ${parts.join(" ")}`).toBeLessThanOrEqual(3);
    }
  });

  it("部件自己有入场动作的图标，整体只弹一半", () => {
    expect(popFor(ALL_MOTIONS.home as IconMotion)).toBe(POP_SOFT);
    expect(popFor(DEFAULT_MOTION)).not.toBe(POP_SOFT);
  });

  it("动作表里写的每个部件，在图标的两种网格里都真的找得到", () => {
    for (const name of LUMI_ICON_NAMES) {
      const motion = motionFor([`lumi-kinetic-${name}`]) as IconMotion;
      for (const size of [16, 20] as LumiIconSize[]) {
        const markup = renderToStaticMarkup(<LumiIcon name={name} size={size} />);
        for (const selector of Object.keys(motion.parts)) {
          if (selector === ":scope") continue;
          const cls = selector.replace(/^\./, "");
          expect(markup.includes(cls), `${name}@${size} 缺少 ${selector}`).toBe(true);
        }
      }
    }
  });

  it("v2 样张：每个都登记了动作，动作里写的部件在 16 / 20 两种网格里都画了", () => {
    for (const name of LUMI_ICON_V2_NAMES) {
      const motion = motionFor(["lumi-icon", `lumi-kinetic-v2-${name}`]);
      expect(motion, name).toBe(ALL_MOTIONS[`v2-${name}`]);
      for (const size of [16, 20] as LumiIconV2Size[]) {
        const markup = renderToStaticMarkup(<LumiIconV2 name={name} size={size} />);
        expect(markup, `${name}@${size}`).toContain(`viewBox="0 0 ${size} ${size}"`);
        for (const selector of Object.keys((motion as IconMotion).parts)) {
          const cls = selector.replace(/^\./, "");
          expect(markup.includes(cls), `${name}@${size} 缺少 ${selector}`).toBe(true);
        }
      }
    }
    expect(LUMI_ICON_V2_MOTIONS.map((name) => name.slice(3))).toEqual([...LUMI_ICON_V2_NAMES]);
  });

  it("自绘图标按网格画：宽高等于网格、带涟漪；选中时用两圈矢量光晕而不是滤镜", () => {
    const rail = renderToStaticMarkup(<LumiIcon name="home" size={20} active />);
    expect(rail).toContain('width="20"');
    expect(rail).toContain('viewBox="0 0 20 20"');
    expect(rail).toContain("lumi-icon-ripple");
    expect(rail).not.toContain("drop-shadow");
    expect((rail.match(/<circle/g) ?? []).length).toBeGreaterThanOrEqual(4);
    // 没有 20 网格版本的图标退回 16 网格，不会被拉伸
    const tool = renderToStaticMarkup(<LumiIcon name="settings" size={20} />);
    expect(tool).toContain('viewBox="0 0 16 16"');
  });

  it("按类名认出图标；标题栏前进后退、窗口按钮保留自己的样子", () => {
    expect(motionFor(["lumi-icon", "lumi-kinetic-settings"])).toBe(ALL_MOTIONS.settings);
    expect(motionFor(["lucide", "lucide-trash-2"])).toBe(ALL_MOTIONS["trash-2"]);
    expect(motionFor(["lucide", "lucide-some-new-icon"])).toBe(DEFAULT_MOTION);
    expect(motionFor(["lumi-icon-back"])).toBe("none");
    expect(motionFor(["overflow-visible", "lumi-icon-close"])).toBe("none");
  });
});
