import { defineConfig } from "vite";

export default defineConfig({
  build: {
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: {
          // Phaser 体积大且稳定，独立分包利于浏览器长期缓存
          phaser: ["phaser"],
        },
      },
    },
  },
});
