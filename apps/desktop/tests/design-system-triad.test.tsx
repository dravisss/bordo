import React from 'react';
import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ToolCallCard } from '@/components/agent/tool-call-card';
import { HumanApprovalCard } from '@/components/agent/human-approval-card';
import { CodeBlock } from '@/components/agent/code-block';
import { BrailleLoader } from '@/components/loaders/braille-loader';
import { ScopeChip } from '@/components/ui/scope-chip';
import { MemoryFactCard } from '@/components/memory/memory-fact-card';
import { TokenBudgetMeter } from '@/components/control-plane/token-budget-meter';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SEED_DATASET } from '../src/data/seedDataset';
import { useBordoStore } from '../src/store/useBordoStore';
import { AppShell } from '../src/app/AppShell';

describe('Tríade Design System Oficial (shadcn/ui + assistant-ui + Kanshō)', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    useBordoStore.setState({
      dataset: structuredClone(SEED_DATASET),
      view: 'now',
      selectedProjectId: 'cardus',
      commandOpen: false,
      assistantOpen: false,
    });
  });

  it('alterna tema claro/escuro e abre paleta de comandos oficial shadcn/cmdk com ⌘K', () => {
    render(
      <TooltipProvider>
        <AppShell />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Usar tema escuro/i }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('renderiza e opera os componentes oficiais do registry Kanshō', () => {
    let approved = false;
    render(
      <TooltipProvider>
        <div>
          <BrailleLoader />
          <ToolCallCard toolName="bordo_diagnostico" status="success" summary="184 MiB" />
          <HumanApprovalCard
            agent={{ name: 'Hermes', initials: 'HE' }}
            action="Remover worktree"
            summary="Worktree limpa"
            urgency="medium"
            onApprove={() => {
              approved = true;
            }}
          />
          <ScopeChip scope="projeto: Cardus" tone="allowed" />
          <MemoryFactCard
            fact={{
              id: 'dec-1',
              fact: 'SQLite WAL local',
              scope: 'user-scoped',
              state: 'active',
              owner: 'Cardus',
              confidence: 1,
              source: 'Hermes',
              createdAt: '2026-12-20T15:00:00Z',
            }}
          />
          <TokenBudgetMeter used={2} max={6} scope="24h" />
          <CodeBlock code="# ok" language="md" filename="bench.md" />
        </div>
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Approve/i }));
    expect(approved).toBe(true);
    expect(screen.getByText('bordo_diagnostico')).toBeTruthy();
    expect(screen.getByText('projeto: Cardus')).toBeTruthy();
    expect(screen.getByText('bench.md')).toBeTruthy();
  });
});
