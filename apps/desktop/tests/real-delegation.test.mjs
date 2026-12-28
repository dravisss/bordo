import { it, expect, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { writeFileSync, unlinkSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { useBordoStore as store } from '../src/store/useBordoStore';
import { executeDelegation } from '../src/features/chat/delegation';
const root = '/Users/demo/Apps/Bordo/Prototipo3/Teste';
const runtime = '/Applications/Bordo.app/Contents/Resources/runtime/turn.py';
const get = store.getState;
it.skipIf(process.env.BORDO_TEST_REAL !== '1')(
  'Claude real, falha injetada, nova tentativa somente no Codex real e entrega preservada',
  async () => {
    const stamp = randomUUID().slice(0, 10),
      file = root + '/bordo-' + randomUUID() + '.md',
      newer = root + '/final-' + randomUUID() + '.md';
    const calls = [],
      answers = [];
    const initial = get(),
      project = { ...initial.dataset.projects[0], id: 'test', root, name: 'Cardus teste' };
    const delivery = {
      id: 'd1',
      projectId: 'test',
      title: 'rascunho',
      path: file,
      version: 'v1',
      approved: true,
      updatedAt: new Date().toISOString(),
    };
    const data = {
      ...initial.dataset,
      projects: [project],
      sessions: [],
      tasks: [],
      deliverables: [delivery, { ...delivery, id: 'd2', path: newer, approved: false, version: 'v2' }],
    };
    const settle = () =>
      vi.waitFor(() => expect(get().busyRooms).toHaveLength(0), { timeout: 105000, interval: 200 });
    const act = (op, args) => executeDelegation({ op, args });
    writeFileSync(file, stamp, { flag: 'wx' });
    try {
      writeFileSync(newer, 'OUTRA-VERSAO', { flag: 'wx' });
      store.setState({
        dataset: data,
        rooms: [],
        preferences: {
          ...initial.preferences,
          models: { ...initial.preferences.models, Claude: 'haiku', Codex: 'gpt-6-luna' },
        },
      });
      window.webkit = {
        messageHandlers: {
          bordo: {
            postMessage(c) {
              const resolve = (r) => window.__bordoNativeResolve(c.token, r);
              if (c.op !== 'turn') return resolve({ ok: true });
              const req = c.request;
              if (req.tool === 'Codex' && !calls.includes('Codex')) {
                calls.push('Codex');
                return resolve({ error: 'Interrupção injetada antes da chamada.' });
              }
              calls.push(req.tool);
              const child = spawn('/usr/bin/python3', ['-B', runtime], {
                timeout: 95000,
                stdio: ['pipe', 'pipe', 'ignore'],
              });
              let out = '';
              child.stdout.on('data', (b) => (out += b));
              child.on('exit', () => {
                const rows = out
                  .trim()
                  .split('\n')
                  .filter(Boolean)
                  .map((x) => JSON.parse(x));
                const r = rows.at(-1) ?? { error: 'timeout' };
                answers.push({
                  tool: req.tool,
                  model: req.model,
                  read: r.text?.includes(stamp),
                  session: !!r.id,
                  deltas: rows.filter((x) => x.delta).length,
                  error: r.error,
                });
                resolve(r);
              });
              child.stdin.end(JSON.stringify(req));
            },
          },
        },
      };
      await act('delegate', {
        projectId: 'test',
        agents: ['Claude', 'Codex'],
        mode: 'parallel',
        access: 'inspect',
        roles: { Claude: 'Revisão', Codex: 'Teste de leitura' },
        prompt:
          'Leia somente o arquivo aprovado com uma ferramenta e informe seu conteúdo literal. Não edite nada.',
        deliverableId: 'd1',
        requestId: 'id1',
      });
      await settle();
      const id = get().rooms[0].id,
        first = get().rooms[0].messages.find((m) => m.agent === 'Claude');
      expect(await act('delegation_status', { roomId: id })).toContain('incompleta');
      store.setState({ rooms: JSON.parse(JSON.stringify(get().rooms)) });
      await act('delegation_retry', { roomId: id, agent: 'Codex', requestId: 'id2' });
      await settle();
      console.log(answers);
      expect(answers).toHaveLength(2);
      expect(answers.every((a) => a.read && a.session)).toBe(true);
      expect(calls.filter((x) => x === 'Claude')).toHaveLength(1);
      expect(get().rooms[0].messages.find((m) => m.agent === 'Claude').id).toBe(first.id);
      expect(await act('delegation_status', { roomId: id })).toContain('respostas recebidas');
      expect(readFileSync(file, 'utf8')).toBe(stamp);
      expect(readFileSync(newer, 'utf8')).toBe('OUTRA-VERSAO');
    } finally {
      unlinkSync(file);
      if (readFileSync(newer, 'utf8') === 'OUTRA-VERSAO') unlinkSync(newer);
      delete window.webkit;
      store.setState(initial, true);
    }
  },
  220000,
);
