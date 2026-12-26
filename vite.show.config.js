import { defineConfig } from 'vite';

export default defineConfig({
  build: { target: 'es2022', outDir: 'build-show', chunkSizeWarningLimit: 4000,
    rollupOptions: { input: ['scene.html', 'pult.html'] } },
});
