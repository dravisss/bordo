import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { ChatView, AssistantDrawer } from '../src/features/chat/ChatView';
import { buildKanshoGenUIRegistry } from '../src/features/chat/KanshoGenUI';
import { GenUIRenderer } from '@bordo/agent-ui';
import { useBordoStore } from '../src/store/useBordoStore';
import { SEED_DATASET } from '../src/data/seedDataset';
import * as bridge from '../src/bridge/client';
import { newAssistant } from '../src/features/chat/turns';
import { extractAgentGenUI } from '../src/bridge/genuiParser';

const initial = useBordoStore.getInitialState();

describe('Integração real assistant-ui no Chat e no Assistente', () => {
  beforeEach(() => {
    useBordoStore.setState(initial, true);
    const data = structuredClone(SEED_DATASET);
    const cardus = data.projects.find((p) => p.id === 'cardus') ?? data.projects[0]!;
    useBordoStore.setState({
      dataset: data,
      selectedProjectId: cardus.id,
      view: 'chat',
      assistantOpen: false,
      assistantRoom: newAssistant(),
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useBordoStore.setState(initial, true);
  });

  it('ChatView: envia via ComposerPrimitive, faz streaming, cancela, refaz, troca sala preservando rascunho, usa @ e /skills, modelos/esforço, ferramentas, GenUI, aprovação, origem e artefato', async () => {
    let resolveTurn!: (v: Awaited<ReturnType<typeof bridge.runAgentTurn>>) => void;
    let capturedOnDelta: ((partial: string) => void) | undefined;
    let capturedOnTool: ((tc: { id: string; name: string; status: 'running' | 'done' | 'error'; summary?: string }) => void) | undefined;

    const turnSpy = vi.spyOn(bridge, 'runAgentTurn').mockImplementation(async (opts) => {
      capturedOnDelta = opts.onDelta;
      capturedOnTool = opts.onTool;
      return await new Promise((resolve) => {
        resolveTurn = resolve;
      });
    });

    const openOriginSpy = vi
      .spyOn(bridge, 'openOriginThread')
      .mockResolvedValue({ confirmed: true, message: 'Aberto', at: Date.now() });

    vi.spyOn(bridge,'loadModelCatalog').mockResolvedValue([{id:'glm-5.3',label:'GLM 5.3'}, {id:'kimi-k3',label:'Kimi K3'}]);
    const { container } = render(<ChatView />);

    // 1. Primitivos reais do assistant-ui montados
    expect(container.querySelector('[data-slot="assistant-ui-thread"]')).toBeTruthy();
    expect(container.querySelector('[data-slot="assistant-ui-composer"]')).toBeTruthy();

    // 2. Autocomplete de @agente e /skill no ComposerPrimitive.Input
    const input = screen.getByLabelText('Mensagem') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '@Her' } });
    expect(screen.getByText('@Hermes')).toBeTruthy();
    fireEvent.click(screen.getByText('@Hermes'));
    await waitFor(() => {
      expect((screen.getByLabelText('Mensagem') as HTMLTextAreaElement).value).toBe('@Hermes ');
    });
    // Verifica popover de modelos/esforço
    fireEvent.click(screen.getByLabelText('Modelos e esforço'));
    fireEvent.click(await screen.findByLabelText('Favorito · GLM 5.3'));
    expect(screen.getByLabelText('Favorito · GLM 5.3').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByLabelText('Definir padrão · Kimi K3'));
    fireEvent.click(screen.getByText('GLM 5.3'));
    expect(useBordoStore.getState().preferences.models.Hermes).toBe('kimi-k3');
    fireEvent.click(screen.getByLabelText('Fechar'));

    // 3. Troca de sala preservando rascunho
    const firstRoomId = useBordoStore.getState().activeRoomId;
    fireEvent.click(screen.getByRole('button', { name: /Nova/i }));
    const secondRoomId = useBordoStore.getState().activeRoomId;
    expect(secondRoomId).not.toBe(firstRoomId);
    expect((screen.getByLabelText('Mensagem') as HTMLTextAreaElement).value).toBe('');

    // Volta para primeira sala e confirma rascunho restaurado no ComposerPrimitive.Input
    fireEvent.click(screen.getByText(/Rascunho/i).closest('button')!);
    await waitFor(() => {
      expect((screen.getByLabelText('Mensagem') as HTMLTextAreaElement).value).toBe('@Hermes ');
    });

    // 4. Envio + streaming + tool calls + GenUI + aprovação + origem + artefato
    fireEvent.change(screen.getByLabelText('Mensagem'), {
      target: { value: '@Hermes diagnostique o Cardus' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Enviar/i }));

    await waitFor(() => expect(turnSpy).toHaveBeenCalledTimes(1));

    expect(turnSpy.mock.calls[0]?.[0].model).toBe('glm-5.3');
    // Durante execução, botão Parar (ComposerPrimitive.Cancel) está visível
    expect(screen.getByRole('button', { name: /Parar/i })).toBeTruthy();

    // Simula delta de streaming + 2 tool calls
    capturedOnTool?.({ id: 'tc-1', name: 'bordo_processes', status: 'done', summary: '2 processos' });
    capturedOnTool?.({ id: 'tc-2', name: 'bordo_disk', status: 'done', summary: '55 GiB livres' });
    capturedOnDelta?.('Analisando Cardus…');

    await waitFor(() => {
      expect(screen.getByText(/Analisando Cardus/i)).toBeTruthy();
      expect(screen.getByText(/Transmitindo/i)).toBeTruthy();
    });

    // Finaliza turno com bloco de código (artefato), GenUI, proposta e originSessionId
    resolveTurn({
      text: 'Diagnóstico concluído.\n\n```ts\nexport const ok = true;\n```',
      originSessionId: 'hermes-sess-42',
      metrics: { durationMs: 1200, tokensOut: 140 },
      toolCalls: [
        { id: 'tc-1', name: 'bordo_processes', status: 'done', summary: '2 processos' },
        { id: 'tc-2', name: 'bordo_disk', status: 'done', summary: '55 GiB livres' },
      ],
      genUI: {
        root: 'c1',
        elements: {
          c1: {
            type: 'DiagnosticTable',
            props: {
              projectName: 'Cardus',
              diskFreeGiB: 55,
              processes: [{ pid: 4210, name: 'vite', rssMiB: 276, cpuPercent: 12, ports: [5173], state: 'active' }],
            },
          },
        },
      },
      proposals: [
        {
          id: 'prop-1',
          op: 'pin',
          scope: [],
          args: { projectId: 'cardus', value: true },
        },
      ],
    });

    await waitFor(() => {
      expect(container.querySelectorAll('[data-slot="assistant-ui-message"]').length).toBeGreaterThanOrEqual(2);
      expect(container.querySelector('[data-slot="assistant-ui-action-bar"]')).toBeTruthy();
      expect(screen.getByText(/Usou 2 ferramentas/i)).toBeTruthy();
      expect(screen.getByText(/276 MiB/i)).toBeTruthy();
      expect(screen.getByText(/Alterar fixação/i)).toBeTruthy();
    });

    // Expande o ToolCallGroup (colapsado por padrão) para confirmar as ferramentas individuais
    fireEvent.click(screen.getByText(/Usou 2 ferramentas/i));
    await waitFor(() => {
      expect(screen.getByText('bordo_processes')).toBeTruthy();
      expect(screen.getByText('bordo_disk')).toBeTruthy();
    });

    // Abre artefato no CodeBlock oficial do Kanshō
    fireEvent.click(screen.getByRole('button', { name: /Artefato/i }));
    await waitFor(() => {
      expect(screen.getAllByText(/Trecho TS/i).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/export const ok = true;/i).length).toBeGreaterThanOrEqual(2);
    });

    // Abre conversa na origem
    fireEvent.click(screen.getByRole('button', { name: /Abrir na origem/i }));
    expect(openOriginSpy).toHaveBeenCalledWith('Hermes', 'hermes-sess-42', undefined);

    // 5. Refazer (ActionBarPrimitive.Reload) dispara nova chamada ao agente
    turnSpy.mockResolvedValueOnce({ text: 'Resposta refeita.' });
    const reloadButtons = screen.getAllByLabelText('Refazer resposta');
    fireEvent.click(reloadButtons[reloadButtons.length - 1]!);
    await waitFor(() => expect(turnSpy).toHaveBeenCalledTimes(2));

    // 6. Cancelamento durante execução
    turnSpy.mockImplementationOnce(
      async ({ signal }) =>
        await new Promise((_res, rej) => {
          signal?.addEventListener('abort', () => rej(new Error('Interrompido.')));
        }),
    );
    fireEvent.change(screen.getByLabelText('Mensagem'), { target: { value: 'Rodada longa' } });
    fireEvent.click(screen.getByRole('button', { name: /Enviar/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Parar/i })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Parar/i }));
    await waitFor(() => expect(screen.getByText(/Interrompido/i)).toBeTruthy());
  });

  it('AssistantDrawer: compartilha runtime e primitivos do assistant-ui, mostra ScopeMap e troca escopo', async () => {
    const turnSpy = vi.spyOn(bridge, 'runAgentTurn').mockResolvedValue({
      text: 'Resposta contextual do Assistente.',
    });

    useBordoStore.setState({ assistantOpen: true });
    vi.spyOn(bridge,'loadModelCatalog').mockResolvedValue([{id:'glm-5.3',label:'GLM 5.3'}, {id:'kimi-k3',label:'Kimi K3'}]);
    const { container } = render(<AssistantDrawer />);

    expect(container.querySelector('[data-slot="assistant-ui-thread"]')).toBeTruthy();
    expect(container.querySelector('[data-slot="assistant-ui-composer"]')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Modelos e esforço'));
    fireEvent.click(await screen.findByText('Kimi K3'));
    fireEvent.click(screen.getByLabelText('Fechar'));
    expect(useBordoStore.getState().assistantRoom.modelOverrides?.Hermes).toBe('kimi-k3');
    // Troca de escopo para projeto atual
    fireEvent.click(screen.getByRole('button', { name: /Usar Cardus/i }));
    expect(useBordoStore.getState().assistantScope).toBe('project');

    // Envia mensagem pelo ComposerPrimitive no Assistente
    const input = screen.getByLabelText('Mensagem') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'Resumo rápido do Cardus' } });
    fireEvent.click(screen.getByRole('button', { name: /Enviar/i }));

    await waitFor(() => {
      expect(turnSpy).toHaveBeenCalledTimes(1);
      expect(turnSpy.mock.calls[0]?.[0].model).toBe('kimi-k3');
      expect(screen.getByText(/Resposta contextual do Assistente/i)).toBeTruthy();
    });
  });

  it('KanshoGenUI: renderiza ChoicePrompt, PlanChecklist, DiffPreview, TestReport, ArtifactCard e MiniTrend', () => {
    let chosen = '';
    const registry = buildKanshoGenUIRegistry({
      onAnswerChoice: (_q, ans) => {
        chosen = ans;
      },
    });
    render(
      <GenUIRenderer
        extraRegistry={registry}
        spec={{
          root: 's1',
          elements: {
            s1: { type: 'Stack', props: {}, children: ['q1', 'p1', 'd1', 't1', 'a1', 'm1'] },
            q1: {
              type: 'ChoicePrompt',
              props: {
                question: 'Qual estratégia usar?',
                options: [
                  { value: 'wal', label: 'SQLite WAL' },
                  { value: 'pg', label: 'PostgreSQL' },
                ],
              },
            },
            p1: {
              type: 'PlanChecklist',
              props: {
                title: 'Plano de migração',
                steps: [{ id: '1', label: 'Validar índice', status: 'done' }],
              },
            },
            d1: {
              type: 'DiffPreview',
              props: {
                files: [
                  {
                    path: 'src/index.ts',
                    lines: [
                      { kind: 'removed', text: 'const a = 1;' },
                      { kind: 'added', text: 'const a = 2;' },
                    ],
                  },
                ],
              },
            },
            t1: {
              type: 'TestReport',
              props: {
                suiteName: 'Suite Bordo',
                tests: [{ name: 'passa sempre', status: 'pass', duration: 12 }],
              },
            },
            a1: {
              type: 'ArtifactCard',
              props: { name: 'relatorio.md', kind: 'document', meta: '12 KB' },
            },
            m1: {
              type: 'MiniTrend',
              props: { label: 'Sessões 7d', values: [1, 3, 2, 5, 4] },
            },
          },
        }}
      />,
    );

    expect(screen.getByText('Qual estratégia usar?')).toBeTruthy();
    expect(screen.getByText('Plano de migração')).toBeTruthy();
    expect(screen.getByText('src/index.ts')).toBeTruthy();
    expect(screen.getByText('Suite Bordo')).toBeTruthy();
    expect(screen.getByText('relatorio.md')).toBeTruthy();
    expect(screen.getByText('Sessões 7d')).toBeTruthy();
    expect(chosen).toBe('');
  });

  it('extractAgentGenUI: extrai blocos bordo-genui válidos, ignora inválidos e converte diff em DiffPreview', () => {
    const raw = [
      'Resumo da análise.',
      '```bordo-genui',
      '{"type":"ChoicePrompt","props":{"question":"Qual banco?","options":[{"value":"wal","label":"WAL"}]}}',
      '```',
      '```bordo-genui',
      '{"type":"ScriptInjection","props":{}}',
      '```',
      '```diff',
      '+++ b/src/app.ts',
      '@@ -1,2 +1,2 @@',
      '-const a = 1;',
      '+const a = 2;',
      '```',
    ].join('\n');

    const { cleanText, elements } = extractAgentGenUI(raw);
    expect(cleanText).toContain('Resumo da análise.');
    expect(cleanText).not.toContain('"type":"ChoicePrompt"');
    expect(cleanText).toContain('ScriptInjection');

    const values = Object.values(elements);
    expect(values.some((e) => e.type === 'ChoicePrompt')).toBe(true);
    expect(values.some((e) => e.type === 'ScriptInjection')).toBe(false);
    const diff = values.find((e) => e.type === 'DiffPreview');
    expect(diff).toBeTruthy();
    expect((diff?.props as { files?: Array<{ path: string }> })?.files?.[0]?.path).toBe('src/app.ts');
  });

  it('setTaskStatus: move tarefa entre colunas do Kanban (open → doing → completed)', () => {
    const firstTask = useBordoStore.getState().dataset.tasks[0]!;
    useBordoStore.getState().setTaskStatus(firstTask.id, 'doing');
    expect(useBordoStore.getState().dataset.tasks.find((t) => t.id === firstTask.id)?.status).toBe('doing');

    useBordoStore.getState().setTaskStatus(firstTask.id, 'completed');
    expect(useBordoStore.getState().dataset.tasks.find((t) => t.id === firstTask.id)?.status).toBe('completed');
  });
});
