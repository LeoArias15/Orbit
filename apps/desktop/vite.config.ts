import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  // La política de seguridad de la ventana no admite archivos incrustados.
  build: { target: "safari16", assetsInlineLimit: 0 },
});
