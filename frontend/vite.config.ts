import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  build: {
    // Some Android devices ship a WebView older than Vite's default target.
    target: ["chrome74", "safari14"],
    emptyOutDir: true,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 550,
  },
});
