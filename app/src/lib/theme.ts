import type { Backdrop, ThemeMode } from "./bindings";

export type ResolvedTheme = "light" | "dark";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const THEME_CACHE_KEY = "lumi.themeMode";

export function resolveTheme(mode: ThemeMode, systemPrefersDark: boolean): ResolvedTheme {
  if (mode === "light" || mode === "dark") return mode;
  return systemPrefersDark ? "dark" : "light";
}

export function cachedThemeMode(): ThemeMode | null {
  try {
    const raw = window.localStorage.getItem(THEME_CACHE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    // 隐私模式或无持久化存储环境下忽略
  }
  return null;
}

export function rememberThemeMode(mode: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_CACHE_KEY, mode);
  } catch {
    // 忽略存储不可用异常
  }
}

export function systemPrefersDark(): boolean {
  return window.matchMedia(DARK_QUERY).matches;
}

/** 系统深浅色变化时回调；返回取消监听的函数。 */
export function watchSystemTheme(onChange: (prefersDark: boolean) => void): () => void {
  const query = window.matchMedia(DARK_QUERY);
  const listener = (event: MediaQueryListEvent) => onChange(event.matches);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

export function applyTheme(theme: ResolvedTheme): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function applyBackdrop(backdrop: Backdrop): void {
  document.documentElement.dataset.backdrop = backdrop;
}

export function applyReduceMotion(reduce: boolean): void {
  document.documentElement.dataset.reduceMotion = String(reduce);
}
