// 首页「资讯与灵感」的小工具：资讯分类、未读条数。

/** 后端归好的资讯分类（app/src-tauri/src/news.rs）：更新、快照、发行说明、文章、活动 */
export const NEWS_KINDS = ["update", "snapshot", "patch", "article", "event"] as const;
export type NewsKind = (typeof NEWS_KINDS)[number];

/** 认不出的分类（老缓存里的旧写法）按「文章」显示 */
export function newsKind(category: string): NewsKind {
  return (NEWS_KINDS as readonly string[]).includes(category) ? (category as NewsKind) : "article";
}

/** 比看过的那条还新的有几条（资讯从新到旧排；没看过、或看过的那条已经不在列表里时全算新的，最多 9） */
export function unreadCount(news: readonly { id: string }[], seenId: string | null): number {
  if (news.length === 0) return 0;
  const seenAt = seenId ? news.findIndex((entry) => entry.id === seenId) : -1;
  return Math.min(9, seenAt === -1 ? news.length : seenAt);
}
