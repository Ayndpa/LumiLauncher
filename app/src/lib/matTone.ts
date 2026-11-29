// Lumi Glass 的色调跟着位置走（docs/DESIGN.md 第 5 节）：压在世界截图上的区域挂 data-mat="obsidian"。
// 菜单、下拉、悬浮卡用 portal 挂到 body 上，脱离了原来的区域，所以打开时从触发它的元素往上找一次，
// 把同样的 data-mat 写到浮层自己身上，截图上弹出的菜单在浅色主题下也是黑曜石。

export type MatTone = "obsidian";

/** 触发元素在不在黑曜石区域里；不在时返回 undefined（浮层跟着主题走） */
export function matToneOf(element: Element | null | undefined): MatTone | undefined {
  return element?.closest('[data-mat="obsidian"]') ? "obsidian" : undefined;
}
