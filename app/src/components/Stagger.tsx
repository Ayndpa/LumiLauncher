import { motion, type Variants } from "motion/react";
import type { ReactNode } from "react";
import { duration, ease, staggerDelay } from "@/lib/motion";

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.028 } },
};

const item: Variants = {
  hidden: { opacity: 0, y: 8 },
  show: (index = 0) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: duration.enter,
      ease: ease.out,
      delay: staggerDelay(index),
    },
  }),
};

/** 子元素依次错开入场（对数延迟上限 180ms；严禁用于虚拟列表行）。 */
export function Stagger({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <motion.div className={className} variants={container} initial="hidden" animate="show">
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  index = 0,
  className,
  children,
}: {
  index?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <motion.div className={className} variants={item} custom={index}>
      {children}
    </motion.div>
  );
}
