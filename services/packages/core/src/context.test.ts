import assert from 'node:assert/strict';
import { test } from 'node:test';

import { renderContextText, renderJournalText, renderNowText } from './index';
import type { Event, NowResult, Project, Task } from './index';

const project: Project = {
  id: 'p1',
  name: 'HexMap',
  description: null,
  status: 'active',
  category: null,
  tags: [],
  created_at: '2026-09-28T00:00:00.000Z',
  updated_at: '2026-09-28T00:00:00.000Z',
};

const task: Task = {
  id: 't1',
  project_id: 'p1',
  title: 'Revisar onboarding',
  description: null,
  status: 'doing',
  created_at: '2026-09-28T00:00:00.000Z',
  updated_at: '2026-09-28T00:00:00.000Z',
};

const event: Event = {
  id: 'e1',
  project_id: 'p1',
  task_id: 't1',
  type: 'log.created',
  text: 'Decidimos manter assinatura única',
  origin: 'cli',
  agent: 'codex',
  host: 'macbook-m2',
  metadata: {},
  created_at: '2026-09-28T00:00:00.000Z',
};

test('renderContextText é determinístico e inclui seções', () => {
  const out = renderContextText({
    query: 'HexMap',
    projects: [project],
    tasks: [task],
    recent_events: [event],
  });
  assert.ok(out.includes('Contexto para: "HexMap"'));
  assert.ok(out.includes('- HexMap'));
  assert.ok(out.includes('- [doing] Revisar onboarding'));
  assert.ok(out.includes('- log.created: Decidimos manter assinatura única'));
  // Determinístico: mesma entrada → mesma saída
  assert.equal(
    out,
    renderContextText({
      query: 'HexMap',
      projects: [project],
      tasks: [task],
      recent_events: [event],
    }),
  );
});

test('renderContextText vazio devolve string vazia', () => {
  assert.equal(renderContextText({ projects: [], tasks: [], recent_events: [] }), '');
});

test('renderNowText lista seções presentes e ignora vazias', () => {
  const now: NowResult = {
    doing: [task],
    recent_open: [],
    loose: [],
    active_projects: [project],
    recent_events: [],
  };
  const out = renderNowText(now);
  assert.ok(out.includes('Fazendo agora:'));
  assert.ok(out.includes('Projetos ativos:'));
  assert.ok(!out.includes('Abertas recentes:'));
});

test('renderJournalText formata origem/agente', () => {
  const out = renderJournalText([event]);
  assert.ok(out.includes('[log.created]'));
  assert.ok(out.includes('(codex@macbook-m2)'));
});
