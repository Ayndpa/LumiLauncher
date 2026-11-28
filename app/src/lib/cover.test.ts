import { describe, expect, it } from "vitest";
import { isLocalImageUrl, resolveCoverUrl } from "./cover";

describe("cover url helpers", () => {
  it("recognizes local protocols and Tauri localhost image URLs as local", () => {
    expect(isLocalImageUrl("mcl-image://localhost/cover.png")).toBe(true);
    expect(isLocalImageUrl("http://mcl-image.localhost/cover.png")).toBe(true);
    expect(isLocalImageUrl("https://asset.localhost/C%3A/cover.png")).toBe(true);
    expect(isLocalImageUrl("data:image/png;base64,AAA")).toBe(true);
    expect(isLocalImageUrl("/assets/default.webp")).toBe(true);
    expect(isLocalImageUrl("https://cdn.modrinth.com/data/icon.png")).toBe(false);
    expect(isLocalImageUrl("http://example.com/cover.png")).toBe(false);
    expect(isLocalImageUrl(null)).toBe(false);
  });

  it("adds width parameter only to local URLs", () => {
    expect(resolveCoverUrl("http://mcl-image.localhost/a.png", 300)).toBe(
      "http://mcl-image.localhost/a.png?w=320",
    );
    expect(resolveCoverUrl("https://cdn.modrinth.com/a.png", 300)).toBe(
      "https://cdn.modrinth.com/a.png",
    );
  });
});
