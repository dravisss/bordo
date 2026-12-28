import React from 'react';
import { runDelegationChain } from './delegation-chain.mjs';
import { it, expect } from 'vitest';
import { act, render, cleanup, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { writeFileSync, readFileSync, unlinkSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { useBordoStore as store } from '../src/store/useBordoStore';
import { WorkPanel, perform } from '../src/features/chat/WorkPanel';
import { newAssistant } from '../src/features/chat/turns';
import { TaskDetail } from '../src/features/vertical/TaskDetail';
import { observeAtlas } from '@bordo/atlas';
function Panel() {
  const room = store((s) => s.assistantRoom);
  return <WorkPanel room={room} message={room.messages.at(-1)} />;
}
it.skipIf(process.env.BORDO_TEST_DB !== '1')(
  'Recibo → ficha → Atlas, com resposta perdida, reabertura e homônima',
  async () => {
    const chain = process.env.BORDO_CHAIN_REAL === '1';
    const root = chain ? '/Users/demo/Apps/Bordo/Prototipo3/Teste' : realpathSync(tmpdir()),
      path = 'bordo-' + crypto.randomUUID() + '.py',
      source = root + '/' + path;
    writeFileSync(source, 'print(1', { flag: 'wx', mode: 0o600 });
    const db = spawn('/Users/demo/Projects/bordo/node_modules/.bin/tsx', ['../../tests/disposable-api.mjs'], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const closed = once(db, 'close'),
      pending = new Map(),
      get = store.getState,
      initial = get(),
      prev = window.webkit;
    createInterface({ input: db.stdout }).on('line', (line) => {
      const r = JSON.parse(line);
      pending.get(r.key)?.(r);
      pending.delete(r.key);
    });
    function request(action, input = {}, id) {
      const key = crypto.randomUUID();
      return new Promise((resolve) => {
        pending.set(key, resolve);
        db.stdin.write(JSON.stringify({ key, action, input, id }) + '\n');
      });
    }
    let focus, opened;
    const stop = observeAtlas((s) => (focus = s.id)),
      capture = (e) => (opened = e.detail);
    window.addEventListener('bordo:task', capture);
    try {
      const projects = [];
      for (const id of ['cardus', 'orgmap']) {
        const r = await request('createProject', { name: id, tags: ['teste'] });
        expect(r.ok).toBe(true);
        projects.push({
          id,
          root: id === 'cardus' ? root : '',
          name: id,
          apiId: r.result.id,
          status: 'active',
        });
      }
      const live = process.env.BORDO_CONVERSATION
        ? JSON.parse(readFileSync(process.env.BORDO_CONVERSATION, 'utf8'))
        : null;
      const candidate = live?.[2]?.proposals[0];
      const title = 'Revisar fluxo',
        criteria = live ? candidate.args.criteria : 'Validar retorno sem duplicatas',
        projectId = 'cardus';
      const other = (await request('createTask', { project_id: projects[1].apiId, title })).result;
      const room = newAssistant(),
        p = {
          op: 'createTask',
          id: crypto.randomUUID(),
          scope: [],
          args: live
            ? candidate.args
            : { projectId, title, criteria, sessionUid: 'claude:verde', decisionId: 'azul' },
        };
      expect(criteria?.trim().length).toBeGreaterThan(5);
      expect(p.args).toMatchObject({ projectId, title, sessionUid: 'claude:verde', decisionId: 'azul' });
      room.messages = [
        {
          id: 'm',
          role: 'assistant',
          text: live ? live[2].text : 'Criar tarefa',
          createdAt: new Date().toISOString(),
          scopeIds: [],
          proposals: [p],
        },
      ];
      store.setState({
        assistantRoom: room,
        selectedProjectId: 'orgmap',
        dataset: {
          ...initial.dataset,
          projects,
          tasks: [],
          sessions: [
            { id: 'verde', uid: 'claude:verde', title: 'Revisão do percurso', projectId, tool: 'Claude' },
          ],
          memoryFacts: [
            { projectId, id: 'azul', title: 'Usar o percurso azul', source: 'claude:verde', kind: 'decision' },
          ],
        },
      });
      let cursor = 0;
      let lost = 0;
      window.webkit = {
        messageHandlers: {
          bordo: {
            async postMessage(c) {
              const resolve = (r) => window.__bordoNativeResolve(c.token, r);
              if (c.op === 'turn' && live) return resolve({ ...live[cursor++], model: 'deepseek-v4.1-flash' });
              if (c.op === 'sessionMessages') return resolve([['user', 'Usar o percurso azul']]);
              if (c.op === 'bordoApi') {
                if (['verifyChange', 'reproduce'].includes(c.action)) {
                  const probe = spawnSync(
                    '/usr/bin/python3',
                    [
                      '-B',
                      '-c',
                      'import json,sys;sys.path.insert(0,"../../packages/runtime");from isolated_change import rehearse;print(json.dumps(rehearse(*json.load(sys.stdin))))',
                    ],
                    {
                      input: JSON.stringify([c.action, c.input, { projects, tasks: get().dataset.tasks }]),
                      encoding: 'utf8',
                    },
                  );
                  return resolve(
                    probe.status
                      ? { ok: false, error: probe.stderr }
                      : { ok: true, result: JSON.parse(probe.stdout) },
                  );
                }
                const r = await request(c.action, c.input, c.id);
                if (c.action === 'createTask' && r.ok && lost++ === 0)
                  return resolve({ ok: false, error: 'Resposta perdida' });
                return resolve(r);
              }
              if (c.op === 'refreshIndex') {
                const tasks = (await request('testIndex')).result.map((t) => ({
                  ...t,
                  id: 'api-task-' + t.id,
                  projectId: projects.find((x) => x.apiId === t.project_id).id,
                  updatedAt: t.updated_at,
                  source: 'API Bordo',
                }));
                const raw = (await request('graph', { tasks: 'open' })).result;
                const normalized = (k) => projects.find((p) => p.apiId === k)?.id ?? k;
                const memoryEdges = raw.edges.map((e) => ({
                  ...e,
                  source: normalized(e.source),
                  target: normalized(e.target),
                  type: 'relates_to',
                  label: e.type,
                }));
                store.setState({ dataset: { ...get().dataset, tasks, memoryEdges } });
              }
              if (c.token) resolve({ ok: true });
            },
          },
        },
      };
      if (live) {
        store.setState({ view: 'project', assistantOpen: true, assistantRoom: newAssistant() });
        await get().sendAssistantMessage('Tenho 40 minutos. O que está parado esperando por mim?');
        await get().sendAssistantMessage('Qual foi a última decisão sobre isso? Abre a conversa certa.');
        expect(get().activeSessionUid).toBe('claude:verde');
        expect(get().selectedProjectId).toBe('cardus');
        expect(get().assistantRoom.messages.at(-1).proposals[0].receipt).toContain('Sessão selecionada');
        get().goBack();
        expect(get().selectedProjectId).toBe('orgmap');
        get().setAssistantOpen(true);
        await get().sendAssistantMessage(
          'Transforma essa pendência em tarefa, se ainda não existir, e liga à decisão.',
        );
        const latest = get().assistantRoom.messages.at(-1);
        expect(latest.proposals[0].args).toEqual(candidate.args);
        Object.assign(p, latest.proposals[0]);
        expect(get().assistantRoom.messages).toHaveLength(6);
      }
      render(<Panel />);
      fireEvent.click(screen.getByText('Confirmar e executar'));
      await screen.findByText('Abrir ficha', {}, { timeout: 5000 });
      const local = get().assistantRoom.messages.at(-1).proposals[0].createdTaskId,
        id = local.slice(9);
      expect(lost).toBe(1);
      cleanup();
      store.setState({ assistantRoom: JSON.parse(JSON.stringify(get().assistantRoom)) });
      await perform(p, get().assistantRoom);
      render(<Panel />);
      expect(lost).toBe(1);
      expect((await request('testIndex')).result).toHaveLength(2);
      fireEvent.click(screen.getByText('Abrir ficha'));
      await waitFor(() => expect(opened).toBe(local));
      const detail = render(<TaskDetail id={opened} onClose={() => {}} />);
      await screen.findByText(criteria, { selector: 'p' });
      expect(detail.container.querySelector('article').dataset.taskId).toBe(id);
      within(detail.container).getByText('Usar o percurso azul');
      within(detail.container).getByText(/Abrir conversa · Revisão/);
      const performRelation = async (op, args) =>
        act(async () => {
          await perform({ op, scope: [], args, id: crypto.randomUUID() }, get().assistantRoom);
        });
      const edges = async () => (await request('listRelations', { entity_id: id })).result;
      await performRelation('createRelation', {
        sourceId: local,
        targetId: 'orgmap',
        type: 'uses',
        evidence: 'Revisar a origem',
      });
      await within(detail.container).findByText('usa');
      const [firstEdge] = await edges();
      expect(firstEdge).toMatchObject({
        source_id: id,
        target_id: projects[1].apiId,
        relation_type: 'uses',
        metadata: { evidence: ['Revisar a origem'] },
      });
      await performRelation('updateRelation', {
        relationId: firstEdge.id,
        expectedUpdatedAt: firstEdge.updated_at,
        type: 'blocks',
        evidence: 'Aprovação obrigatória',
      });
      await within(detail.container).findByText('bloqueia');
      within(detail.container).getByText('Aprovação obrigatória');
      const finalRows = await edges();
      expect(finalRows).toHaveLength(1);
      const corrected = finalRows[0];
      expect(corrected).toMatchObject({
        source_id: id,
        target_id: projects[1].apiId,
        relation_type: 'blocks',
        metadata: { evidence: ['Aprovação obrigatória'] },
      });
      const graph = async () => (await request('graph', { tasks: 'open' })).result;
      expect((await graph()).edges).toContainEqual(
        expect.objectContaining({ id: corrected.id, source: id, target: projects[1].apiId, type: 'blocks' }),
      );
      await performRelation('deleteRelation', {
        relationId: corrected.id,
        expectedUpdatedAt: corrected.updated_at,
      });
      await within(detail.container).findByText(/Nenhum vínculo visível/);
      expect(await edges()).toEqual([]);
      const afterDelete = await graph();
      expect(afterDelete.nodes.map((n) => n.id)).toEqual(expect.arrayContaining([id, projects[1].apiId]));
      expect(afterDelete.edges.some((e) => e.id === corrected.id)).toBe(false);
      detail.unmount();
      fireEvent.click(screen.getByText('Ver no Atlas'));
      await waitFor(() => expect(focus).toBe(local));
      expect(get().view).toBe('atlas');
      cleanup();
      if (chain) await runDelegationChain({ projectId, root, taskId: local });
      const args = { projectId, taskId: local, path, check: { kind: 'pythonSyntax' } };
      const original = await perform({ ...p, op: 'reproduce', args }, get().assistantRoom);
      const baseHash = original.match(/baseHash ([a-f0-9]+)/)[1];
      const close = { ...p, id: 'close', op: 'completeTask', args: { taskId: local } };
      for (const failed of [true, false]) {
        const verify = {
          ...p,
          id: crypto.randomUUID(),
          op: 'verifyChange',
          args: { ...args, baseHash, before: 'print(1', after: failed ? 'print(2' : 'print(1)' },
        };
        const saved = get().assistantRoom;
        store.setState({
          assistantRoom: {
            ...saved,
            messages: [
              ...saved.messages.slice(0, -1),
              { ...saved.messages.at(-1), proposals: [...saved.messages.at(-1).proposals, verify] },
            ],
          },
        });
        render(<Panel />);
        fireEvent.click(screen.getByText('Confirmar e executar'));
        await waitFor(() => expect(get().assistantRoom.messages.at(-1).proposals.at(-1).failed).toBe(failed));
        const proof = get().assistantRoom.messages.at(-1).proposals.at(-1).receipt;
        expect(proof).toContain(failed ? 'continuou falhando' : 'passou na cópia');
        cleanup();
        store.setState({ assistantRoom: JSON.parse(JSON.stringify(get().assistantRoom)) });
        if (failed) await expect(perform(close, get().assistantRoom)).rejects.toThrow('permanece aberta');
        else {
          writeFileSync(source, 'print(123');
          await expect(perform(close, get().assistantRoom)).rejects.toThrow('versão testada mudou');
          expect((await request('getTask', {}, id)).result.status).toBe('open');
          writeFileSync(source, 'print(1');
          await perform(close, get().assistantRoom);
        }
        expect((await request('getTask', {}, id)).result.status).toBe(failed ? 'open' : 'completed');
        expect(readFileSync(source, 'utf8')).toBe('print(1');
      }
      expect((await request('getTask', {}, other.id)).result).toEqual(other);
      console.log('ID conferido', id, 'homônima intacta', other.id);
    } finally {
      unlinkSync(source);
      cleanup();
      stop();
      window.removeEventListener('bordo:task', capture);
      window.webkit = prev;
      store.setState(initial, true);
      db.stdin.end();
      expect((await closed)[0]).toBe(0);
    }
  },
  process.env.BORDO_CHAIN_REAL === '1' ? 420000 : 25000,
);
