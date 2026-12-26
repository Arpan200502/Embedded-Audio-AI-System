import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const backend = process.env.VOX_PROXY_HOST || "127.0.0.1";

export default defineConfig({
  plugins: [react(), tailwindcss()],

  server: {
    proxy: {
      "/api": {
        target: `http://${backend}:8000`,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },

      // Forward live recording connections to FastAPI.
      "/ws": {
        target: `ws://${backend}:8000`,
        ws: true,
      },
    },
  },
});