import React from 'react';
import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useBordoStore } from '../../store/useBordoStore';
import { SEED_DATASET } from '../../data/seedDataset';
import { SessionsView, periodOf, topicOf } from './SessionLibrary';

beforeEach(() => {
  localStorage.clear();
  useBordoStore.setState({ dataset: structuredClone(SEED_DATASET), activeSessionUid: null });
});
it('separa as faixas de recência sem duplicar as fronteiras e extrai o assunto real', () => {
  const now = Date.parse('2026-12-27T15:00:00Z');
  expect([0, 1, 7, 30].map((n) => periodOf(new Date(now - n * 86400000).toISOString(), now))).toEqual([
    'Últimas 24 horas',
    'Últimos 7 dias',
    'Últimos 30 dias',
    'Anteriores',
  ]);
  expect(
    topicOf({
      ...SEED_DATASET.sessions[0]!,
      subject: 'Codex',
      tool: 'Codex',
      title: 'Memória temporal das decisões',
    }),
  ).toBe('Memória temporal');
});
it('busca no acervo inteiro, sem acionar resumos automáticos ou ocultar harnesses na paginação', () => {
  const data = structuredClone(SEED_DATASET);
  const base = data.sessions[0]!;
  data.sessions = [
    ...Array.from({ length: 310 }, (_, i) => ({
      ...base,
      uid: 's' + i,
      id: 'id' + i,
      title: 'Atividade ' + i,
      tool: 'Codex' as const,
    })),
    { ...base, uid: 'ultimo', id: 'fora-da-pagina', tool: 'Claude', title: 'Índices esquecidos' },
  ];
  useBordoStore.setState({ dataset: data });
  render(<SessionsView />);
  fireEvent.click(screen.getByText('Harness'));
  expect(screen.getByText('Índices esquecidos')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Buscar sessões'), { target: { value: 'indices esquecidos' } });
  expect(screen.getByText('Índices esquecidos')).toBeTruthy();
  expect(screen.queryByText('Atividade 0')).toBeNull();
  expect(useBordoStore.getState().activeSessionUid).toBeNull();
  expect(useBordoStore.getState().sessionSummaryLoadingId).toBeNull();
});
