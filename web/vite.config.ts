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
    // Two pages: the site, and /break-it/ (source in app/break-it/, moved to dist/break-it/ by scripts/place-pages.mjs).
    rollupOptions: { input: { main: resolve(__dirname, "index.html"), breakIt: resolve(__dirname, "app/break-it/index.html") } },
  },
});
