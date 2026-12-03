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
    // Two entries: the live app (/) and the evidence page (/value/). preview.html stays dev-only.
    rollupOptions: { input: { main: resolve(__dirname, "index.html"), value: resolve(__dirname, "value/index.html") } },
  },
});
