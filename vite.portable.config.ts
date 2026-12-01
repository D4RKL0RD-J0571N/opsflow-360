import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Single-file portable build:
 * Produces one completely self-contained HTML file with all JS & CSS inlined.
 * Double-click directly in Chrome/Edge on any PC (zero Node.js, zero install).
 */
export default defineConfig({
  publicDir: false,
  plugins: [
    react(),
    tailwindcss(),
    viteSingleFile(),
    {
      name: 'export-portable-artifacts',
      apply: 'build',
      closeBundle(error?: Error): void {
        if (error) return;
        const builtHtml = path.resolve(__dirname, 'dist-portable/index.html');
        if (!fs.existsSync(builtHtml)) return;

        const portableDir = path.resolve(__dirname, 'portable');
        const publicPortableDir = path.resolve(__dirname, 'public/portable');
        fs.mkdirSync(portableDir, { recursive: true });
        fs.mkdirSync(publicPortableDir, { recursive: true });

        const targetName = 'OpsFlow_360_Portable.html';
        fs.copyFileSync(builtHtml, path.join(portableDir, targetName));
        fs.copyFileSync(builtHtml, path.join(publicPortableDir, targetName));
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  build: {
    outDir: 'dist-portable',
    emptyOutDir: true,
    assetsInlineLimit: 100000000,
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
