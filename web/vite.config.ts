import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

// The web app is built into server/public, which the Express server serves.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: path.resolve(__dirname, "../server/public"),
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1400,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:8080",
      "/pv": "http://localhost:8080",
      "/p": "http://localhost:8080",
      "/s": "http://localhost:8080",
      "/ws": { target: "ws://localhost:8080", ws: true },
    },
  },
});
