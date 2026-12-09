import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The browser only talks to this dev server; it forwards /api and /health
// to the FastAPI backend, so no CORS setup is needed.
const API = process.env.API_TARGET || "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: API, changeOrigin: true },
      "/health": { target: API, changeOrigin: true },
    },
  },
});
