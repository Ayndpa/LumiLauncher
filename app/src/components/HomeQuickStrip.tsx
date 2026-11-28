import { ArrowRight, Server } from "lucide-react";
import { LayoutGroup, motion } from "motion/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { HomeTarget } from "@/components/WorldPicker";
import type { InstanceSummary, RecentServer, RecentWorld } from "@/lib/bindings";
import { imageAt } from "@/lib/cover";
import { spring } from "@/lib/motion";

interface FilmstripItem {
  key: string;
  title: string;
  subtitle: string;
  imageUrl: string | null;
  pixelated: boolean;
  active: boolean;
  onSelect: () => void;
}

/**
 * 首页 2.5 无框电影胶片世界光轨（Cinema Filmstrip）：
 * - 彻底移除底部三联仪表盘黑盒（「服务器脉搏」「同步与更新」与外层黑底容器）；
 * - 仅保留最多 5 枚宽屏缩略小画幅轻浮于底部暗角，点击原地触发 340ms 全局 OKLCH 换色与主角切换；
 * - 单世界玩家自动隐藏切换带，把极致宽银幕空间留给画面本身。
 */
export function HomeQuickStrip({
  current,
  worlds,
  servers,
  instances,
  dimmed = false,
  onPick,
}: {
  current: HomeTarget;
  worlds: RecentWorld[];
  servers: RecentServer[];
  instances: InstanceSummary[];
  dimmed?: boolean;
  onPick: (next: HomeTarget) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const instanceName = (id: string) => instances.find((i) => i.id === id)?.name ?? id;

  const items: FilmstripItem[] = [];
  for (const w of worlds.slice(0, 5)) {
    const active = current.kind === "world" && current.instanceId === w.instanceId;
    items.push({
      key: `w:${w.instanceId}:${w.world.folder}`,
      title: w.world.name,
      subtitle: instanceName(w.instanceId),
      imageUrl: w.world.imageUrl ?? null,
      pixelated: w.world.imageKind === "icon",
      active,
      onSelect: () => onPick({ kind: "world", instanceId: w.instanceId }),
    });
  }
  for (const s of servers) {
    if (items.length >= 5) break;
    const active =
      current.kind === "server" &&
      current.instanceId === s.instanceId &&
      current.address === s.address;
    items.push({
      key: `s:${s.instanceId}:${s.address}`,
      title: s.name || s.address,
      subtitle: instanceName(s.instanceId),
      imageUrl: null,
      pixelated: false,
      active,
      onSelect: () => onPick({ kind: "server", instanceId: s.instanceId, address: s.address }),
    });
  }

  // 只有一个目标且没有更多实例时，彻底隐藏底栏，呈现 100% 纯净宽银幕
  if (items.length <= 1 && instances.length <= 1) return null;

  return (
    <LayoutGroup id="home-filmstrip">
      <div
        className={`flex items-center gap-2.5 px-12 pb-6 transition-[opacity,transform] duration-(--motion-enter) ${
          dimmed ? "pointer-events-none translate-y-1 opacity-20" : "opacity-100"
        }`}
      >
        {items.length > 1 && (
          <div className="flex min-w-0 items-center gap-2.5 overflow-x-auto py-1">
            {items.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={item.onSelect}
                aria-pressed={item.active}
                className={`group relative flex h-[54px] w-[156px] shrink-0 cursor-pointer items-end overflow-hidden rounded-row text-left transition-[opacity,transform,box-shadow] duration-(--motion-toggle) ease-out active:scale-98 ${
                  item.active
                    ? "-translate-y-0.5 opacity-100 shadow-raised ring-2 ring-accent"
                    : "opacity-65 ring-1 ring-hero-chip-line/55 hover:-translate-y-0.5 hover:opacity-100 hover:ring-hero-chip-line"
                }`}
              >
                {/* 缩略画幅底图：实景截图铺满，小图标则以细腻居中像素徽章配柔光底衬 */}
                {item.imageUrl && !item.pixelated ? (
                  <img
                    src={imageAt(item.imageUrl, 240)}
                    alt=""
                    loading="lazy"
                    className="absolute inset-0 size-full object-cover transition-transform duration-(--motion-enter) ease-out group-hover:scale-105"
                  />
                ) : (
                  <span
                    aria-hidden
                    className="absolute inset-0 flex items-center justify-end bg-hero-chip/70 pr-3"
                  >
                    {item.imageUrl ? (
                      <img
                        src={imageAt(item.imageUrl, 64)}
                        alt=""
                        loading="lazy"
                        className="size-8 rounded-badge opacity-85 [image-rendering:pixelated]"
                      />
                    ) : (
                      <Server className="size-4 text-accent/80" aria-hidden />
                    )}
                  </span>
                )}

                {/* 缩略图底部轻暗角，确保单行世界名在亮/暗封面下皆清晰 */}
                <span
                  aria-hidden
                  className="absolute inset-0 bg-linear-to-t from-hero-scrim/90 via-hero-scrim/25 via-55% to-transparent"
                />

                <span className="relative min-w-0 flex-1 px-2.5 pb-1.5">
                  <span className="block truncate font-medium text-xs text-on-hero">
                    {item.title}
                  </span>
                  <span className="block truncate text-2xs text-on-hero-muted/85">
                    {item.subtitle}
                  </span>
                </span>

                {item.active && (
                  <motion.span
                    layoutId="home-filmstrip-beam"
                    aria-hidden
                    className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-accent shadow-[0_0_8px_var(--accent)]"
                    transition={spring.silky}
                  />
                )}
              </button>
            ))}
          </div>
        )}

        {instances.length > 1 && (
          <button
            type="button"
            onClick={() => navigate("/instances")}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-control px-2.5 py-1.5 text-xs text-on-hero-muted/85 transition-colors duration-(--motion-press) hover:bg-hero-chip/55 hover:text-on-hero"
          >
            <span className="lumi-num">
              {t("home.quickStrip.allCount", { count: instances.length })}
            </span>
            <ArrowRight className="size-3.5" aria-hidden />
          </button>
        )}
      </div>
    </LayoutGroup>
  );
}
