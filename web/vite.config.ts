import { resolve } from "node:path";
import { defineConfig } from "vite";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: { "/api": { target: "http://127.0.0.1:3001", changeOrigin: false } } },
  preview: { port: 4173, proxy: { "/api": { target: "http://127.0.0.1:3001", changeOrigin: false } } },
  build: {
    target: "es2022",
    sourcemap: false,
    // Three entries: the live app (/), the evidence page (/value/), and /break-it/ (source in app/break-it/, moved to dist/break-it/ by scripts/place-pages.mjs). preview.html stays dev-only.
    rollupOptions: { input: { main: resolve(__dirname, "index.html"), value: resolve(__dirname, "value/index.html"), breakIt: resolve(__dirname, "app/break-it/index.html") } },
  },
});
