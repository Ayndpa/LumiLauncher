import { Check, ChevronUp } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CtaButton } from "@/components/ui/CtaButton";
import { LightSpinner } from "@/components/ui/LightSpinner";
import { Tag } from "@/components/ui/Tag";
import { jobTitle } from "@/lib/jobLabels";
import { duration, ease, spring } from "@/lib/motion";
import { isActive, useGameStore } from "@/stores/game";

/**
 * 从实例进来添加内容时，页面底下的小胶囊：「装好了 3 个 · 进世界试试」。
 * 2.0 升级：展示目标实例徽章并支持点击展开已队列明细，直接悬浮于 z-(--z-dock)。
 */
export function InstallTray({
  instanceId,
  instanceName,
}: {
  instanceId: string;
  instanceName?: string;
}) {
  const { t } = useTranslation();
  const jobs = useGameStore((s) => s.jobs);
  const launch = useGameStore((s) => s.launch);
  const running = useGameStore((s) => isActive(s.sessions[instanceId]));
  const recent = useGameStore((s) => s.recentWorlds?.find((r) => r.instanceId === instanceId));
  const [since] = useState(() => Date.now());
  const [expanded, setExpanded] = useState(false);

  const { mine, done, busy } = useMemo(() => {
    const list = Object.values(jobs).filter(
      (j) => j.key.startsWith(`content:${instanceId}:`) && (j.startedAt ?? 0) >= since,
    );
    return {
      mine: list,
      done: list.filter((j) => j.state === "succeeded").length,
      busy: list.filter((j) => j.state === "running").length,
    };
  }, [jobs, instanceId, since]);

  const show = (done > 0 || busy > 0) && !running;
  const world = recent?.quickPlay ? recent.world : undefined;

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="-translate-x-1/2 fixed bottom-6 left-[calc(50%+36px)] z-(--z-dock) flex flex-col items-center gap-2"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0, transition: spring.float }}
          exit={{
            opacity: 0,
            y: 16,
            transition: { duration: duration.overlay, ease: ease.in },
            pointerEvents: "none",
          }}
        >
          <AnimatePresence>
            {expanded && mine.length > 0 && (
              <motion.ul
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1, transition: spring.sheet }}
                exit={{
                  opacity: 0,
                  y: 8,
                  transition: { duration: duration.press, ease: ease.in },
                  pointerEvents: "none",
                }}
                className="w-80 max-h-48 space-y-1 overflow-y-auto rounded-panel border border-line bg-overlay p-2 text-fg shadow-overlay"
              >
                {mine.map((job) => (
                  <li
                    key={job.id}
                    className="flex items-center gap-2 rounded-row px-2 py-1.5 text-xs"
                  >
                    {job.state === "running" ? (
                      <LightSpinner className="size-3.5 shrink-0 text-accent" />
                    ) : (
                      <Check className="size-3.5 shrink-0 text-success" aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 truncate">{jobTitle(job, t)}</span>
                  </li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
          <div className="flex items-center gap-3 rounded-cta border border-line bg-overlay py-1.5 pr-1.5 pl-4 shadow-floating-glow">
            {instanceName && <Tag className="max-w-32 truncate">{instanceName}</Tag>}
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-control px-1.5 py-1 text-sm transition-colors duration-(--motion-press) hover:bg-surface-hover"
            >
              {busy > 0 && <LightSpinner className="size-4 text-accent" />}
              <span className="lumi-num">
                {busy > 0
                  ? t("discover.tray.busy", { n: busy, done })
                  : t("discover.tray.done", { n: done })}
              </span>
              <ChevronUp
                className={`size-3.5 text-fg-muted transition-transform duration-(--motion-toggle) ${
                  expanded ? "rotate-180" : ""
                }`}
                aria-hidden
              />
            </button>
            <CtaButton
              size="md"
              label={world ? t("discover.tray.play") : t("play.start")}
              sub={world ? t("home.world.resumeSub", { world: world.name }) : undefined}
              disabled={busy > 0}
              onClick={() => void launch(instanceId, world?.folder)}
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
