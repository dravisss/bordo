import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as bridge from '../../bridge/client';
import { TaskArchive, TaskDetail, metadataPatch } from './TaskDetail';

const id = '00000000-0000-4000-8000-000000000048';
const time = '2026-12-27T04:00:00Z';
const task = {
  id,
  title: 'Ensaio de ficha',
  description: 'Descrição **formatada**',
  due_date: '2026-12-31',
  project_id: null,
  created_at: time,
  updated_at: time,
  status: 'open',
  metadata: { fonte: 'local', prioridade: 2, extra: { a: true } },
};
function setup() {
  const state = { ...task, archived_at: null as string | null };
  const calls = vi.spyOn(bridge, 'invokeNative').mockImplementation(async (_op, req = {}) => {
    switch (req.action) {
      case 'getTask':
        return { ok: true, result: { ...state } };
      case 'taskJournal':
        return {
          ok: true,
          result: {
            items: [
              {
                id: 'one',
                task_id: id,
                text: 'Apontamento isolado',
                type: 'log.created',
                created_at: time,
                agent: 'Hermes',
              },
              {
                id: 'two',
                task_id: 'different',
                text: 'Fora da tarefa',
                type: 'log.created',
                created_at: time,
              },
            ],
          },
        };
      case 'taskArchive':
        return { ok: true, result: { items: [state] } };
      case 'updateTask':
        Object.assign(state, req.input);
        break;
      case 'archiveTask':
        state.archived_at = time;
        break;
      case 'unarchiveTask':
        state.archived_at = null;
        break;
      default:
        return { ok: false };
    }
    return { ok: true, result: { ...state } };
  });
  return { calls, state };
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe('Ficha de tarefa', () => {
  it('carrega o histórico específico, mantém Markdown e grava apenas os campos editados', async () => {
    const { calls } = setup();
    render(<TaskDetail id={'api-task-' + id} onClose={() => {}} />);
    await screen.findByText('Apontamento isolado');
    expect(screen.queryByText('Fora da tarefa')).toBeNull();
    expect(screen.getByText('formatada').tagName).toBe('STRONG');
    fireEvent.click(screen.getByText('Editar tarefa'));
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Ensaio revisado' } });
    fireEvent.change(screen.getByLabelText('Prazo'), { target: { value: '' } });
    fireEvent.click(screen.getByLabelText('Remover detalhe fonte'));
    fireEvent.click(screen.getByText('Salvar alterações'));
    await screen.findByText('Ensaio revisado');
    expect(calls).toHaveBeenCalledWith(
      'bordoApi',
      {
        action: 'updateTask',
        id,
        input: { title: 'Ensaio revisado', due_date: null, metadata: { fonte: null } },
      },
      25000,
    );
  });
  it('impede sobrescrever uma revisão externa e preserva o texto em edição', async () => {
    const { calls, state } = setup();
    render(<TaskDetail id={id} onClose={() => {}} />);
    fireEvent.click(await screen.findByText('Editar tarefa'));
    state.updated_at = '2026-12-27T05:00:00Z';
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Meu rascunho' } });
    fireEvent.click(screen.getByText('Salvar alterações'));
    await screen.findByText(/Outra alteração chegou/);
    expect(screen.getByDisplayValue('Meu rascunho')).toBeTruthy();
    expect(calls.mock.calls.some(([, req]) => req?.action === 'updateTask')).toBe(false);
  });
  it('arquiva, encontra no arquivo e restaura sem remover a tarefa', async () => {
    const { state } = setup();
    render(
      <>
        <TaskDetail id={id} onClose={() => {}} />
        <TaskArchive />
      </>,
    );
    fireEvent.click(await screen.findByText('Arquivar'));
    await screen.findByText('Restaurar tarefa');
    fireEvent.click(screen.getByText('Tarefas arquivadas'));
    await screen.findByText(/Arquivada em/, { selector: 'small' });
    fireEvent.click(screen.getByText('Restaurar tarefa'));
    await screen.findByText('Arquivar');
    expect(state.archived_at).toBeNull();
  });
  it('preserva os tipos de metadados e sinaliza nomes repetidos', () => {
    const rows = [{ key: 'n', json: true, value: '3' }];
    expect(metadataPatch({ n: 2 }, rows)).toEqual({ n: 3 });
    expect(() => metadataPatch({}, [...rows, ...rows])).toThrow(/dois detalhes/);
  });
});
