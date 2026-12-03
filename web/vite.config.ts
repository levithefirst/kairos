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
    // Entries: the live app (/), the evidence page (/value/), /break-it/ and /v3/ (sources in app/<page>/, moved to dist/<page>/ by scripts/place-pages.mjs). preview.html stays dev-only.
    rollupOptions: { input: { main: resolve(__dirname, "index.html"), value: resolve(__dirname, "value/index.html"), breakIt: resolve(__dirname, "app/break-it/index.html"), v3: resolve(__dirname, "app/v3/index.html"), pilot: resolve(__dirname, "app/pilot/index.html"), mainnet: resolve(__dirname, "app/mainnet/index.html") } },
  },
});
