import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  canTransitionProject,
  canTransitionTask,
  mergeMetadata,
  normalizeMetadata,
  normalizeSubtitle,
  normalizeTags,
  normalizeText,
  parseDueDate,
  resolveProject,
  scoreProjectMatch,
  trigramSimilarity,
} from './index';
import type { ProjectRef } from './index';

const PROJECTS: ProjectRef[] = [
  { id: 'p1', name: 'HexMap' },
  { id: 'p2', name: 'Beer Game' },
  { id: 'p3', name: 'Clube dos Agentes de Mudança' },
  { id: 'p4', name: 'Clube Arcade' },
];

test('normalizeText remove acentos, minúsculas e colapsa espaços', () => {
  assert.equal(normalizeText('  Reunião  Semanal '), 'reuniao semanal');
  assert.equal(normalizeText('HexMap'), 'hexmap');
  assert.equal(normalizeText('Água\t  Fria'), 'agua fria');
});

test('normalizeTags trima, minúsculas e deduplica', () => {
  assert.deepEqual(normalizeTags(['ThreeJS', 'threejs', '', ' target-teal ']), [
    'threejs',
    'target-teal',
  ]);
  assert.deepEqual(normalizeTags([]), []);
});

test('trigramSimilarity: idêntico = 1 e ordena variações', () => {
  assert.equal(trigramSimilarity('Beer Game', 'Beer Game'), 1);
  assert.equal(trigramSimilarity('HexMap', 'Hexmap'), 1); // case-insensitive
  assert.ok(trigramSimilarity('Beer Game', 'Beergame') > 0.3);
  assert.ok(
    trigramSimilarity('Beer Game', 'Beer Game') > trigramSimilarity('Beer Game', 'Beer Fest'),
  );
  assert.ok(trigramSimilarity('apple', 'banana') < 0.5);
});

test('scoreProjectMatch: exato, substring e trigram', () => {
  assert.equal(scoreProjectMatch('HexMap', 'HexMap'), 1);
  assert.equal(scoreProjectMatch('Beer', 'Beer Game'), 0.9); // prefixo/substring
  assert.equal(scoreProjectMatch('Beer Game', 'Beer'), 0.9); // substring reversa
  const fuzzy = scoreProjectMatch('Hexmp', 'HexMap');
  assert.ok(fuzzy > 0.3 && fuzzy < 0.9, `esperava fuzzy médio, obteve ${fuzzy}`);
});

test('resolveProject: project_id explícito vence', () => {
  const d = resolveProject({ explicitProjectId: 'p2', text: 'qualquer coisa', projects: PROJECTS });
  assert.deepEqual(d, { resolution: 'explicit_project', project_id: 'p2', candidates: [] });
});

test('resolveProject: hint exato', () => {
  const d = resolveProject({ hint: 'HexMap', text: 'x', projects: PROJECTS });
  assert.equal(d.resolution, 'project_matched');
  if (d.resolution === 'project_matched') {
    assert.equal(d.project_id, 'p1');
    assert.equal(d.score, 1);
  }
});

test('resolveProject: hint substring único', () => {
  const d = resolveProject({ hint: 'Beer', text: 'x', projects: PROJECTS });
  assert.equal(d.resolution, 'project_matched');
  if (d.resolution === 'project_matched') assert.equal(d.project_id, 'p2');
});

test('resolveProject: hint ambíguo (dois projetos plausíveis) não adivinha', () => {
  const d = resolveProject({ hint: 'Clube', text: 'x', projects: PROJECTS });
  assert.equal(d.resolution, 'ambiguous_project');
  if (d.resolution === 'ambiguous_project') {
    assert.equal(d.candidates.length, 2);
    const names = d.candidates.map((c) => c.name).sort();
    assert.deepEqual(names, ['Clube Arcade', 'Clube dos Agentes de Mudança']);
    // scores próximos → ambos plausíveis
    assert.ok(d.candidates[0]!.score - d.candidates[1]!.score < 0.15);
  }
});

test('resolveProject: menção no texto sem hint', () => {
  const d = resolveProject({ text: 'Revisar o onboarding do HexMap', projects: PROJECTS });
  assert.equal(d.resolution, 'project_matched');
  if (d.resolution === 'project_matched') assert.equal(d.project_id, 'p1');
});

test('resolveProject: sem candidato → no_project', () => {
  const d = resolveProject({ text: 'Comprar adaptador USB-C', projects: PROJECTS });
  assert.equal(d.resolution, 'no_project');
});

test('transições de tarefa: válidas, idempotentes e reabertura', () => {
  assert.equal(canTransitionTask('open', 'doing'), true);
  assert.equal(canTransitionTask('doing', 'completed'), true);
  assert.equal(canTransitionTask('completed', 'open'), true); // reabrir
  assert.equal(canTransitionTask('open', 'open'), true); // no-op idempotente
  assert.equal(canTransitionTask('completed', 'doing'), false); // pulo inválido
  assert.equal(canTransitionTask('doing', 'open'), true);
});

test('transições de projeto: válidas e reabertura', () => {
  assert.equal(canTransitionProject('active', 'paused'), true);
  assert.equal(canTransitionProject('paused', 'completed'), true);
  assert.equal(canTransitionProject('completed', 'active'), true);
  assert.equal(canTransitionProject('active', 'active'), true);
  assert.equal(canTransitionProject('completed', 'paused'), false);
});

test('parseDueDate: aceita datas reais, preserva null/undefined e rejeita o resto', () => {
  assert.equal(parseDueDate('2026-10-05'), '2026-10-05');
  assert.equal(parseDueDate(' 2028-02-29 '), '2028-02-29'); // bissexto
  assert.equal(parseDueDate(null), null);
  assert.equal(parseDueDate(undefined), undefined);
  for (const bad of ['2026-02-30', '2026-13-01', '05/10/2026', '2026-10-5', '', 'amanhã']) {
    assert.throws(() => parseDueDate(bad), { code: 'validation_error' }, bad);
  }
});

test('mergeMetadata: sobrescreve, adiciona e remove com null; não muta a entrada', () => {
  const base = { priority: 'low', url: 'https://x.test' };
  const merged = mergeMetadata(base, { priority: 'high', waiting_on: 'Ana', url: null });
  assert.deepEqual(merged, { priority: 'high', waiting_on: 'Ana' });
  assert.deepEqual(base, { priority: 'low', url: 'https://x.test' });
});

test('normalizeMetadata: vazio por padrão; rejeita não-objeto, chave vazia e excesso', () => {
  assert.deepEqual(normalizeMetadata(undefined), {});
  assert.deepEqual(normalizeMetadata({ a: 1, b: null }), { a: 1 });
  assert.throws(() => normalizeMetadata(['x']), { code: 'validation_error' });
  assert.throws(() => normalizeMetadata('x'), { code: 'validation_error' });
  assert.throws(() => normalizeMetadata({ ' ': 1 }), { code: 'validation_error' });
  assert.throws(() => normalizeMetadata({ big: 'x'.repeat(17_000) }), { code: 'validation_error' });
});

test('normalizeSubtitle: undefined passa, vazio vira null, colapsa espaços e limita o tamanho', () => {
  assert.equal(normalizeSubtitle(undefined), undefined);
  assert.equal(normalizeSubtitle(null), null);
  assert.equal(normalizeSubtitle('   '), null);
  assert.equal(normalizeSubtitle('  Infra do Clube\n  que cobra  '), 'Infra do Clube que cobra');
  assert.throws(() => normalizeSubtitle('x'.repeat(201)), /subtitle/);
  assert.equal(normalizeSubtitle('x'.repeat(200))?.length, 200);
});
