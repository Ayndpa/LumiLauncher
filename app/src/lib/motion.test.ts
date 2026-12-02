import { describe, expect, it } from "vitest";
import {
  duration,
  pageTransition,
  pageVariants,
  routeDepth,
  routeDirection,
  spring,
  staggerDelay,
} from "./motion";

describe("6 档命名弹簧与对数交错", () => {
  it("提供 6 档标准弹簧与兼容别名", () => {
    for (const key of [
      "snap",
      "silky",
      "magnetic",
      "float",
      "ritual",
      "sheet",
      "gentle",
      "snappy",
    ] as const) {
      expect(spring[key].type).toBe("spring");
    }
    expect(duration.ritual).toBe(0.36);
  });

  it("交错延迟遵循 180ms 对数封顶", () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(3)).toBeCloseTo(0.084, 3);
    expect(staggerDelay(30)).toBe(0.18);
  });
});

describe("页面过渡方向与减少动效", () => {
  it("区分平级切页、下钻与返回", () => {
    expect(routeDepth("/")).toBe(0);
    expect(routeDepth("/instances")).toBe(1);
    expect(routeDepth("/instances/demo")).toBe(2);

    expect(routeDirection("/", "/instances")).toBe("peer");
    expect(routeDirection("/instances", "/discover")).toBe("peer");
    expect(routeDirection("/instances", "/instances/demo")).toBe("forward");
    expect(routeDirection("/instances/demo", "/instances")).toBe("back");
    expect(routeDirection("/discover", "/discover/modrinth/sodium")).toBe("forward");
    expect(routeDirection("/discover/modrinth/sodium", "/discover")).toBe("back");
  });

  it("在开启减少动效时清除全部位移与缩放", () => {
    for (const dir of ["peer", "forward", "back"] as const) {
      const transition = pageTransition(true, dir);
      expect(transition.initial.x).toBe(0);
      expect(transition.initial.y).toBe(0);
      expect(transition.initial.scale).toBe(1);
      expect(transition.exit.x).toBe(0);
      expect(transition.exit.y).toBe(0);
      expect(transition.exit.scale).toBe(1);
    }
  });

  it("精美模式下给出对应方向的 GPU 数值过渡属性", () => {
    expect(pageTransition(false, "peer").initial).toEqual({
      opacity: 0,
      x: 0,
      y: 0,
      scale: 0.955,
    });
    expect(pageTransition(false, "forward").initial).toEqual({
      opacity: 0,
      x: 18,
      y: 0,
      scale: 1,
    });
    expect(pageTransition(false, "back").initial).toEqual({
      opacity: 0,
      x: -18,
      y: 0,
      scale: 1,
    });

    const variants = pageVariants(false);
    expect(variants.exit("forward").x).toBe(-10);
    expect(variants.exit("back").x).toBe(10);
    expect(variants.exit("peer").x).toBe(0);
  });
});
