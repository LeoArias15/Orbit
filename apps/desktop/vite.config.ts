import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const native = fileURLToPath(new URL("src/tv/native.ts", import.meta.url));

export default defineConfig(({ mode }) => {
  const tv = mode === "tv";
  return {
    plugins: [react()],
    clearScreen: false,
    server: { port: 1420, strictPort: true },
    // En la tele no hay Tauri. Ver src/tv/native.ts.
    resolve: { alias: tv ? [{ find: /^@tauri-apps\/.*/, replacement: native }] : [] },
    build: {
      // La política de seguridad de la ventana no admite archivos incrustados.
      assetsInlineLimit: 0,
      // El WebView más viejo que se acepta: MIN_WEBVIEW en apps/tv.
      target: tv ? "chrome105" : "safari16",
      ...(tv && { outDir: "../tv/app/build/web", emptyOutDir: true, rollupOptions: { input: "tv.html" } }),
    },
  };
});
