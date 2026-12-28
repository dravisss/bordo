import React from 'react';
import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { buildAtlasGraph, hash01 } from '@bordo/atlas';
import { closePartialMarkdown, renderSafeMarkdown } from '@bordo/agent-ui';
import { SEED_DATASET } from '../src/data/seedDataset';
import { runAgentTurn } from '../src/bridge/client';
import { useBordoStore } from '../src/store/useBordoStore';
import { AppShell } from '../src/app/AppShell';

// jsdom não fornece canvas. O motor usa sua estimativa de largura neste ambiente.
Object.defineProperty(HTMLCanvasElement.prototype,'getContext',{configurable:true,value:()=>null});
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

describe('Bordo · Núcleo, Atlas, Segurança e Fatia Vertical', () => {
  beforeEach(() => {
    useBordoStore.setState({
      dataset: structuredClone(SEED_DATASET),
      view: 'now',
      selectedProjectId: 'cardus',
      projectTab: 'overview',
      assistantOpen: false,
      commandOpen: false,
    });
  });

  it('preserva determinismo FNV-1a, sinais, constelações e fantasmas no Atlas nativo', () => {
    expect(hash01('cardus')).toBe(hash01('cardus'));
    expect(hash01('cardus')).not.toBe(hash01('bordo'));

    const present = buildAtlasGraph({
      projects: SEED_DATASET.projects,
      tasks: SEED_DATASET.tasks,
      sessions: SEED_DATASET.sessions,
      memoryFacts: SEED_DATASET.memoryFacts,
      memoryEdges: SEED_DATASET.memoryEdges,
    });
    expect(present.nodes.some((n) => n.id === 'cardus')).toBe(true);
    expect(present.nodes.some((n) => n.kind === 'decision')).toBe(true);
    expect(present.constellations.length).toBeGreaterThan(0);
    expect(present.edges.some((e) => e.origin === 'declared')).toBe(true);
    expect(present.edges.some((e) => e.origin === 'derived')).toBe(true);

    // Reconstrução histórica antes da criação do projeto PESCA (2026-12-05)
    const past = buildAtlasGraph({
      projects: SEED_DATASET.projects,
      tasks: SEED_DATASET.tasks,
      sessions: SEED_DATASET.sessions,
      memoryFacts: SEED_DATASET.memoryFacts,
      memoryEdges: SEED_DATASET.memoryEdges,
      at: '2026-12-01',
    });
    expect(past.ghosts.some((g) => g.id === 'pesca')).toBe(true);
  });

  it('sanitiza Markdown contra XSS e fecha blocos incompletos durante streaming', () => {
    const partial = closePartialMarkdown('Texto\n```ts\nconst x = 1');
    expect(partial.endsWith('\n```')).toBe(true);
    const safe = renderSafeMarkdown('**ok** <img src=x onerror=alert(1)><script>evil()</script>', true);
    expect(safe).toContain('<strong>ok</strong>');
    expect(safe).not.toContain('<script');
    expect(safe).not.toContain('<img');
  });

  it('envia até consultas simples ao cliente e preserva erros reais',async()=>{
    const old=window.webkit;
    const requests:string[]=[];
    window.webkit={messageHandlers:{bordo:{postMessage:(packet:any)=>{
      requests.push(packet.request.text);
      window.__bordoNativeResolve?.(packet.token,{error:'Cliente desligado'});
    }}}};
    try {
      for(const prompt of ['Quais projetos estão em andamento?', 'Quais portas abertas?']){
        const result=await runAgentTurn({prompt,agent:'Hermes',model:'deepseek-v4.1-flash',effort:'low',dataset:SEED_DATASET,projectIds:[]});
        expect(result.error).toBe('Cliente desligado');
        expect(requests.at(-1)).toBe(prompt);
      }
    }finally{window.webkit=old}
  });

  it('valida o fluxo visual com dados de teste: Cardus → Hermes diagnóstico → GenUI → registrar decisão → ver no Atlas', async () => {
    render(<AppShell />);

    // 1. Abrir Cardus a partir dos fixados
    fireEvent.click(screen.getAllByText('Cardus')[0]!);
    expect(screen.getByRole('heading', { name: 'Cardus' })).toBeTruthy();

    // 2. Acionar "Investigar performance ↗" (abre Chat com Hermes e envia diagnóstico)
    fireEvent.click(screen.getByRole('button', { name: /Investigar performance/i }));

    // 3. Aguardar GenUI de medições e proposta de decisão
    await waitFor(
      () => {
        expect(screen.getByText(/Medições reais · Cardus/i)).toBeTruthy();
        expect(screen.getByRole('button', { name: /Registrar decisão na Memória/i })).toBeTruthy();
      },
      { timeout: 4000 },
    );

    const beforeCount = useBordoStore.getState().dataset.memoryFacts.length;

    // 4. Registrar decisão diretamente pelo componente GenUI
    fireEvent.click(screen.getByRole('button', { name: /Registrar decisão na Memória/i }));
    expect(useBordoStore.getState().dataset.memoryFacts.length).toBe(beforeCount + 1);

    // 5. Navegar para o Atlas original nativo (sem iframe!) a partir do botão do GenUI
    fireEvent.click(screen.getByRole('button', { name: /Ver relação no Atlas/i }));
    expect(screen.getByRole('heading', { name: 'Atlas' })).toBeTruthy();
    expect(document.querySelector('iframe')).toBeNull();
    expect(document.querySelector('.atlas-canvas')).toBeTruthy();
    expect(document.querySelectorAll('.a-node').length).toBeGreaterThan(0);
  });

  it('permite personalizar e persistir a sidebar e não exibe linguagem de simulação em Ambiente', () => {
    render(<AppShell />);
    fireEvent.click(screen.getByRole('button', { name: /Organizar/i }));
    fireEvent.click(screen.getByRole('button', { name: /Mover grupo Trabalho para cima/i }));
    expect(useBordoStore.getState().sidebarConfig.groupOrder[0]).toBe('work');

    fireEvent.click(screen.getByRole('button', { name: /^Ambiente/ }));
    expect(screen.queryByText(/Simular remoção/i)).toBeNull();
    fireEvent.click(screen.getByText('Worktrees'));
    expect(screen.getByText('Worktrees secundárias')).toBeTruthy();
    expect(screen.queryByText('Confirmar remoção desta worktree')).toBeNull();
  });

  it('navega por todas as principais telas sem erro de renderização', () => {
    render(<AppShell />);
    const navLabels = [
      'Painel',
      'Atenção',
      'Notas e Soltas',
      'Projetos',
      'Entregas',
      'Diário',
      'Atlas',
      'Memória',
      'Ambiente',
      'Skills',
      'Preferências',
    ];
    for (const label of navLabels) {
      fireEvent.click(within(screen.getByLabelText('Navegação principal')).getByRole('button', { name: new RegExp(`^${label}`) }));
    }
    expect(screen.getByRole('heading', { name: 'Preferências' })).toBeTruthy();
  });
});
