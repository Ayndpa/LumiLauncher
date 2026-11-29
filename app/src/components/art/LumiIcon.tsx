import type { ReactNode } from "react";

export type LumiIconName =
  | "home"
  | "library"
  | "discover"
  | "add"
  | "play"
  | "settings"
  | "search"
  | "download"
  | "sun"
  | "moon"
  | "coffee";

const shapes: Record<LumiIconName, { layers: ReactNode; dot?: [number, number] }> = {
  home: {
    layers: (
      <>
        <g className="lumi-icon-outline lumi-part-roof">
          <path d="M5 19v-5a7 7 0 0 1 14 0v5" />
        </g>
        <g className="lumi-part-base">
          <path d="M5 19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1" />
        </g>
      </>
    ),
    dot: [12, 14],
  },
  library: {
    layers: (
      <>
        <g className="lumi-part-back">
          <path d="M7 7H5a1 1 0 0 0-1 1v11M8 4H6" />
        </g>
        <g className="lumi-icon-outline lumi-part-front">
          <path d="M11 4h7a2 2 0 0 1 2 2v13a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V7a3 3 0 0 1 3-3Z" />
        </g>
      </>
    ),
    dot: [15, 9],
  },
  discover: {
    layers: (
      <>
        <g className="lumi-icon-outline lumi-part-star">
          <path d="M12 3c1 5 4 8 9 9-5 1-8 4-9 9-1-5-4-8-9-9 5-1 8-4 9-9Z" />
        </g>
        <g className="lumi-part-companion">
          <path
            d="M18.5 3.5Q18.5 5.5 20.5 5.5Q18.5 5.5 18.5 7.5Q18.5 5.5 16.5 5.5Q18.5 5.5 18.5 3.5Z"
            strokeWidth="1.5"
          />
        </g>
      </>
    ),
    dot: [12, 12],
  },
  add: {
    layers: (
      <g className="lumi-icon-outline lumi-part-cross">
        <path d="M12 4v5m0 6v5M4 12h5m6 0h5" />
      </g>
    ),
    dot: [12, 12],
  },
  play: {
    layers: (
      <>
        <g className="lumi-part-echo">
          <path d="M11.5 8.5 15.5 12l-4 3.5" strokeOpacity="0.5" />
        </g>
        <g className="lumi-icon-outline lumi-part-primary">
          <path d="M14 9 7.5 5.3A1.5 1.5 0 0 0 5 6.6v10.8a1.5 1.5 0 0 0 2.5 1.3L14 15" />
        </g>
      </>
    ),
    dot: [17.5, 12],
  },
  settings: {
    layers: (
      <g className="lumi-icon-outline lumi-part-gear">
        <path d="m10 4-.7 2.3-2 .9-2.1-.8-1.9 3.2L5 11.1v2l-1.7 1.5 1.9 3.2 2.1-.8 2 .9L10 20h4l.7-2.1 2-.9 2.1.8 1.9-3.2-1.7-1.5v-2l1.7-1.5-1.9-3.2-2.1.8-2-.9L14 4Z" />
      </g>
    ),
    dot: [12, 12],
  },
  search: {
    layers: (
      <>
        <g className="lumi-part-lens">
          <circle cx="11" cy="11" r="7.5" />
          <path d="m20.5 20.5-4.2-4.2" />
        </g>
        <g className="lumi-part-glint">
          <path d="M7.2 9.2A4.5 4.5 0 0 1 9.8 6.7" strokeWidth="1.6" />
        </g>
      </>
    ),
  },
  download: {
    layers: (
      <>
        <g className="lumi-part-arrow">
          <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5" />
        </g>
        <g className="lumi-part-tray">
          <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
        </g>
      </>
    ),
  },
  sun: {
    layers: (
      <>
        <g className="lumi-part-core">
          <circle cx="12" cy="12" r="4" />
        </g>
        <g className="lumi-part-rays">
          <path d="M12 2v2" />
          <path d="M19.07 4.93l-1.41 1.41" />
          <path d="M22 12h-2" />
          <path d="M19.07 19.07l-1.41-1.41" />
          <path d="M12 22v-2" />
          <path d="M4.93 19.07l1.41-1.41" />
          <path d="M2 12h2" />
          <path d="M4.93 4.93l1.41 1.41" />
        </g>
      </>
    ),
  },
  moon: {
    layers: (
      <>
        <g className="lumi-part-crescent">
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </g>
        <g className="lumi-part-companion">
          <path
            d="M18.5 3.5Q18.5 5.5 20.5 5.5Q18.5 5.5 18.5 7.5Q18.5 5.5 16.5 5.5Q18.5 5.5 18.5 3.5Z"
            strokeWidth="1.5"
          />
        </g>
      </>
    ),
  },
  coffee: {
    layers: (
      <>
        <g className="lumi-part-cup">
          <path d="M17 8h1a4 4 0 1 1 0 8h-1" />
          <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
        </g>
        <g className="lumi-part-steam-1">
          <path d="M6 5c-.6-.7-.6-1.3 0-2s.6-1.3 0-1.8" />
        </g>
        <g className="lumi-part-steam-2">
          <path d="M10 5c-.6-.7-.6-1.3 0-2s.6-1.3 0-1.8" />
        </g>
        <g className="lumi-part-steam-3">
          <path d="M14 5c-.6-.7-.6-1.3 0-2s.6-1.3 0-1.8" />
        </g>
      </>
    ),
  },
};

/** 微光的常用入口图标。24 像素网格和 2 像素圆头线与 lucide 保持一致，每个图标拆分可独立动画的局部图层。 */
export function LumiIcon({
  name,
  active = false,
  className = "",
}: {
  name: LumiIconName;
  active?: boolean;
  className?: string;
}) {
  const { layers, dot } = shapes[name];
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {layers}
      {dot && (
        <circle
          cx={dot[0]}
          cy={dot[1]}
          r="1.5"
          stroke="none"
          fill="currentColor"
          className={active ? "lumi-icon-dot lumi-icon-lit text-accent" : "lumi-icon-dot"}
        />
      )}
    </svg>
  );
}
