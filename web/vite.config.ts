import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: { "/api": { target: "http://127.0.0.1:3001", changeOrigin: false } } },
  preview: { port: 4173, proxy: { "/api": { target: "http://127.0.0.1:3001", changeOrigin: false } } },
  build: {
    target: "es2022",
    sourcemap: false,
    // Extra pages live in app/<page>/ in the source tree; scripts/place-pages.mjs moves each built HTML to dist/<page>/.
    rollupOptions: { input: { main: resolve(__dirname, "index.html"), v3: resolve(__dirname, "app/v3/index.html") } },
  },
});
