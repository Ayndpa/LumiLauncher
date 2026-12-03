#!/usr/bin/env node
// Lumi Launcher 整进程树内存基准与回归门禁（Windows）
// 汇总运行中的 launcher-app.exe 及其全部子 msedgewebview2.exe（Browser/Renderer/GPU/Utility）
// 的 Working Set / Private Bytes，并对照阶段预算断言。
//
// 用法：
//   node scripts/bench-memory.mjs [--mode idle|peak|playing|tray] [--pid <进程号>] [--out <json路径>]
// 环境变量覆盖：
//   LUMI_MEM_BUDGET_MB   覆盖当前模式总内存红线（MB）
//   LUMI_BENCH_OUT       输出 JSON 采样报告路径（绝不硬编码本机路径）

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const BUDGET_MB_BY_MODE = {
  idle: 220,
  peak: 340,
  playing: 140,
  tray: 35,
};

function parseArgs(argv) {
  let mode = "idle";
  let out = process.env.LUMI_BENCH_OUT ?? null;
  let pid = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--mode" && argv[i + 1]) {
      mode = argv[i + 1];
      i += 1;
    } else if (argv[i] === "--out" && argv[i + 1]) {
      out = argv[i + 1];
      i += 1;
    } else if (argv[i] === "--pid" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed > 0) pid = parsed;
      i += 1;
    }
  }
  return { mode, out, pid };
}

if (process.platform !== "win32") {
  console.error("bench-memory.mjs currently supports Windows only.");
  process.exit(2);
}

const { mode, out, pid } = parseArgs(process.argv.slice(2));
const envBudget = Number(process.env.LUMI_MEM_BUDGET_MB);
const budgetMb =
  Number.isFinite(envBudget) && envBudget > 0
    ? envBudget
    : (BUDGET_MB_BY_MODE[mode] ?? BUDGET_MB_BY_MODE.idle);

const rootFilter = pid
  ? `ProcessId=${pid}`
  : "Name='launcher-app.exe' OR Name='Lumi.exe'";

const ps = `
$roots = Get-CimInstance Win32_Process -Filter "${rootFilter}"
if (-not $roots) { Write-Output "[]"; exit 0 }
$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine, WorkingSetSize, PageFileUsage
$wanted = New-Object 'System.Collections.Generic.HashSet[int]'
foreach ($r in $roots) { [void]$wanted.Add([int]$r.ProcessId) }
$changed = $true
while ($changed) {
  $changed = $false
  foreach ($p in $all) {
    if ($wanted.Contains([int]$p.ParentProcessId) -and -not $wanted.Contains([int]$p.ProcessId)) {
      [void]$wanted.Add([int]$p.ProcessId)
      $changed = $true
    }
  }
}
$perfMap = @{}
Get-CimInstance Win32_PerfRawData_PerfProc_Process -ErrorAction SilentlyContinue | ForEach-Object {
  $perfMap[[int]$_.IDProcess] = [double]$_.WorkingSetPrivate
}
$rows = $all | Where-Object { $wanted.Contains([int]$_.ProcessId) } | ForEach-Object {
  $kind = "rust-host"
  if ($_.Name -like "*webview2*") {
    $cmd = [string]$_.CommandLine
    if ($cmd -match "--type=gpu-process") { $kind = "webview2-gpu" }
    elseif ($cmd -match "--type=renderer") { $kind = "webview2-renderer" }
    elseif ($cmd -match "--type=utility") { $kind = "webview2-utility" }
    else { $kind = "webview2-browser" }
  }
  $privWsBytes = if ($perfMap.ContainsKey([int]$_.ProcessId)) { $perfMap[[int]$_.ProcessId] } else { [double]$_.WorkingSetSize }
  [PSCustomObject]@{
    pid = [int]$_.ProcessId
    name = [string]$_.Name
    kind = $kind
    privateWorkingSetMb = [math]::Round($privWsBytes / 1MB, 1)
    workingSetMb = [math]::Round(([double]$_.WorkingSetSize) / 1MB, 1)
    privateCommitMb = [math]::Round(([double]$_.PageFileUsage) / 1024, 1)
  }
}
$rows | ConvertTo-Json -Compress
`;

const raw = execFileSync("powershell", ["-NoProfile", "-Command", ps], {
  encoding: "utf8",
  maxBuffer: 8 * 1024 * 1024,
}).trim();

const parsed = raw ? JSON.parse(raw) : [];
const processes = Array.isArray(parsed) ? parsed : [parsed];

if (processes.length === 0) {
  console.error("No running launcher-app.exe / Lumi.exe process found. Launch the app first.");
  process.exit(1);
}

const byKind = {};
const byKindGross = {};
let totalPrivWsMb = 0;
let totalWsMb = 0;
let totalPrivateMb = 0;
for (const p of processes) {
  totalPrivWsMb += p.privateWorkingSetMb;
  totalWsMb += p.workingSetMb;
  totalPrivateMb += p.privateCommitMb;
  byKind[p.kind] = +((byKind[p.kind] ?? 0) + p.privateWorkingSetMb).toFixed(1);
  byKindGross[p.kind] = +((byKindGross[p.kind] ?? 0) + p.workingSetMb).toFixed(1);
}

const report = {
  timestamp: new Date().toISOString(),
  mode,
  budgetMb,
  processCount: processes.length,
  totalPrivateWorkingSetMb: +totalPrivWsMb.toFixed(1),
  totalWorkingSetMb: +totalWsMb.toFixed(1),
  totalPrivateCommitMb: +totalPrivateMb.toFixed(1),
  byKindPrivateWorkingSetMb: byKind,
  byKindWorkingSetMb: byKindGross,
  processes,
};

console.log(
  `Lumi Memory [${mode}]: PrivateWorkingSet=${report.totalPrivateWorkingSetMb} MB (TaskMgr) | GrossWS=${report.totalWorkingSetMb} MB | PrivateCommit=${report.totalPrivateCommitMb} MB across ${report.processCount} proc(s) (budget <= ${budgetMb} MB)`,
);
for (const [k, v] of Object.entries(byKind)) {
  console.log(`  ${k.padEnd(20)} ${String(v).padStart(7)} MB private  (gross ${String(byKindGross[k]).padStart(6)} MB)`);
}

if (out) {
  writeFileSync(out, JSON.stringify(report, null, 2), "utf8");
  console.log(`Report saved to ${out}`);
}

if (report.totalPrivateWorkingSetMb > budgetMb) {
  console.error(
    `Memory budget exceeded: ${report.totalPrivateWorkingSetMb} MB > ${budgetMb} MB (${mode})`,
  );
  process.exit(1);
}
