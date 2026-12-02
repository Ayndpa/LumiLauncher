import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  // 让 Rust 的编译报错不被清屏冲掉
  clearScreen: false,
  server: {
    // Tauri 要求固定端口，被占用时直接报错
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    // WebView2 是常青的 Chromium，可以直接用新语法
    target: "es2023",
    // 3D 皮肤预览（skinview3d，约 520 kB）只在打开皮肤页时按需加载，不算首屏；
    // 首屏体积由 scripts/check-bundle.mjs 单独把关
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // 合并首屏微块碎片（原默认拆出 69 文件、47 个 < 1 KiB），按缓存稳定性收敛为核心分组
        codeSplitting: {
          minSize: 12_000,
          groups: [
            {
              name: "vendor-react",
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 40,
            },
            {
              name: "vendor-motion",
              test: /node_modules[\\/](motion|framer-motion)[\\/]/,
              priority: 30,
            },
            {
              name: "vendor-router-i18n",
              test: /node_modules[\\/](react-router|i18next|react-i18next|zustand|sonner)[\\/]/,
              priority: 20,
            },
            {
              name: "vendor-icons",
              test: /node_modules[\\/]lucide-react[\\/]/,
              priority: 15,
            },
            {
              name: "app-core",
              minSize: 0,
              test: (id: string) => {
                const norm = id.replaceAll("\\", "/");
                return (
                  /\/src\/stores\/(app|game|accounts|updates|downloadMetrics|folders)\.ts$/.test(
                    norm,
                  ) ||
                  /\/src\/lib\/(api|bindings|report|i18n|cover|skin2d|jobs|jobLabels|sound|format|layerStack|motion|theme|mediaQuery|windowSingleton|interactions|layout|effects)\.ts$/.test(
                    norm,
                  )
                );
              },
              priority: 10,
            },
            {
              name: "app-ui",
              minSize: 0,
              test: (id: string) => {
                const norm = id.replaceAll("\\", "/");
                return (
                  /\/src\/components\/ui\/(ActionChip|Button|ChoiceCard|CtaButton|HoverCard|IconButton|LightSpinner|Menu|NavItem|ProgressBar|Tag|Tooltip)\.tsx$/.test(
                    norm,
                  ) || /\/src\/components\/(LumiIcon|PlayerHead|LightField)\.tsx$/.test(norm)
                );
              },
              priority: 8,
            },
          ],
        },
      },
    },
  },
});
