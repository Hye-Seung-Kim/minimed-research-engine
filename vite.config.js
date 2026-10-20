import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react()],
    server: {
      watch: { ignored: ["**/.minimed/**", "**/data/minimed/**"] },
      proxy: {
        "/api/minimed": `http://127.0.0.1:${env.PORT || process.env.PORT || 4100}`,
      },
    },
  };
});
