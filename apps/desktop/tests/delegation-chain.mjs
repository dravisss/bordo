import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { expect, vi } from 'vitest';
import { useBordoStore as store } from '../src/store/useBordoStore';
import { executeDelegation } from '../src/features/chat/delegation';

export async function runDelegationChain({ projectId, root, taskId }) {
  const get = store.getState,
    bridge = window.webkit.messageHandlers.bordo,
    prior = bridge.postMessage;
  const approved = root + '/qa-' + randomUUID() + '.md',
    newer = root + '/nova-' + randomUUID() + '.md';
  const stamp = randomUUID().slice(0, 8),
    old = 'Percurso azul. Referência ' + stamp + '.',
    other = 'REVISÃO NÃO APROVADA ' + randomUUID();
  const calls = [],
    attempts = [],
    denied = randomUUID();
  const models = { Claude: 'haiku', Codex: 'gpt-6-luna', Hermes: 'deepseek-v4.1-flash' };
  const action = (op, args) => executeDelegation({ op, args });
  const settle = () =>
    vi.waitFor(() => expect(get().busyRooms).toHaveLength(0), { timeout: 129000, interval: 250 });
  const files = [];
  try {
    for (const [path, body] of [
      [approved, old],
      [newer, other],
    ]) {
      writeFileSync(path, body, { flag: 'wx', mode: 0o600 });
      files.push([path, body]);
    }
    const data = get().dataset,
      preferences = get().preferences;
    const file = {
      id: 'd1',
      projectId,
      title: 'Fluxo',
      path: approved,
      approved: true,
      version: 'v1',
      updatedAt: new Date(Date.now() - 86400000).toISOString(),
    };
    store.setState({
      rooms: [],
      preferences: {
        ...preferences,
        models: { ...preferences.models, ...models },
        effort: { ...preferences.effort, Codex: 'low' },
      },
      dataset: {
        ...data,
        projects: data.projects.map((p) => ({ ...p, lastActivityAt: new Date().toISOString() })),
        sessions: [...data.sessions, { title: denied, uid: 'not-shared', projectId }],
        deliverables: [
          file,
          {
            ...file,
            id: 'd2',
            path: newer,
            approved: false,
            version: 'v2',
            updatedAt: new Date().toISOString(),
          },
        ],
      },
    });
    bridge.postMessage = (c) => {
      if (c.op !== 'turn') return prior(c);
      const req = c.request,
        resolve = (r) => window.__bordoNativeResolve(c.token, r);
      attempts.push(req.tool);
      if (
        !req.delegated ||
        !Object.hasOwn(models, req.tool) ||
        models[req.tool] !== req.model ||
        req.text.includes(denied) ||
        req.text.includes(other) ||
        req.text.includes(newer) ||
        req.access !== (req.tool === 'Hermes' ? 'context' : 'inspect')
      )
        return resolve({ error: 'Escopo ou modelo divergente.' });
      if (req.tool === 'Codex' && attempts.filter((t) => t === 'Codex').length === 1)
        return resolve({ error: 'Falha injetada antes da execução.' });
      const proc = spawn(
        '/usr/bin/python3',
        ['-B', '/Applications/Bordo.app/Contents/Resources/runtime/turn.py'],
        { timeout: 120000, stdio: ['pipe', 'pipe', 'ignore'] },
      );
      let out = '';
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', (b) => (out += b));
      proc.on('close', () => {
        const lines = out
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((s) => JSON.parse(s));
        const r = lines.at(-1) ?? { error: 'Sem retorno' };
        calls.push({
          tool: req.tool,
          model: req.model,
          session: !!r.id,
          stamp: r.text?.includes(stamp),
          cost: r.usage?.estimated_cost_usd,
          deltas: lines.filter((l) => l.delta).length,
          error: r.error,
        });
        resolve(r);
      });
      // The UI fixture uses Cardus. The installed host must see the real disposable root's ID.
      expect(req.cwd).toBe(root);
      expect(req.projectIds).toEqual([projectId]);
      const hostId = 'teste-' + createHash('sha1').update(root).digest('hex').slice(0,6);
      proc.stdin.end(JSON.stringify({...req, projectIds:[hostId]}));
    };
    await action('delegate', {
      projectId,
      taskId,
      originUid: 'claude:verde',
      deliverableId: 'd1',
      agents: ['Claude', 'Codex'],
      mode: 'parallel',
      roles: { Claude: 'Revise a cor aprovada.', Codex: 'Teste se o texto contém a cor azul.' },
      access: 'inspect',
      requestId: randomUUID(),
      prompt:
        'Use leitura do único arquivo aprovado para responder ao seu papel. Cite a referência literal e a cor. Não altere arquivos.',
    });
    await settle();
    const room = get().rooms[0],
      roomId = room.id,
      first = room.messages.find((m) => m.agent === 'Claude');
    console.log('Revisão', calls);
    expect(first.originSessionId).toBeTruthy();
    expect(await action('delegation_status', { roomId })).toContain('incompleta');
    store.setState({ rooms: JSON.parse(JSON.stringify(get().rooms)) });
    const retry = { roomId, requestId: randomUUID() };
    await action('delegation_retry', retry);
    await settle();
    await action('delegation_retry', retry);
    expect(get().rooms[0].messages.find((m) => m.agent === 'Claude')).toEqual(
      JSON.parse(JSON.stringify(first)),
    );
    console.log('Após repetição', calls);
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.stamp && c.session)).toBe(true);
    const receipt = await action('delegation_status', { roomId });
    for (const term of ['respostas recebidas', taskId, 'd1', 'v1', first.originSessionId, 'Custo'])
      expect(receipt).toContain(term);
    await action('delegation_compare', { roomId, requestId: randomUUID() });
    await settle();
    const comparison = get().rooms.find((r) => r.delegation.parentRoomId === roomId);
    console.log('Comparação', calls.at(-1), 'sala', roomId, 'síntese', comparison.id, 'tarefa', taskId);
    expect(calls.map((c) => c.tool)).toEqual(['Claude', 'Codex', 'Hermes']);
    expect(comparison.messages.at(-1).originSessionId).toBeTruthy();
    expect(comparison.messages.at(-1).text.toLowerCase()).toContain('azul');
    expect(comparison.messages.at(-1).text).not.toContain(denied);
    for (const [path, body] of files) expect(readFileSync(path, 'utf8')).toEqual(body);
  } finally {
    bridge.postMessage = prior;
    for (const [path, body] of files) if (readFileSync(path, 'utf8') === body) unlinkSync(path);
  }
}
