import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@bordo/ui/tokens.css';
import { AppShell } from './app/AppShell';
import { MenuBarPopover } from './features/popover/MenuBarPopover';
import { TooltipProvider } from '@/components/ui/tooltip';

try {
  const isDark = localStorage.getItem('bordo:theme') === 'dark';
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  document.documentElement.classList.toggle('dark', isDark);
} catch {
  // ignore storage errors
}

const queryClient = new QueryClient();
const isPopover =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('mode') === 'popover';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          {isPopover ? <MenuBarPopover /> : <AppShell />}
        </TooltipProvider>
      </QueryClientProvider>
    </React.StrictMode>,
  );
}
