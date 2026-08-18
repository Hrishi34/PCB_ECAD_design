import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron'
import fs from 'node:fs'
import path from 'node:path'

// Plugin: copy the preload script into dist-electron/ at build time only
// (not at config-load time, which would run on every vite invocation).
function copyPreload() {
  return {
    name: 'copy-preload',
    buildStart() {
      const src  = path.resolve('electron/preload-custom.cjs');
      const dest = path.resolve('dist-electron/preload-custom.cjs');
      fs.mkdirSync('dist-electron', { recursive: true });
      fs.copyFileSync(src, dest);
    },
  };
}

export default defineConfig({
  resolve: {
    // Keep workspace symlinks unresolved so Rollup/esbuild see the
    // node_modules path and apply CJS→ESM transforms to ds-comms.
    preserveSymlinks: true,
  },
  optimizeDeps: {
    // Pre-bundle Pixi + ds-comms (workspace CJS) so esbuild converts them to ESM.
    include: ['ds-comms', 'pixi.js', '@pixi/react'],
  },
  plugins: [
    react(),
    electron([
      {
        entry: 'electron/main.ts',
      },
    ]),
    copyPreload(),
  ],

  build: {
    // Target Electron's Chromium version — no legacy polyfills needed.
    target: 'esnext',
    // pixi-vendor is intentionally ~550 KB; suppress the noise.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Split large vendor libraries into separately cacheable chunks.
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'pixi-vendor': ['pixi.js', '@pixi/react'],
        },
      },
    },
  },
})
