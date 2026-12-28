import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BordoDataset } from '@bordo/domain';
import * as bridge from '../../bridge/client';
// @ts-expect-error The native ESM bridge is outside the TypeScript workspace.
import { dispatch } from '../../../../../packages/runtime/requests.mjs';
import { executeDomainAction } from './domainActions';

const pid = '00000000-0000-4000-8000-000000000001';
const tid = '00000000-0000-4000-8000-000000000002';
const other = '00000000-0000-4000-8000-000000000003';
const edgeId = '00000000-0000-4000-8000-000000000004';
const now = '2026-12-26T09:00:00Z';
const later = '2026-12-26T09:12:00Z';
const sessionUid = 'claude:123';
const projectId = 'p1';
const taskId = 'api-task-' + tid;
const create = {
  projectId,
  title: 'Corrigir ficha',
  criteria: 'Releitura com o mesmo ID',
  sessionUid,
  operationId: 'op-1',
};
function dataset() {
  return {
    projects: [
      { id: projectId, apiId: pid, name: 'Bordo', root: '/a', source: 'api', updatedAt: now, tags: ['time'] },
      { id: 'p2', apiId: other, name: 'Equipe', root: '/b', tags: ['time'] },
    ],
    tasks: [
      {
        id: taskId,
        title: 'Original',
        status: 'open',
        projectId,
        updatedAt: now,
        dueDate: null,
        apiFields: { owner: null },
      },
    ],
    sessions: [{ uid: sessionUid, id: '123', cwd: '/a', projectId }],
    sessionAssignments: { 'codex:456': 'p2' },
  } as unknown as BordoDataset;
}
type Dict = Record<string, unknown>;
function setup(client: Dict) {
  return vi.spyOn(bridge, 'invokeNative').mockImplementation(async (op, req = {}) => {
    if (op !== 'bordoApi') throw Error('Chamada inesperada');
    return { ok: true, result: structuredClone(await dispatch(client, req)) };
  });
}
function run(op: string, args: Dict, data = dataset()) {
  return executeDomainAction({ op, args }, data);
}
afterEach(() => { vi.restoreAllMocks(); });
describe('Ações confirmadas com releitura', () => {
  it('recupera a gravação após perder a resposta, serializa tentativas e distingue outra intenção', async () => {
    const rows: Dict[] = [];
    const createTask = vi.fn((input: Dict) => {
      rows.push({ ...input, id: tid, updated_at: now });
      throw new Error('Resposta perdida após COMMIT');
    });
    setup({
      getProject: () => ({ id: pid }),
      listTasksPage: ({ cursor }: Dict) =>
        cursor
          ? { items: rows }
          : { items: [{ project_id: other, title: create.title }], next_cursor: 'next' },
      createTask,
      getTask: () => rows[0],
    });
    const receipts = await Promise.all([run('createTask', create), run('createTask', create)]);
    expect(receipts.every((r) => r.includes(tid))).toBe(true);
    expect(rows[0]).toMatchObject({
      project_id: pid,
      metadata: { criteria: create.criteria, sessionUid, bordo_operation: 'op-1' },
    });
    await expect(
      run('createTask', { ...create, title: ' Corrigir   FICHA ', operationId: 'op-2' }),
    ).rejects.toThrow('Já existe');
    expect(createTask).toHaveBeenCalledTimes(1);
  });
  it('bloqueia o campo alterado e preserva as alterações alheias ao atualizar outro campo', async () => {
    const row = {
      id: tid,
      title: 'Alterado',
      updated_at: later,
      project_id: pid,
      due_date: null,
      metadata: { custom: 42 },
    };
    const updateTask = vi.fn((_id: string, patch: Dict) =>
      Object.assign(row, patch, { metadata: { ...row.metadata, ...(patch.metadata as Dict) } }),
    );
    setup({ getTask: () => row, updateTask });
    await expect(run('updateTask', { taskId, title: 'Substituir' })).rejects.toThrow('mudou');
    await expect(run('updateTask', { taskId, dueDate: '2027-01-04', owner: 'Equipe' })).resolves.toContain(
      tid,
    );
    expect(updateTask).toHaveBeenCalledTimes(1);
    expect(updateTask).toHaveBeenCalledWith(tid, { due_date: '2027-01-04', metadata: { owner: 'Equipe' } });
    await expect(run('updateTask', { taskId, owner: 'Outro' })).rejects.toThrow('mudou');
    expect(row).toMatchObject({ title: 'Alterado', metadata: { custom: 42 } });
    row.project_id = other;
    await expect(run('updateTask', { taskId, dueDate: '2027-01-05' })).rejects.toThrow('mudou');
  });
  it('não aceita confirmação sem releitura correspondente, nem IDs fora do escopo', async () => {
    const calls = setup({
      getTask: () => ({ id: tid, project_id: pid, status: 'open', updated_at: now }),
      completeTask: () => ({ status: 'completed' }),
    });
    await expect(run('completeTask', { taskId: other })).rejects.toThrow('escopo');
    const data = dataset();
    data.projects[0]!.private = true;
    await expect(run('completeTask', { taskId }, data)).rejects.toThrow('autorizado');
    expect(calls).not.toHaveBeenCalled();
    await expect(run('completeTask', { taskId })).rejects.toThrow('confirmar');
  });
  it('aplica e desfaz uma conclusão pelo mesmo ID, recusando desfazer após nova edição', async () => {
    const row = { id: tid, project_id: pid, status: 'open', updated_at: now };
    setup({
      getTask: () => row,
      completeTask: () => Object.assign(row, { status: 'completed', updated_at: later }),
      updateTask: (_id: string, p: Dict) => Object.assign(row, p),
    });
    await expect(run('completeTask', { taskId })).resolves.toContain('completed');
    await expect(run('reopenTask', { taskId, expectedUpdatedAt: now })).rejects.toThrow('mudou');
    await expect(run('reopenTask', { taskId, expectedUpdatedAt: later })).resolves.toContain('open');
  });
  it('preserva as demais sessões e a origem ao vincular e desfazer', async () => {
    const data = dataset();
    let saved = { 'codex:456': 'p2' } as Record<string, string>;
    const current = () => ({
      ...data,
      sessionAssignments: saved,
      sessions: data.sessions.map((s) => ({ ...s, projectId: saved[s.uid] ?? s.projectId })),
    });
    vi.spyOn(bridge, 'invokeNative').mockImplementation(async (op, req = {}) => {
      if (op === 'loadDataset') return { ok: true, data: current() };
      if (op !== 'saveState') throw Error('Operação imprevista');
      saved = (req.patch as { sessionAssignments: Record<string, string> }).sessionAssignments;
      return { ok: true };
    });
    await expect(run('assignSession', { sessionUid, projectId: 'p2' }, data)).resolves.toContain('Equipe');
    expect(saved).toEqual({ 'codex:456': 'p2', [sessionUid]: 'p2' });
    await expect(run('assignSession', { sessionUid, projectId: 'p2' }, data)).rejects.toThrow('mudou');
    await expect(run('unassignSession', { sessionUid }, current())).resolves.toContain('Bordo');
    expect(saved).toEqual({ 'codex:456': 'p2' });
  });
  it('confere projeto, arquivo lógico e restauração pelo mesmo ID', async () => {
    const row = { id: pid, name: 'Bordo', updated_at: now, archived_at: null as string | null };
    setup({
      getProject: () => row,
      archiveProject: () => (row.archived_at = now),
      unarchiveProject: () => (row.archived_at = null),
      updateProject: (_id: string, p: Dict) => Object.assign(row, p),
    });
    await expect(run('updateProject', { projectId, description: 'Revisar' })).resolves.toContain(pid);
    await expect(run('archiveProject', { projectId })).resolves.toContain('arquivado');
    await expect(run('unarchiveProject', { projectId })).resolves.toContain(pid);
    expect(row).toMatchObject({ description: 'Revisar', archived_at: null });
  });
  it('troca o tipo somente após confirmar o novo vínculo e relata falha parcial', async () => {
    const edges: Dict[] = [
      {
        id: edgeId,
        source_id: tid,
        target_id: pid,
        relation_type: 'blocks',
        state: 'declared',
        metadata: { evidence: ['Ata'] },
        updated_at: now,
      },
    ];
    const del = vi.fn(() => {
      throw Error('indisponível');
    });
    setup({
      listRelations: () => edges,
      createRelation: (p: Dict) => {
        const row = { id: other, ...p };
        edges.push(row);
        return row;
      },
      deleteRelation: del,
    });
    await expect(run('updateRelation', { relationId: edgeId, type: 'depends_on', at: now })).rejects.toThrow(
      'somente leitura',
    );
    await expect(run('updateRelation', { relationId: edgeId, type: 'depends_on' })).rejects.toThrow(
      'Troca parcial',
    );
    expect(del).toHaveBeenCalledWith(edgeId, {});
    expect(edges).toHaveLength(2);
    expect(edges[1]).toMatchObject({
      source_id: tid,
      target_id: pid,
      metadata: { evidence: ['Ata'] },
      relation_type: 'depends_on',
    });
  });
});
