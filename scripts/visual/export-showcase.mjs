#!/usr/bin/env node
/**
 * 一键自动导出 Lumi Launcher 展示截图（公开仓 docs/screenshots/ + 可选同步到官网截图目录）。
 *
 * 用法：
 *   node scripts/visual/export-showcase.mjs [--website-dir <官网仓库根目录>]
 *
 * 特点：
 * - 零新增依赖：复用系统 Edge 无头模式 + Chrome DevTools Protocol (CDP)
 * - 自动启动临时 Vite 预览服务，依次切换 zh-CN / en × light / dark 并等待动效收敛后出图
 * - 结束后自动清理临时 Edge 与 Vite 进程
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../..");
const DOCS_SHOTS = path.join(REPO_ROOT, "docs", "screenshots");
const VITE_PORT = 1420;
const VITE_ORIGIN = `http://localhost:${VITE_PORT}`;
const CDP_PORT = 9345;
const WIDTH = 1200;
const HEIGHT = 800;

function parseArgs(argv) {
  let websiteDir = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--website-dir") websiteDir = argv[++i] ?? null;
  }
  return { websiteDir };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

async function waitFor(label, fn, timeoutMs = 45_000, stepMs = 300) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {
      // 等待启动
    }
    await sleep(stepMs);
  }
  throw new Error(`等待超时：${label}`);
}

function findEdge() {
  const candidates = [
    process.env.LUMI_VISUAL_EDGE,
    process.env["ProgramFiles(x86)"] &&
      path.join(process.env["ProgramFiles(x86)"], "Microsoft", "Edge", "Application", "msedge.exe"),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      // 忽略已退出
    }
  } else {
    try {
      child.kill("SIGTERM");
    } catch {
      // 忽略
    }
  }
}

class Cdp {
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", () => reject(new Error(`连接失败: ${url}`)), { once: true });
    });
    return new Cdp(ws);
  }

  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(typeof event.data === "string" ? event.data : Buffer.from(event.data).toString());
      if (msg.id === undefined) return;
      const waiter = this.pending.get(msg.id);
      if (!waiter) return;
      this.pending.delete(msg.id);
      clearTimeout(waiter.timer);
      if (msg.error) waiter.reject(new Error(`${waiter.method}: ${msg.error.message}`));
      else waiter.resolve(msg.result);
    });
  }

  send(method, params = {}, timeoutMs = 30_000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP 超时: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function settle(cdp, extraMs = 700) {
  await cdp.evaluate(`(async () => {
    await document.fonts.ready;
    await new Promise(r => setTimeout(r, ${extraMs}));
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`);
}

async function captureTo(cdp, filePath) {
  await cdp.send("Page.bringToFront").catch(() => undefined);
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" }, 45_000);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(data, "base64"));
  console.log(`  [OK] ${path.relative(REPO_ROOT, filePath)}`);
}

async function captureLocale(cdp, lang, outDir) {
  const url = `${VITE_ORIGIN}/preview.html?lang=${lang}#/`;
  await cdp.send("Page.navigate", { url });
  await waitFor(`预览页就绪 (${lang})`, async () => {
    return await cdp.evaluate("Boolean(window.__lumiVisual && window.__lumiVisual.ready())");
  });
  await cdp.evaluate("window.__lumiVisual.prepare()");
  await cdp.evaluate('window.__lumiVisual.setTier("high")');

  const shots = [
    {
      name: "01-home-dark.png",
      run: async () => {
        await cdp.evaluate('window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("dark"); location.hash = "#/";');
        await settle(cdp, 900);
      },
    },
    {
      name: "01-home-dark-blue.png",
      run: async () => {
        await cdp.evaluate(
          'window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("dark"); window.__lumiVisual.setAccent(230, 0.16); location.hash = "#/";',
        );
        await settle(cdp, 700);
      },
    },
    {
      name: "01-home-light.png",
      run: async () => {
        await cdp.evaluate('window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("light"); location.hash = "#/";');
        await settle(cdp, 800);
      },
    },
    {
      name: "01-spotlight-dark.png",
      run: async () => {
        await cdp.evaluate('window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("dark"); location.hash = "#/";');
        await settle(cdp, 500);
        await cdp.evaluate("window.__lumiVisual.openPalette()");
        await settle(cdp, 500);
      },
    },
    {
      name: "01-spotlight-light.png",
      run: async () => {
        await cdp.evaluate('window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("light"); location.hash = "#/";');
        await settle(cdp, 500);
        await cdp.evaluate("window.__lumiVisual.openPalette()");
        await settle(cdp, 500);
      },
    },
    {
      name: "02-instances-dark.png",
      run: async () => {
        await cdp.evaluate('window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("dark"); location.hash = "#/instances";');
        await settle(cdp, 750);
      },
    },
    {
      name: "02-instances-light.png",
      run: async () => {
        await cdp.evaluate('window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("light"); location.hash = "#/instances";');
        await settle(cdp, 750);
      },
    },
    {
      name: "03-detail-dark.png",
      run: async () => {
        await cdp.evaluate(
          'window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("dark"); location.hash = "#/instances/Lumi%20Survival?tab=content";',
        );
        await settle(cdp, 750);
      },
    },
    {
      name: "03-detail-light.png",
      run: async () => {
        await cdp.evaluate(
          'window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("light"); location.hash = "#/instances/Lumi%20Survival?tab=content";',
        );
        await settle(cdp, 750);
      },
    },
    {
      name: "04-discover-dark.png",
      run: async () => {
        await cdp.evaluate('window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("dark"); location.hash = "#/discover";');
        await settle(cdp, 800);
      },
    },
    {
      name: "04-discover-light.png",
      run: async () => {
        await cdp.evaluate('window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("light"); location.hash = "#/discover";');
        await settle(cdp, 800);
      },
    },
    {
      name: "05-sync-dark.png",
      run: async () => {
        await cdp.evaluate('window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("dark"); location.hash = "#/instances";');
        await settle(cdp, 400);
        await cdp.evaluate('window.__lumiVisual.openSettings("sync")');
        await settle(cdp, 600);
      },
    },
    {
      name: "05-sync-light.png",
      run: async () => {
        await cdp.evaluate('window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("light"); location.hash = "#/instances";');
        await settle(cdp, 400);
        await cdp.evaluate('window.__lumiVisual.openSettings("sync")');
        await settle(cdp, 600);
      },
    },
    {
      name: "06-lab-dark.png",
      run: async () => {
        await cdp.evaluate('window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("dark"); location.hash = "#/lab";');
        await settle(cdp, 750);
      },
    },
    {
      name: "06-lab-light.png",
      run: async () => {
        await cdp.evaluate('window.__lumiVisual.closeAll(); window.__lumiVisual.setTheme("light"); location.hash = "#/lab";');
        await settle(cdp, 750);
      },
    },
  ];

  for (const shot of shots) {
    await shot.run();
    await captureTo(cdp, path.join(outDir, shot.name));
  }
}

async function main() {
  const { websiteDir } = parseArgs(process.argv.slice(2));
  const edge = findEdge();
  if (!edge) throw new Error("未找到 Microsoft Edge，可设置 LUMI_VISUAL_EDGE 指向 msedge.exe");

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "lumi-showcase-"));
  const profileDir = path.join(tmpRoot, "edge-profile");
  const zhOut = path.join(tmpRoot, "zh");
  const enOut = path.join(tmpRoot, "en");
  let viteProc = null;
  let edgeProc = null;
  let cdp = null;

  try {
    if (!(await portOpen(VITE_PORT))) {
      console.log("启动临时 Vite 预览服务…");
      viteProc = spawn(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["--dir", "app", "dev"], {
        cwd: REPO_ROOT,
        stdio: "ignore",
        windowsHide: true,
        shell: process.platform === "win32",
      });
      await waitFor("Vite 1420 就绪", () => portOpen(VITE_PORT), 45_000, 400);
    }

    console.log("启动无头 Edge 截屏…");
    edgeProc = spawn(
      edge,
      [
        "--headless=new",
        `--remote-debugging-port=${CDP_PORT}`,
        `--remote-allow-origins=http://127.0.0.1:${CDP_PORT}`,
        `--user-data-dir=${profileDir}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-sync",
        "--disable-extensions",
        "--disable-component-extensions-with-background-pages",
        "--hide-scrollbars",
        `--window-size=${WIDTH},${HEIGHT}`,
        "about:blank",
      ],
      { stdio: "ignore", windowsHide: true },
    );

    const target = await waitFor("Edge CDP 端口", async () => {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      return list.find((item) => item.type === "page");
    });

    cdp = await Cdp.connect(target.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });

    console.log("正在截取简体中文版界面（15 张）…");
    await captureLocale(cdp, "zh-CN", zhOut);

    if (websiteDir) {
      console.log("正在截取英文版界面（15 张）…");
      await captureLocale(cdp, "en", enOut);
    }

    // 复制公开仓 README 展示截图
    const publicMap = [
      ["01-home-dark.png", "01-home-dark.png"],
      ["02-instances-light.png", "02-instances-light.png"],
      ["03-detail-light.png", "03-instance-detail.png"],
      ["04-discover-light.png", "04-discover.png"],
      ["05-sync-light.png", "05-instance-sync.png"],
      ["06-lab-dark.png", "06-lab-dark.png"],
    ];
    for (const [srcName, destName] of publicMap) {
      fs.copyFileSync(path.join(zhOut, srcName), path.join(DOCS_SHOTS, destName));
    }
    console.log(`已更新公开仓 ${publicMap.length} 张展示图 -> docs/screenshots/`);

    // 同步私有官网双语深浅全套截图
    if (websiteDir) {
      const webZh = path.join(websiteDir, "src", "assets", "screenshots", "zh");
      const webEn = path.join(websiteDir, "src", "assets", "screenshots", "en");
      fs.mkdirSync(webZh, { recursive: true });
      fs.mkdirSync(webEn, { recursive: true });
      for (const file of fs.readdirSync(zhOut)) {
        fs.copyFileSync(path.join(zhOut, file), path.join(webZh, file));
      }
      for (const file of fs.readdirSync(enOut)) {
        fs.copyFileSync(path.join(enOut, file), path.join(webEn, file));
      }
      console.log(`已同步 30 张双语深浅截图 -> ${websiteDir}`);
    }
  } finally {
    cdp?.close();
    killTree(edgeProc);
    killTree(viteProc);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
