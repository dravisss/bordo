import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, it, expect } from 'vitest';
import { GenUIRenderer } from '../../../packages/agent-ui/src/genui';
import { runAgentTurn } from '../src/bridge/client';
import { SEED_DATASET } from '../src/data/seedDataset';
afterEach(() => {
  cleanup();
  delete window.webkit;
});
const totals = { count: 1, rssMiB: 175, cpuPercent: 12 };
const sampledAt = '2026-12-27T12:11:03Z';
async function ask(reports: Record<string, unknown>) {
  window.webkit = {
    messageHandlers: {
      bordo: {
        postMessage(raw) {
          window.__bordoNativeResolve?.((raw as { token: string }).token, { text: 'Consulta', reports });
        },
      },
    },
  };
  return runAgentTurn({
    prompt: 'Memória e performance',
    agent: 'Hermes',
    effort: 'low',
    model: 'deepseek-v4.1-flash',
    project: SEED_DATASET.projects[0],
    dataset: SEED_DATASET,
  });
}
it('uma pergunta sobre memória não faz a interface inventar medições', async () => {
  expect((await ask({})).genUI).toBeUndefined();
  const reply = await ask({ measurement: { error: 'Falha atual', lastValid: { sampledAt, totals } } });
  render(<GenUIRenderer spec={reply.genUI!} />);
  expect(screen.getByText(/Última leitura válida/)).toBeTruthy();
  expect(screen.queryByText(/Medições reais/)).toBeNull();
});
it('separa os dados da medição e do inventário, sem oferecer ações destrutivas na leitura', async () => {
  const reply = await ask({
    measurement: {
      sampledAt,
      pressure: 'alerta',
      totals,
      scope: 'todos autorizados',
      projects: [],
      processes: [{ ...totals, pid: 177, ports: null, project: 'Alfa', name: 'node' }],
      comparison: { status: 'inconclusivo', intervalSeconds: 11, deltaRssMiB: -12, deltaCpuPoints: 5 },
    },
    survey: {
      readAt: sampledAt,
      indexedAt: sampledAt,
      items: [
        {
          op: 'tree',
          path: '/fixture',
          project: 'Alfa',
          classification: 'protegido',
          branch: 'main',
          reason: 'Em uso',
        },
      ],
      servers: 0,
      secondaryTrees: 1,
      next: null,
    },
  });
  render(<GenUIRenderer spec={reply.genUI!} />);
  expect(screen.getByText(/Variação · -12 MiB/)).toBeTruthy();
  expect(screen.getByText(/Portas não confirmadas/)).toBeTruthy();
  expect(screen.getByText('protegido')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});
