import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { traducoesPorLingua } from "./vite-plugins/traducoesPorLingua";

// https://vitejs.dev/config/
export default defineConfig(() => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    react(),
    // 10/12 (desempenho): só no build, as traduções partidas por língua (cada pessoa descarrega a sua e o inglês)
    traducoesPorLingua(__dirname),
    // Sourcemap upload only runs when SENTRY_AUTH_TOKEN is set (CI/Vercel build),
    // so local builds without the token still work unchanged.
    process.env.SENTRY_AUTH_TOKEN &&
      sentryVitePlugin({
        org: process.env.SENTRY_ORG,
        project: process.env.SENTRY_PROJECT,
        authToken: process.env.SENTRY_AUTH_TOKEN,
      }),
  ],
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      // 4/11: o VAD da chamada em direto (vad-web) usa o onnxruntime só em WebAssembly, sem WebGPU/JSEP:
      // ficheiros do runtime em public/chamadas/vad (15 MB em vez de 44 MB) e sem workers, por causa da CSP.
      { find: /^onnxruntime-web(\/wasm)?$/, replacement: path.resolve(__dirname, "node_modules/onnxruntime-web/dist/ort.wasm.min.mjs") },
    ],
  },
  define: {
    global: "globalThis",
  },
  build: {
    // Required for Sentry to symbolicate minified stack traces.
    sourcemap: true,
    rollupOptions: {
      output: {
        // 10/12 (desempenho): as bibliotecas do arranque em ficheiros próprios. Mudam raramente, por isso ficam na cache do browser
        // entre deploys (antes iam dentro do chunk da app, que muda em cada deploy: ~1,7 MB descarregados de novo a cada publicação).
        manualChunks(id) {
          const i = id.lastIndexOf("node_modules/");
          if (i < 0) return undefined;
          const p = id.slice(i + 13);
          if (/^(react|react-dom|scheduler|react-router|react-router-dom|@remix-run\/router)\//.test(p)) return "vendor-react";
          if (p.startsWith("@supabase/")) return "vendor-supabase";
          if (p.startsWith("@sentry/") || p.startsWith("@sentry-internal/")) return "vendor-sentry";
          if (p.startsWith("@tanstack/")) return "vendor-query";
          return undefined;
        },
      },
    },
  },
}));
