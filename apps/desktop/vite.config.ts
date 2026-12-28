import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@bordo/domain': path.resolve(__dirname, '../../packages/domain/src/index.ts'),
      '@bordo/design-tokens/tokens.css': path.resolve(
        __dirname,
        '../../packages/design-tokens/src/tokens.css',
      ),
      '@bordo/ui/tokens.css': path.resolve(__dirname, '../../packages/ui/src/tokens.css'),
      '@bordo/ui': path.resolve(__dirname, '../../packages/ui/src/index.ts'),
      '@bordo/atlas': path.resolve(__dirname, '../../packages/atlas/src/index.ts'),
      '@bordo/agent-ui': path.resolve(__dirname, '../../packages/agent-ui/src/index.ts'),
      '@assistant-ui/react': path.resolve(__dirname, 'node_modules/@assistant-ui/react'),
      'lucide-react': path.resolve(__dirname, 'node_modules/lucide-react'),
      '@json-render/react': path.resolve(__dirname, 'node_modules/@json-render/react'),
      '@radix-ui/react-alert-dialog': path.resolve(__dirname, 'node_modules/@radix-ui/react-alert-dialog'),
      '@radix-ui/react-collapsible': path.resolve(__dirname, 'node_modules/@radix-ui/react-collapsible'),
      '@radix-ui/react-dialog': path.resolve(__dirname, 'node_modules/@radix-ui/react-dialog'),
      '@radix-ui/react-popover': path.resolve(__dirname, 'node_modules/@radix-ui/react-popover'),
      '@radix-ui/react-scroll-area': path.resolve(__dirname, 'node_modules/@radix-ui/react-scroll-area'),
      '@radix-ui/react-separator': path.resolve(__dirname, 'node_modules/@radix-ui/react-separator'),
      '@radix-ui/react-slot': path.resolve(__dirname, 'node_modules/@radix-ui/react-slot'),
      '@radix-ui/react-switch': path.resolve(__dirname, 'node_modules/@radix-ui/react-switch'),
      '@radix-ui/react-tabs': path.resolve(__dirname, 'node_modules/@radix-ui/react-tabs'),
      '@radix-ui/react-tooltip': path.resolve(__dirname, 'node_modules/@radix-ui/react-tooltip'),
      'react-resizable-panels': path.resolve(__dirname, 'node_modules/react-resizable-panels'),
      cmdk: path.resolve(__dirname, 'node_modules/cmdk'),
      sonner: path.resolve(__dirname, 'node_modules/sonner'),
      clsx: path.resolve(__dirname, 'node_modules/clsx'),
      'tailwind-merge': path.resolve(__dirname, 'node_modules/tailwind-merge'),
      marked: path.resolve(__dirname, 'node_modules/marked'),
      dompurify: path.resolve(__dirname, 'node_modules/dompurify'),
      react: path.resolve(__dirname, 'node_modules/react'),
      'react-dom': path.resolve(__dirname, 'node_modules/react-dom'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/packages/atlas/')) return 'bordo-atlas';
          if (id.includes('@assistant-ui/') || id.includes('assistant-stream')) return 'vendor-assistant';
          if (id.includes('@radix-ui/') || id.includes('radix-ui') || id.includes('cmdk')) return 'vendor-radix';
          if (id.includes('@dnd-kit/')) return 'vendor-dnd';
          if (id.includes('marked') || id.includes('dompurify') || id.includes('@json-render/')) return 'vendor-content';
          if (id.includes('lucide-react')) return 'vendor-icons';
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
  },
});
