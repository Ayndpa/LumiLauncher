import { domMax } from "motion/react";

/**
 * 异步加载 Motion 完整 DOM 能力集（含 layout / layoutId 共享投影动画）。
 * 在 App 启动读取设置期间并行预热，既不阻塞首屏关键 JS，又保证首帧渲染前就绪。
 */
export default domMax;
