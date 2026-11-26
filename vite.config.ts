import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const viteRootDir = decodeURIComponent(new URL('.', import.meta.url).pathname).replace(
  /^\/([A-Za-z]:)/,
  '$1'
);

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(viteRootDir, 'dist');
          const srcAssets = path.resolve(viteRootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      rolldownOptions: {
        output: {
          manualChunks(id: string) {
            const normalized = id.replace(/\\/g, '/');
            if (
              normalized.includes('/node_modules/react/') ||
              normalized.includes('/node_modules/react-dom/') ||
              normalized.includes('/node_modules/scheduler/')
            ) {
              return 'react-vendor';
            }
            if (
              normalized.includes('/node_modules/firebase/') ||
              normalized.includes('/node_modules/@firebase/')
            ) {
              return 'firebase-vendor';
            }
            if (
              normalized.includes('/node_modules/motion/') ||
              normalized.includes('/node_modules/framer-motion/') ||
              normalized.includes('/node_modules/motion-dom/') ||
              normalized.includes('/node_modules/motion-utils/')
            ) {
              return 'motion-vendor';
            }
            if (normalized.includes('/node_modules/lucide-react/')) {
              return 'lucide-vendor';
            }
            if (
              normalized.includes('/manufacturers/') ||
              normalized.includes('/packages/ladder-core/') ||
              normalized.includes('/packages/plc-validation/') ||
              normalized.includes('/packages/plc-simulator/') ||
              normalized.includes('/packages/plc-import-export/') ||
              normalized.includes('/packages/shared-types/')
            ) {
              return 'plc-engines';
            }
            if (normalized.includes('/packages/ladder-renderer/')) {
              return 'ladder-renderer';
            }
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(viteRootDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
