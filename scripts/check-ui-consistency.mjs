// UI consistency gate (docs/DESIGN.md §5–§7: §5.8 lists what it checks).
// Fails when components outside `components/ui/` reintroduce the patterns that made the UI
// fragmented: raw surface backgrounds used as containers, shadows stacked on materials,
// runtime blur, color literals, unmanaged infinite animations, ad-hoc z-index, hand-rolled tablists,
// hand-written selected states, ad-hoc press scales, raw radii, layout-property transitions, off-tier icon sizes
// (only 12 / 16 / 20 / 24 px), and hand-made notices, accent badges, icon tiles, solid buttons and font sizes.
//
// A line can opt out of one rule with a trailing comment: `// ui-allow: <rule>` (JS) or
// `{/* ui-allow: <rule> */}` (JSX), and must say why next to it.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../app/src/", import.meta.url));

/** Folders that define the design system itself, or are dev-only / art with fixed palettes. */
const EXEMPT_DIRS = ["components/ui/", "dev/", "components/art/"];
/** Single files exempt from every rule, with the reason. */
const EXEMPT_FILES = {
  // The onboarding "mini home" is a scaled-down drawing of the app; it imitates raw surfaces on purpose.
  "components/onboarding/MiniHome.tsx": "illustration of the UI",
  // Procedural pixel avatars pick hair and skin colors from a hash; they are artwork, not UI chrome.
  "lib/avatar.ts": "procedural pixel art",
};

/** Class strings in a ternary branch: `cond ? "…"`, a line starting with `: "…"`, or `"…" : "…"` on one line. */
const BRANCH = /(?:\?|^\s*:|["'`]\s*:)\s*(?:\/\*.*?\*\/\s*)?["'`]([^"'`]*)/g;
const branches = (line) => [...line.matchAll(BRANCH)].map((m) => m[1]);
/** Every string literal on the line (class lists live in them). */
const strings = (line) => [...line.matchAll(/["'`]([^"'`]*)["'`]/g)].map((m) => m[1]);
/** Utilities that already put `scale` in their own transition (styles/global.css), or a Tailwind transition that does. */
const SCALE_AWARE =
  /lumi-(mat-(float|card|well)|choice|option|toggle|thumb|swatch|dropzone|melted-icon|btn-ghost)|(?<![\w-])transition(?![\w-])|transition-transform|transition-\[[^\]]*\bscale\b/;

const RULES = [
  {
    id: "raw-surface",
    why: "use a lumi-mat-* material instead of a raw surface background (hover: / focus: prefixes count too)",
    test: (line) =>
      /(?<![\w/-])(?:[a-z-]+:)*bg-(surface|surface-2|surface-elevated|surface-recessed|overlay|overlay-card|hero-chip)(\/\d+)?(?![\w-])/.test(
        line,
      ),
  },
  {
    id: "hand-selection",
    why: "selected state comes from ui/ChoiceCard, NavItem, ListOption, ActionChip, Segmented, ToggleIconButton, Swatch (or aria-* / data-selected on lumi-choice / lumi-option)",
    test: (line) =>
      branches(line).some((cls) =>
        /(?<![\w:-])(bg-accent-soft|bg-sel|text-sel-fg|border-sel-edge|ring-accent|bg-accent\/\d+)(?![\w-])/.test(
          cls,
        ),
      ),
  },
  {
    id: "accent-as-state-text",
    why: "text-accent is too low-contrast for state text; use text-accent-text (good news) or text-sel-fg (selected)",
    test: (line) => branches(line).some((cls) => /(?<![\w:-])text-accent(?![\w-])/.test(cls)),
  },
  {
    id: "press-scale",
    why: "press feedback only comes from lumi-press / lumi-press-wide (reads --press-scale)",
    test: (line) => /(?<![\w-])active:scale-/.test(line) || /\bwhileTap=/.test(line),
  },
  {
    id: "press-transition",
    why: "an element with lumi-press must transition scale, or the press jumps",
    test: (line) =>
      strings(line).some((cls) => /lumi-press/.test(cls)) && !SCALE_AWARE.test(line),
  },
  {
    id: "raw-radius",
    why: "radius only from the five tiers (rounded-badge / row / panel / dialog / pill) and their derivatives",
    test: (line) => /(?<![\w-])rounded-(full|\[)/.test(line),
  },
  {
    id: "mat-hover-bg",
    why: "a material owns its hover; do not add hover:bg-* on the same element",
    test: (line) =>
      strings(line).some(
        (cls) => /lumi-mat-(float|panel|card|well)/.test(cls) && /(?<![\w-])hover:bg-/.test(cls),
      ),
  },
  {
    id: "layout-transition",
    why: "only transform and opacity animate; use Motion layout / scale instead of width, height or padding",
    test: (line) =>
      /transition-\[[^\]]*\b(width|height|padding|box-shadow|border-radius)\b/.test(line),
  },
  {
    id: "hand-notice",
    why: "a tinted box with padding is a notice; use ui/Notice (info / success / warning / danger)",
    test: (line) =>
      strings(line).some(
        (cls) =>
          /(?<![\w:-])bg-(accent|warning|danger|success)(-soft|\/\d+)(?![\w-])/.test(cls) &&
          /(?<![\w-])rounded-(panel|row)(?![\w-])/.test(cls) &&
          /(?<![\w-])(p|px|py)-\d/.test(cls),
      ),
  },
  {
    id: "hand-icon-tile",
    why: "an accent square holding an icon is ui/IconTile (32 / 40 / 48)",
    test: (line) =>
      strings(line).some(
        (cls) =>
          /(?<![\w:-])bg-accent-soft(?![\w-])/.test(cls) &&
          /(?<![\w-])place-items-center(?![\w-])/.test(cls) &&
          /(?<![\w-])size-\d+(?![\w.-])/.test(cls) &&
          !/(?<![\w-])font-/.test(cls),
      ),
  },
  {
    id: "accent-badge",
    why: 'accent text on an accent-soft badge is too faint; use ui/Tag tone="accent" (or text-accent-text)',
    test: (line) =>
      strings(line).some(
        (cls) =>
          /(?<![\w:-])bg-accent-soft(?![\w-])/.test(cls) &&
          /(?<![\w:-])text-accent(?![\w-])/.test(cls),
      ),
  },
  {
    id: "hand-solid-button",
    why: "solid buttons come from ui/Button / IconButton / CtaButton (glaze: lumi-btn-solid), not shadow-cta by hand",
    test: (line) => /(?<![\w:/-])shadow-cta(?![\w-])/.test(line),
  },
  {
    id: "font-size-literal",
    why: "font sizes are the scale only (text-2xs / xs / sm / base / lg / xl / 2xl / 3xl / hero)",
    test: (line) => /(?<![\w-])text-\[\d/.test(line),
  },
  {
    id: "placeholder-container",
    why: "bg-placeholder is for images that have not loaded; containers pick a lumi-mat-* material",
    test: (line) =>
      strings(line).some(
        (cls) =>
          /(?<![\w:-])bg-placeholder(?![\w-])/.test(cls) && /(?<![\w-])p[xytblr]?-\d/.test(cls),
      ),
  },
  {
    id: "raw-shadow",
    why: "materials own their shadow; do not add elevation shadows by hand",
    test: (line) =>
      /(?<![\w:/-])shadow-(raised|overlay|dialog|floating-glow|card-hover|recessed)(?![\w-])/.test(
        line,
      ),
  },
  {
    id: "mat-stack",
    why: "a lumi-mat-* element must not also set bg-* / shadow-* / border color",
    test: (line) =>
      /lumi-mat-(float|panel|card|well)/.test(line) &&
      /["'`][^"'`]*lumi-mat-(float|panel|card|well)[^"'`]*["'`]/.test(line) &&
      /(?<![\w:/-])(bg-(?!accent-soft|danger|transparent)[a-z]|shadow-(?!none)[a-z]|border-(line|hero|accent)(?![\w-]*:))/.test(
        line.match(/["'`][^"'`]*lumi-mat-(float|panel|card|well)[^"'`]*["'`]/)?.[0] ?? "",
      ),
  },
  {
    id: "runtime-blur",
    why: "blur lives only inside lumi-mat-float; page backgrounds use pre-blurred images",
    test: (line) =>
      /backdrop-blur|(?<![\w-])blur-(\[|sm|md|lg|xl|2xl|3xl)|filter:\s*`?blur\(/i.test(line),
  },
  {
    id: "transition-all",
    why: "never use transition-all; animate only explicit transform/opacity/color properties",
    test: (line) => /(?<![\w-])transition-all(?![\w-])/.test(line),
  },
  {
    id: "svg-native-title",
    why: "native SVG <title> triggers browser gray tooltips; use ui/HoverHint or aria-label",
    test: (line) => /<title[\s>]/.test(line),
  },
  {
    id: "panel-blur-scope",
    why: "lumi-mat-panel is reserved for AppShell [data-board], Dialog, and LogDrawer to enforce the <= 2 blur layers budget; use lumi-mat-card inside pages",
    test: (line, rel) =>
      /(?<![\w-])lumi-mat-panel(?![\w-])/.test(line) &&
      rel !== "layouts/AppShell.tsx" &&
      rel !== "components/LogDrawer.tsx",
  },
  {
    id: "color-literal",
    why: "use tokens; canvases read computed token values",
    test: (line) =>
      /(["'`(\s:])#[0-9a-fA-F]{3,8}\b|\brgba?\(|\boklch\(|\bhsla?\(/.test(line) &&
      !/^\s*(\/\/|\*|\/\*)/.test(line),
  },
  {
    id: "unmanaged-animation",
    why: "animate-pulse ignores game pause; use lumi-skeleton",
    test: (line) => /(?<![\w-])animate-pulse(?![\w-])/.test(line),
  },
  {
    id: "adhoc-z",
    why: "use the --z-* tokens",
    test: (line) => /(?<![\w-])z-\[\d+\]/.test(line),
  },
  {
    id: "handmade-tablist",
    why: "tabs come only from ui/Tabs (switch content) or ui/Segmented (switch filters)",
    test: (line) => /role=["{]["']?tablist/.test(line),
  },
];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(tsx|ts)$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== "bindings.ts")
      out.push(full);
  }
  return out;
}

/**
 * Icon sizes are 12 / 16 / 20 / 24 px (size-3 / 4 / 5 / 6, docs/DESIGN.md §5.6). The old 10 / 14 / 18 px sizes
 * uses the four canonical icon size tiers; a component tag (`<Check … />`, `<LumiIcon … />`, may span several lines)
 * must not bring them back. Components in ui/ count too; only the dev-only pages are skipped.
 */
const ICON_SIZE = /(?<![\w:-])(size-(2\.5|3\.5|4\.5)|h-(2\.5|3\.5|4\.5) w-(2\.5|3\.5|4\.5))(?![\w.-])/;
const COMPONENT_TAG = /<[A-Z]\w*\b[^>]*>/gs;
const HTML_TAG_WITH_TITLE = /<(button|div|span|a|img|input|label|li|p|td|th|svg|article|section)\b[^>]*\btitle=/gs;
const LAYOUT_ID_TRANSFORM = /<[A-Za-z][\w.]*\b[^>]*\blayoutId=[^>]*transition-transform|<[A-Za-z][\w.]*\b[^>]*transition-transform[^>]*\blayoutId=/gs;
const iconSizeViolations = [];

const violations = [];
for (const file of walk(root)) {
  const rel = relative(root, file).split(sep).join("/");
  const source = readFileSync(file, "utf8");
  // 图标尺寸与跨行原生 title/layoutId 冲突连同全站一起查（跳过开发页）
  if (!rel.startsWith("dev/")) {
    for (const match of source.matchAll(COMPONENT_TAG)) {
      if (!ICON_SIZE.test(match[0])) continue;
      const line = source.slice(0, match.index).split("\n").length;
      iconSizeViolations.push(`${rel}:${line}  ${match[0].replace(/\s+/g, " ").slice(0, 120)}`);
    }
    if (!EXEMPT_DIRS.some((dir) => rel.startsWith(dir)) && !(rel in EXEMPT_FILES)) {
      for (const match of source.matchAll(HTML_TAG_WITH_TITLE)) {
        if (/ui-allow:\s*native-title\b/.test(match[0])) continue;
        const line = source.slice(0, match.index).split("\n").length;
        violations.push({
          rel,
          line,
          rule: { id: "native-title", why: "native HTML title= triggers OS gray tooltips; use ui/Tooltip, ui/HoverHint, or ui/Truncated" },
          text: match[0].replace(/\s+/g, " ").slice(0, 140),
        });
      }
      for (const match of source.matchAll(LAYOUT_ID_TRANSFORM)) {
        const line = source.slice(0, match.index).split("\n").length;
        violations.push({
          rel,
          line,
          rule: { id: "layout-id-transform", why: "do not combine layoutId with CSS transition-transform; put hover scale on an inner child" },
          text: match[0].replace(/\s+/g, " ").slice(0, 140),
        });
      }
    }
  }
  if (EXEMPT_DIRS.some((dir) => rel.startsWith(dir)) || rel in EXEMPT_FILES) continue;
  const lines = source.split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const rule of RULES) {
      if (!rule.test(line, rel)) continue;
      if (new RegExp(`ui-allow:\\s*${rule.id}\\b`).test(line)) continue;
      violations.push({ rel, line: index + 1, rule, text: line.trim().slice(0, 140) });
    }
  });
}

if (iconSizeViolations.length > 0) {
  for (const v of iconSizeViolations) console.error(`${v}  [icon-size]`);
  console.error(
    `\n  ${String(iconSizeViolations.length).padStart(4)}  icon-size — icons are 12 / 16 / 20 / 24 px (size-3 / 4 / 5 / 6); 10 / 14 / 18 px are gone\n`,
  );
  process.exitCode = 1;
}

if (violations.length > 0) {
  const byRule = new Map();
  for (const v of violations) byRule.set(v.rule.id, (byRule.get(v.rule.id) ?? 0) + 1);
  for (const v of violations) {
    console.error(`${v.rel}:${v.line}  [${v.rule.id}] ${v.text}`);
  }
  console.error("");
  for (const [id, count] of byRule) {
    const rule = RULES.find((r) => r.id === id);
    console.error(`  ${String(count).padStart(4)}  ${id} — ${rule?.why}`);
  }
  console.error(`\nUI consistency: ${violations.length} violation(s).`);
  process.exit(1);
}
if (iconSizeViolations.length > 0) {
  console.error(`UI consistency: ${iconSizeViolations.length} icon size violation(s).`);
} else {
  console.log("UI consistency: OK");
}
