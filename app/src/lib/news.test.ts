import { describe, expect, it } from "vitest";
import { newsKind, unreadCount } from "./news";

const list = (...ids: string[]) => ids.map((id) => ({ id }));

describe("首页资讯", () => {
  it("未读：比看过的那条新的有几条", () => {
    expect(unreadCount(list("c", "b", "a"), "a")).toBe(2);
    expect(unreadCount(list("c", "b", "a"), "c")).toBe(0);
  });

  it("没看过、或看过的那条已经掉出列表：全算新的，最多 9", () => {
    expect(unreadCount(list("c", "b", "a"), null)).toBe(3);
    expect(unreadCount(list("c", "b", "a"), "gone")).toBe(3);
    expect(unreadCount(list(..."abcdefghijkl".split("")), null)).toBe(9);
    expect(unreadCount([], "a")).toBe(0);
  });

  it("分类：认得的五类原样用，老缓存的旧写法按文章", () => {
    expect(newsKind("snapshot")).toBe("snapshot");
    expect(newsKind("patch")).toBe("patch");
    expect(newsKind("Minecraft: Java Edition")).toBe("article");
    expect(newsKind("release")).toBe("article");
  });
});
