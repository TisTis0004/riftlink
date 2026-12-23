import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "./",
  define: {
    global: "globalThis",
  },
  plugins: [react()],
  resolve: {
    alias: {
      "react-native": "react-native-web",
      "@riftlink/shared": path.resolve(__dirname, "../../packages/shared/src/index.ts")
    },
    extensions: [".web.tsx", ".web.ts", ".tsx", ".ts", ".web.js", ".js", ".json"]
  },
  build: {
    outDir: "dist-web",
    emptyOutDir: true,
    sourcemap: false
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: []
  }
});
