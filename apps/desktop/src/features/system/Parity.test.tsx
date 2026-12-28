import React from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SEED_DATASET } from '../../data/seedDataset';
import { useBordoStore } from '../../store/useBordoStore';
import * as bridge from '../../bridge/client';
import { AttentionView, ResumeView } from '../core/NowAttentionResumeNotes';
import { EnvironmentView } from './EnvironmentView';
import { HermesPanel } from './HermesPanel';
import { MemoryView } from './MemoryView';

describe('Paridade · navegação, automações e segurança', () => {
  beforeEach(() => {
    localStorage.clear();
    useBordoStore.setState({
      dataset: structuredClone(SEED_DATASET),
      rooms: [],
      drafts: {},
      activeSessionUid: null,
      selectedProjectId: null,
      view: 'now',
      busyRoomId: null,
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });
  it('retoma a sessão escolhida, preservando o projeto e a identidade externa', () => {
    const s = SEED_DATASET.sessions[1]!;
    render(<ResumeView />);
    fireEvent.click(screen.getByText(s.title));
    expect(useBordoStore.getState()).toMatchObject({
      view: 'sessions',
      activeSessionUid: s.uid,
      selectedProjectId: s.projectId,
    });
  });
  it('permite marcar e reabrir a revisão sem alterar a resposta ou aprovar entregas', () => {
    const before = structuredClone(useBordoStore.getState().dataset.deliverables);
    const msg = {
      role: 'assistant' as const,
      text: 'Conteúdo preservado',
      id: 'response',
      agent: 'Codex' as const,
      createdAt: new Date().toISOString(),
    };
    useBordoStore.setState({
      rooms: [
        {
          id: 'review',
          title: 'Revisão local',
          projectIds: [],
          participants: ['Codex'],
          scopeMode: 'all',
          mode: 'sequential',
          messages: [msg],
          updatedAt: msg.createdAt,
        },
      ],
    });
    render(<AttentionView />);
    fireEvent.click(screen.getByText('Marcar vista'));
    expect(screen.queryByText('Marcar vista')).toBeNull();
    fireEvent.click(screen.getByText('Marcar pendente'));
    expect(screen.getByText('Marcar vista')).toBeTruthy();
    expect(useBordoStore.getState().rooms[0]?.messages).toEqual([msg]);
    expect(useBordoStore.getState().dataset.deliverables).toEqual(before);
  });
  it('não envia dados de um projeto privado, nem para obter prévia', () => {
    vi.spyOn(bridge, 'isNativeHost').mockReturnValue(true);
    const transport = vi.spyOn(bridge, 'invokeNative').mockResolvedValue(null);
    render(<HermesPanel project={{ ...SEED_DATASET.projects[0]!, private: true }} />);
    expect(transport).not.toHaveBeenCalled();
    expect(screen.queryByText('Analisar agora')).toBeNull();
  });
  it('a abertura de um projeto consulta apenas a prévia local e não autoriza a execução', async () => {
    vi.spyOn(bridge, 'isNativeHost').mockReturnValue(true);
    const transport = vi
      .spyOn(bridge, 'invokeNative')
      .mockResolvedValue({ rows: [{ uid: 'test', title: 'Título elegível', tool: 'Codex' }] });
    render(<HermesPanel project={{ ...SEED_DATASET.projects[0]!, private: false }} />);
    await screen.findByText('Ainda não analisado.');
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport).toHaveBeenCalledWith(
      'automatico',
      expect.objectContaining({ action: 'check' }),
      expect.any(Number),
    );
  });
  it('cancelar a prévia de uma worktree nunca envia apply', async () => {
    const dataset = structuredClone(SEED_DATASET);
    dataset.environment.worktrees = [
      { ...dataset.environment.worktrees[0]!, orphan: false, dirty: false },
    ];
    useBordoStore.setState({ dataset });
    const action = vi
      .spyOn(bridge, 'runEnvironmentAction')
      .mockResolvedValue({ safe: true, nonce: 'test', message: 'Prévia de teste' });
    render(<EnvironmentView />);
    fireEvent.click(screen.getByText('Worktrees'));
    fireEvent.click(screen.getByText('Verificar remoção'));
    fireEvent.click(await screen.findByText('Cancelar'));
    expect(screen.queryByText('Confirmar remoção desta worktree')).toBeNull();
    expect(action).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledWith(expect.objectContaining({ phase: 'check', op: 'tree' }));
  });
  it('busca por evidência da sessão na memória e abre a conversa exata', () => {
    const s = SEED_DATASET.sessions[0]!;
    render(<MemoryView />);
    fireEvent.change(screen.getByLabelText('Tipo de evidência'), { target: { value: 'session' } });
    fireEvent.change(screen.getByLabelText('Buscar evidências'), { target: { value: s.title } });
    fireEvent.click(screen.getByText('Abrir ↗'));
    expect(useBordoStore.getState()).toMatchObject({ view: 'sessions', activeSessionUid: s.uid });
  });
});
