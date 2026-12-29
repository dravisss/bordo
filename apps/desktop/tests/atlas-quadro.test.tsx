import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Project, TaskItem } from '@bordo/domain';
import { encaixa } from '../../../packages/atlas/src/vilas/interior/folha';
import { VillageOverview, splitTasks } from '../src/features/vertical/VillageBoard';
import { useBordoStore } from '../src/store/useBordoStore';

const task = (id: string, status: TaskItem['status'], extra: Partial<TaskItem> = {}): TaskItem => ({
  id,
  projectId: 'p1',
  title: `Tarefa ${id}`,
  status,
  tags: [],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...extra,
});
/** Aplica a matriz de `encaixa` a um ponto, como o navegador faz. */
const aplica = (css: string, x: number, y: number) => {
  const m = css
    .match(/\((.*)\)/)![1]!
    .split(',')
    .map(Number);
  const w = m[3]! * x + m[7]! * y + m[15]!;
  return [(m[0]! * x + m[4]! * y + m[12]!) / w, (m[1]! * x + m[5]! * y + m[13]!) / w];
};

describe('quadro vivo da vila', () => {
  afterEach(cleanup);

  it('encaixa o bloco nos quatro cantos do quadro, com perspectiva', () => {
    const cantos: Parameters<typeof encaixa>[2] = [
      [100, 50],
      [520, 80],
      [500, 400],
      [90, 360],
    ];
    const css = encaixa(400, 300, cantos);
    [
      [0, 0],
      [400, 0],
      [400, 300],
      [0, 300],
    ].forEach(([x, y], i) => {
      const [a, b] = aplica(css, x!, y!);
      expect(a).toBeCloseTo(cantos[i]![0], 1);
      expect(b).toBeCloseTo(cantos[i]![1], 1);
    });
  });

  it('de frente, só desloca em pixels inteiros para o texto ficar nítido', () => {
    expect(
      encaixa(400, 300, [
        [10.3, 20.4],
        [410.4, 20.4],
        [410.3, 320.2],
        [10.3, 320.4],
      ]),
    ).toBe('translate(10px,20px)');
  });

  it('separa as tarefas do projeto, com prazo primeiro', () => {
    const t = splitTasks(
      [
        task('a', 'open'),
        task('b', 'open', { dueDate: '2026-02-01' }),
        task('c', 'doing'),
        task('d', 'completed'),
        task('e', 'open', { projectId: 'outro' }),
      ],
      'p1',
    );
    expect(t.open.map((x) => x.id)).toEqual(['b', 'a']);
    expect(t.doing.map((x) => x.id)).toEqual(['c']);
    expect(t.completed.map((x) => x.id)).toEqual(['d']);
  });

  it('conclui, começa e abre conversa no próprio quadro', () => {
    const setTaskStatus = vi.fn(async () => {});
    const onChat = vi.fn();
    const before = useBordoStore.getState();
    useBordoStore.setState({
      setTaskStatus,
      dataset: { ...before.dataset, tasks: [task('a', 'open'), task('d', 'completed')], attention: [] },
    });
    render(
      <VillageOverview
        project={{ id: 'p1', name: 'P', nextStep: 'Decidir o corte' } as Project}
        waiting={[{ uid: 's1', titulo: 'Conversa parada', quem: 'Codex espera você' }]}
        days={Array(14).fill(0)}
        onChat={onChat}
      />,
    );
    expect(screen.getByText('Decidir o corte')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Concluir Tarefa a' }));
    expect(setTaskStatus).toHaveBeenLastCalledWith('a', 'completed');
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Feitas' })).getByLabelText('Reabrir Tarefa d'),
    );
    expect(setTaskStatus).toHaveBeenLastCalledWith('d', 'open');
    fireEvent.click(screen.getByText('Conversa parada'));
    expect(onChat).toHaveBeenCalledWith('s1');
    useBordoStore.setState({ setTaskStatus: before.setTaskStatus, dataset: before.dataset });
  });
});
