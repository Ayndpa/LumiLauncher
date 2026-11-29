// UI consistency gate (docs/DESIGN.md §5–§7, "One material: Lumi Glass").
// Fails when components outside `components/ui/` reintroduce the patterns that made the UI
// fragmented: raw surface backgrounds used as containers, shadows stacked on materials,
// runtime blur, color literals, unmanaged infinite animations, ad-hoc z-index or hand-rolled tablists.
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

const RULES = [
  {
    id: "raw-surface",
    why: "use a lumi-mat-* material instead of a raw surface background",
    test: (line) =>
      /(?<![\w:/-])bg-(surface|surface-2|surface-elevated|surface-recessed|overlay|overlay-card|hero-chip|control-track|glass-hud|surface-hud)(\/\d+)?(?![\w-])/.test(
        line,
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
    test: (line) => /backdrop-blur|(?<![\w-])blur-(\[|sm|md|lg|xl|2xl|3xl)|filter:\s*blur/.test(line),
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

const violations = [];
for (const file of walk(root)) {
  const rel = relative(root, file).split(sep).join("/");
  if (EXEMPT_DIRS.some((dir) => rel.startsWith(dir)) || rel in EXEMPT_FILES) continue;
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const rule of RULES) {
      if (!rule.test(line)) continue;
      if (new RegExp(`ui-allow:\\s*${rule.id}\\b`).test(line)) continue;
      violations.push({ rel, line: index + 1, rule, text: line.trim().slice(0, 140) });
    }
  });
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
console.log("UI consistency: OK");
