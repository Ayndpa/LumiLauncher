/**
 * 迷你首页 2.0：同步 2.0 空间外壳与色阶令牌绘制（标题栏居中搜索胶囊、左浮动空间轨、
 * 沉浸天穹 + 主角 + 底部微型 Bento 快捷带）；深浅色与主色一点即随动变色。
 */
export function MiniHome({ small = false }: { small?: boolean }) {
  const size = small ? "w-full" : "w-80";
  return (
    <div
      aria-hidden
      className={`${size} overflow-hidden rounded-panel border border-line bg-bg text-left shadow-overlay`}
    >
      <div className={`flex items-center justify-between ${small ? "h-4 px-1.5" : "h-7 px-2.5"}`}>
        <span className={`rounded-icon bg-accent ${small ? "size-1.5" : "size-2.5"}`} />
        <span
          className={`rounded-control border border-line-subtle bg-surface ${
            small ? "h-1.5 w-10" : "h-3 w-28"
          }`}
        />
        <span className="flex items-center gap-1">
          {[0, 1, 2].map((i) => (
            <span key={i} className={`rounded-icon bg-line ${small ? "size-1" : "size-1.5"}`} />
          ))}
        </span>
      </div>
      <div className={`flex ${small ? "h-16" : "h-46"}`}>
        <div
          className={`flex flex-col items-center justify-between ${
            small ? "w-4 py-1" : "w-9 py-2"
          }`}
        >
          <div
            className={`flex flex-col items-center rounded-control border border-line-subtle bg-surface ${
              small ? "gap-0.5 p-0.5" : "gap-1.5 p-1"
            }`}
          >
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={`rounded-row ${small ? "size-1.5" : "size-3.5"} ${
                  i === 0 ? "bg-accent" : "bg-surface-2"
                }`}
              />
            ))}
          </div>
          <span className={`rounded-icon bg-surface-hover ${small ? "size-1.5" : "size-3"}`} />
        </div>
        <div className="relative flex-1 overflow-hidden rounded-tl-panel border-line-subtle border-t border-l bg-linear-to-b from-sky-top to-sky-bottom">
          <span
            className={`absolute rounded-icon bg-radial from-glow to-transparent to-70% ${
              small ? "-top-3 -right-3 size-12" : "-top-6 -right-6 size-32"
            }`}
          />
          <div
            className={`absolute flex flex-col ${
              small ? "bottom-3.5 left-1.5 gap-0.5" : "bottom-11 left-3.5 gap-1"
            }`}
          >
            <span className={`rounded-tag bg-fg/80 ${small ? "h-1.5 w-10" : "h-3 w-24"}`} />
            <span className={`rounded-tag bg-fg-muted/50 ${small ? "h-1 w-6" : "h-1.5 w-14"}`} />
          </div>
          <div
            className={`absolute flex items-center ${
              small ? "right-1.5 bottom-3.5 gap-0.5" : "right-3.5 bottom-11 gap-1.5"
            }`}
          >
            <span
              className={`rounded-cta bg-accent shadow-cta ${small ? "h-2.5 w-6" : "h-6 w-16"}`}
            />
            <span className={`rounded-icon bg-surface ${small ? "size-2.5" : "size-6"}`} />
          </div>
          {!small && (
            <div className="absolute right-3.5 bottom-2 left-3.5 grid grid-cols-3 gap-1.5">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className={`h-5 rounded-row border ${
                    i === 0
                      ? "border-line-accent bg-surface/85"
                      : "border-hero-chip-line bg-hero-chip/70"
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
