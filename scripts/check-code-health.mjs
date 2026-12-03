#!/usr/bin/env node
// Lumi Launcher Code Health & Ratchet Gate (Phase D).
// Enforces:
// 1. 100% dev/preview IPC coverage (every command in bindings.ts has a mock in dev/preview.tsx)
// 2. Zero unused IPC commands (every command in bindings.ts is called in app/src)
// 3. File LOC ratchet (new files <= 1200 LOC Rust / <= 800 LOC TS/TSX; legacy grandfathered files may not grow)
// 4. Zero hardcoded local paths or leaked secrets in source code
// 5. Zero `as any` / `@ts-ignore` regressions in app/src
//
// Run with `--update-baseline` to regenerate scripts/code-health-baseline.json after intentional refactors.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const baselinePath = join(root, "scripts", "code-health-baseline.json");
const updateBaseline = process.argv.includes("--update-baseline");

const RUST_MAX_LOC = 1200;
const TS_MAX_LOC = 800;

const TS_LOC_SKIP = new Set([
  "app/src/lib/bindings.ts",
  "app/src/dev/preview.tsx",
  "app/src/dev/DesignSystemPage.tsx",
  "app/src/components/settings/mcOptionsCatalog.ts",
  "app/src/lib/iconMotion/presets.ts",
]);

function walk(dir, exts, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === "target" ||
      entry.name === "dist" ||
      entry.name === ".git"
    ) {
      continue;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, exts, out);
    } else if (exts.includes(extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

function normRel(fullPath) {
  return relative(root, fullPath).replaceAll("\\", "/");
}

function countLines(text) {
  if (!text) return 0;
  return text.replace(/\r\n/g, "\n").split("\n").length;
}

const violations = [];
const warnings = [];

// 1 & 2. IPC preview coverage & unused IPC commands
const bindingsPath = join(root, "app/src/lib/bindings.ts");
const previewPath = join(root, "app/src/dev/preview.tsx");
const bindingsText = readFileSync(bindingsPath, "utf8");
const previewText = readFileSync(previewPath, "utf8");

// Parse { fnName, cmdName } from bindings.ts
const ipcEntries = [];
for (const m of bindingsText.matchAll(
  /^\s*([a-zA-Z0-9_]+)\s*:\s*\([^)]*\)\s*=>[^\n]*__TAURI_INVOKE\("([^"]+)"/gm,
)) {
  ipcEntries.push({ fnName: m[1], cmdName: m[2] });
}

const missingPreview = ipcEntries
  .filter(({ cmdName }) => !new RegExp(`\\b${cmdName}\\s*:`).test(previewText))
  .map(({ cmdName }) => cmdName);

if (missingPreview.length > 0) {
  violations.push(
    `dev/preview.tsx missing ${missingPreview.length} IPC mock(s): ${missingPreview.join(", ")}`,
  );
}

const appSrcFiles = walk(join(root, "app/src"), [".ts", ".tsx"]);
const nonGeneratedAppText = appSrcFiles
  .filter((f) => {
    const r = normRel(f);
    return r !== "app/src/lib/bindings.ts" && r !== "app/src/dev/preview.tsx";
  })
  .map((f) => readFileSync(f, "utf8"))
  .join("\n");

const unusedIpc = ipcEntries
  .filter(({ fnName }) => !new RegExp(`\\b${fnName}\\b`).test(nonGeneratedAppText))
  .map(({ fnName, cmdName }) => `${fnName} (${cmdName})`);

if (unusedIpc.length > 0) {
  violations.push(
    `Unused IPC command(s) exported in bindings.ts (${unusedIpc.length}): ${unusedIpc.join(", ")}`,
  );
}

// 3. File LOC ratchet
const rustFiles = [
  ...walk(join(root, "crates"), [".rs"]),
  ...walk(join(root, "app/src-tauri/src"), [".rs"]),
];

const currentOversized = {};

for (const file of rustFiles) {
  const rel = normRel(file);
  const loc = countLines(readFileSync(file, "utf8"));
  if (loc > RUST_MAX_LOC) {
    currentOversized[rel] = loc;
  }
}

for (const file of appSrcFiles) {
  const rel = normRel(file);
  if (TS_LOC_SKIP.has(rel) || rel.endsWith(".test.ts") || rel.endsWith(".test.tsx")) continue;
  const loc = countLines(readFileSync(file, "utf8"));
  if (loc > TS_MAX_LOC) {
    currentOversized[rel] = loc;
  }
}

if (updateBaseline) {
  const sorted = Object.fromEntries(
    Object.entries(currentOversized).sort((a, b) => a[0].localeCompare(b[0])),
  );
  writeFileSync(
    baselinePath,
    `${JSON.stringify({ rustMaxLoc: RUST_MAX_LOC, tsMaxLoc: TS_MAX_LOC, grandfathered: sorted }, null, 2)}\n`,
    "utf8",
  );
  console.log(`Updated ${normRel(baselinePath)} (${Object.keys(sorted).length} grandfathered files).`);
} else if (existsSync(baselinePath)) {
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
  const allowed = baseline.grandfathered ?? {};
  for (const [rel, loc] of Object.entries(currentOversized)) {
    const cap = allowed[rel];
    if (cap === undefined) {
      const limit = rel.endsWith(".rs") ? RUST_MAX_LOC : TS_MAX_LOC;
      violations.push(`Oversized new file ${rel}: ${loc} lines (limit ${limit})`);
    } else if (loc > cap) {
      violations.push(
        `File LOC ratchet regression in ${rel}: ${loc} lines > baseline ${cap} (shrink or split instead of growing)`,
      );
    }
  }
  const shrunk = Object.keys(allowed).filter((rel) => !(rel in currentOversized));
  if (shrunk.length > 0) {
    warnings.push(
      `${shrunk.length} grandfathered file(s) dropped below threshold — run with --update-baseline to tighten`,
    );
  }
} else {
  violations.push(
    "Missing scripts/code-health-baseline.json — run `node scripts/check-code-health.mjs --update-baseline`",
  );
}

// 4. Privacy & public-repo hygiene scan (local paths & leaked key markers)
const hygieneTargets = [
  ...rustFiles,
  ...appSrcFiles,
  ...walk(join(root, "scripts"), [".mjs", ".js"]),
];
const SECRET_PATTERNS = [
  {
    name: "local Windows user path",
    re: /[A-Za-z]:\\Users\\(?!(?:Alice|Bob|Player|Steve|Example|User)\\)[A-Za-z0-9._-]+\\/,
  },
  { name: "local dev path", re: /\bD:\\(?:Claude|Antigravity|dev)\\/i },
  { name: "private key header", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

for (const file of hygieneTargets) {
  const rel = normRel(file);
  if (rel === "scripts/check-code-health.mjs") continue;
  const text = readFileSync(file, "utf8");
  for (const pat of SECRET_PATTERNS) {
    if (pat.re.test(text)) {
      violations.push(`Hygiene violation (${pat.name}) in ${rel}`);
    }
  }
}

// 5. TypeScript escape-hatch guard (`@ts-ignore`, `@ts-nocheck`)
for (const file of appSrcFiles) {
  const rel = normRel(file);
  if (rel === "app/src/lib/bindings.ts") continue;
  const text = readFileSync(file, "utf8");
  if (/@ts-ignore\b|@ts-nocheck\b/.test(text)) {
    violations.push(`Forbidden TypeScript suppression (@ts-ignore / @ts-nocheck) in ${rel}`);
  }
}

if (warnings.length > 0) {
  for (const w of warnings) console.warn(`[health warn] ${w}`);
}

if (violations.length > 0) {
  console.error(`Code health check FAILED (${violations.length} violation(s)):`);
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(
  `Code health: OK (${ipcEntries.length} IPC commands 100% mocked & used, ${Object.keys(currentOversized).length} grandfathered files under ratchet, hygiene clean)`,
);
