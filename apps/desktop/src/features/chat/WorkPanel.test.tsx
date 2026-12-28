import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, fireEvent, screen, cleanup, waitFor } from '@testing-library/react';
import { useBordoStore } from '../../store/useBordoStore';
import * as changes from './isolatedChange';
import { WorkPanel, perform } from './WorkPanel';
import { newAssistant, scopedRoom } from './turns';
import type { ChatMessage, WorkProposal } from '@bordo/domain';
const get = useBordoStore.getState;
const initial = get();
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useBordoStore.setState(initial, true);
});
function setup() {
  const room = newAssistant(),
    project = initial.dataset.projects[0]!;
  const p: WorkProposal = {
    op: 'navigate',
    id: 'act',
    args: { view: 'project', projectId: project.id },
    scope: [],
  };
  const m: ChatMessage = {
    id: 'test',
    role: 'assistant',
    createdAt: new Date().toISOString(),
    text: 'Proposta',
    scopeIds: [],
    proposals: [p],
    references: [{ kind: 'projects', id: project.id, projectId: project.id, label: project.name }],
  };
  room.messages = [m];
  useBordoStore.setState({ assistantRoom: room, assistantOpen: true });
  return { room, project, p, m };
}
describe('Operações propostas', () => {
  it('abre a evidência de atenção na conversa e bloqueia o acesso se o projeto ficar privado', () => {
    const { room, project, m } = setup();
    m.references = [{ kind: 'attention', id: 'risk', label: 'Aprovação', projectId: project.id }];
    const alert = {
      id: 'risk',
      title: 'Aprovação',
      kind: 'risk' as const,
      projectId: project.id,
      projectName: project.name,
      reason: 'Só Ravi pode aprovar',
      consequence: 'Bloqueia duas entregas',
      evidence: 'Decisão na revisão',
      destination: 'Projeto',
      createdAt: m.createdAt,
    };
    useBordoStore.setState({ dataset: { ...initial.dataset, attention: [alert] } });
    const panel = render(<WorkPanel room={room} message={m} />);
    fireEvent.click(screen.getByText(/itens consultados/));
    fireEvent.click(screen.getByText(/· Aprovação/));
    expect(screen.getByText('Decisão na revisão').closest('details')?.open).toBe(true);
    useBordoStore.setState({ dataset: { ...get().dataset, projects: [{ ...project, private: true }] } });
    panel.rerender(<WorkPanel room={room} message={m} />);
    expect(screen.queryByText('Decisão na revisão')).toBeNull();
    expect(screen.getByText(/Aviso indisponível/)).toBeTruthy();
  });
  it('abre o alvo apresentado, persiste o recibo e leva as fontes para o Chat', async () => {
    const { room, project, m } = setup();
    render(<WorkPanel room={room} message={m} />);
    fireEvent.click(screen.getByText('Abrir'));
    await waitFor(() =>
      expect(get().assistantRoom.messages[0]?.proposals?.[0]?.receipt).toBe('Tela selecionada.'),
    );
    expect(get().selectedProjectId).toBe(project.id);
    get().promoteAssistantToChat();
    expect(get().rooms.find((r) => r.id === get().activeRoomId)?.messages[0]?.references).toEqual(m.references);
  });
  it('recusa escopo antigo, projeto agora privado e operação inventada', async () => {
    const { room, p, project } = setup();
    useBordoStore.setState({ assistantRoom: scopedRoom(room, { projectIds: [project.id] }) });
    await expect(perform(p, room)).rejects.toThrow();
    useBordoStore.setState({
      assistantRoom: room,
      dataset: { ...initial.dataset, projects: [{ ...project, private: true }] },
    });
    await expect(perform(p, room)).rejects.toThrow();
    await expect(perform({ ...p, op: '__proto__' }, room)).rejects.toThrow();
  });
  it('não troca o modelo por ID inexistente e não repassa autorização', async () => {
    const { room, p, project } = setup();
    await expect(
      perform({ ...p, op: 'model', args: { agent: 'Hermes', model: 'inválido' } }, room),
    ).rejects.toThrow();
    expect(get().preferences.models).toEqual(initial.preferences.models);
    const next = scopedRoom(
      { ...room, sessions: { Claude: '1' }, access: 'work' },
      { projectIds: [project.id] },
    );
    expect(next.sessions).toEqual({});
    expect(next.access).toBeUndefined();
  });
  it('preserva pesquisa e seleção ao voltar', async () => {
    const { room, p } = setup();
    useBordoStore.setState({
      view: 'sessions',
      sessionSearch: 'abc',
      activeSessionUid: 's1',
      sessionScroll: 35,
    });
    await perform(p, room);
    get().goBack();
    expect(get().sessionSearch).toBe('abc');
    expect(get().activeSessionUid).toBe('s1');
    expect(get().sessionScroll).toBe(35);
  });
  it.each([true, false])(
    'confere o resultado vinculado antes de concluir e reabrir a tarefa, falha=%s',
    async (failed) => {
      const { room, project, p, m } = setup();
      const task = {
        ...initial.dataset.tasks[0]!,
        id: 't-integrada',
        status: 'open' as const,
        title: 'Revisar fluxo',
        projectId: project.id,
      };
      const other = { ...task, id: 't-outra', projectId: 'outro' };
      const verify = {
        ...p,
        id: 'check',
        op: 'verifyChange',
        args: { projectId:project.id,taskId: task.id, path:'probe.py',check:{kind:'pythonSyntax'},baseHash:'a'.repeat(64) },
        failed,
        receipt: failed ? 'Falhou' : 'Teste passou',
      };
      const close = { ...p, id: 'done', op: 'completeTask', args: { taskId: task.id } };
      room.messages = [{ ...m, proposals: [verify, close] }];
      useBordoStore.setState({
        assistantRoom: JSON.parse(JSON.stringify(room)),
        dataset: { ...initial.dataset, tasks: [task, other] },
      });
      if (failed) await expect(perform(close, room)).rejects.toThrow('permanece aberta');
      else {
        const probe=vi.spyOn(changes,'executeIsolatedChange').mockResolvedValue('baseHash '+'a'.repeat(64));
        await expect(perform(close,room)).rejects.toThrow('permanece aberta');
        expect(get().dataset.tasks[0]?.status).toBe('open');
        verify.receipt+='\nbaseHash '+'a'.repeat(64);
        useBordoStore.setState({assistantRoom:JSON.parse(JSON.stringify(room))});
        await perform(close,room);
        expect(probe).toHaveBeenLastCalledWith({op:'reproduce',args:{projectId:project.id,taskId:task.id,path:'probe.py',check:{kind:'pythonSyntax'}}});
      }
      expect(get().dataset.tasks[0]?.status).toBe(failed ? 'open' : 'completed');
      expect(get().dataset.tasks[1]?.status).toBe('open');
      if (!failed) {
        await expect(
          perform(
            { ...p, id: 'done-undo', op: 'reopenTask', args: { taskId: task.id, expectedUpdatedAt: 'stale' } },
            room,
          ),
        ).rejects.toThrow('mudou');
        await perform(
          {
            ...p,
            id: 'done-undo',
            op: 'reopenTask',
            args: { taskId: task.id, expectedUpdatedAt: get().dataset.tasks[0]?.updatedAt },
          },
          room,
        );
        expect(get().dataset.tasks[0]?.status).toBe('open');
      }
    },
  );
});
