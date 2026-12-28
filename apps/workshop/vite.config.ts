import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const desktopNM = path.resolve(__dirname, '../desktop/node_modules');

export default defineConfig({
  plugins: [tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '../desktop/src'),
      '@bordo/domain': path.resolve(__dirname, '../../packages/domain/src/index.ts'),
      '@bordo/design-tokens/tokens.css': path.resolve(
        __dirname,
        '../../packages/design-tokens/src/tokens.css',
      ),
      '@bordo/ui/tokens.css': path.resolve(__dirname, '../../packages/ui/src/tokens.css'),
      '@bordo/ui': path.resolve(__dirname, '../../packages/ui/src/index.ts'),
      '@bordo/atlas': path.resolve(__dirname, '../../packages/atlas/src/index.ts'),
      '@bordo/agent-ui': path.resolve(__dirname, '../../packages/agent-ui/src/index.ts'),
      '@assistant-ui/react': path.join(desktopNM, '@assistant-ui/react'),
      'lucide-react': path.join(desktopNM, 'lucide-react'),
      '@json-render/react': path.join(desktopNM, '@json-render/react'),
      '@radix-ui/react-alert-dialog': path.join(desktopNM, '@radix-ui/react-alert-dialog'),
      '@radix-ui/react-collapsible': path.join(desktopNM, '@radix-ui/react-collapsible'),
      '@radix-ui/react-dialog': path.join(desktopNM, '@radix-ui/react-dialog'),
      '@radix-ui/react-popover': path.join(desktopNM, '@radix-ui/react-popover'),
      '@radix-ui/react-scroll-area': path.join(desktopNM, '@radix-ui/react-scroll-area'),
      '@radix-ui/react-separator': path.join(desktopNM, '@radix-ui/react-separator'),
      '@radix-ui/react-slot': path.join(desktopNM, '@radix-ui/react-slot'),
      '@radix-ui/react-switch': path.join(desktopNM, '@radix-ui/react-switch'),
      '@radix-ui/react-tabs': path.join(desktopNM, '@radix-ui/react-tabs'),
      '@radix-ui/react-tooltip': path.join(desktopNM, '@radix-ui/react-tooltip'),
      'react-resizable-panels': path.join(desktopNM, 'react-resizable-panels'),
      cmdk: path.join(desktopNM, 'cmdk'),
      sonner: path.join(desktopNM, 'sonner'),
      clsx: path.join(desktopNM, 'clsx'),
      'tailwind-merge': path.join(desktopNM, 'tailwind-merge'),
      marked: path.join(desktopNM, 'marked'),
      dompurify: path.join(desktopNM, 'dompurify'),
      react: path.join(desktopNM, 'react'),
      'react-dom': path.join(desktopNM, 'react-dom'),
    },
  },
});
