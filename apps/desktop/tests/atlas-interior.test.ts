import { describe, expect, it } from 'vitest';
import { assinatura, capasDe, local, retrato } from '../../../packages/atlas/src/vilas/interior/retrato';
// @ts-expect-error módulo em JavaScript, sem tipos
import { fazPorte } from '../../../packages/atlas/src/vilas/interior/porte.js';
// @ts-expect-error módulo em JavaScript, sem tipos
import { fazTerreno } from '../../../packages/atlas/src/vilas/interior/terreno.js';
// @ts-expect-error módulo em JavaScript, sem tipos
import { fazLugares } from '../../../packages/atlas/src/vilas/interior/lugares.js';
// @ts-expect-error módulo em JavaScript, sem tipos
import { fazTelas } from '../../../packages/atlas/src/vilas/interior/telas.js';

const agora = Date.parse('2026-12-28T15:00:00Z');
const antes = (dias: number) => new Date(agora - dias * 86_400_000).toISOString();
const projeto: any = { id: 'p1', name: 'Projeto de teste', tags: ['a'], root: '/x' };
const base: any = {
  projeto,
  porte: 2,
  territorio: 'Terra',
  agora,
  sessions: [
    { uid: 's2', projectId: 'p1', tool: 'Codex', title: 'antiga', updatedAt: antes(3) },
    { uid: 's1', projectId: 'p1', tool: 'Claude', title: 'nova', updatedAt: antes(0) },
    { uid: 'sx', projectId: 'outro', tool: 'Pi', title: 'de outro projeto', updatedAt: antes(0) },
  ],
  tasks: [
    { id: 't1', projectId: 'p1', title: 'aberta', status: 'pending' },
    { id: 't2', projectId: 'p1', title: 'feita', status: 'completed' },
  ],
  memoryFacts: [
    { id: 'm1', projectId: 'p1', kind: 'commit', title: 'c', validFrom: antes(1) },
    { id: 'm2', projectId: 'p1', kind: 'event', title: 'e', validFrom: antes(0) },
  ],
  deliverables: [
    { id: 'd1', projectId: 'p1', title: 'a.png', path: '/x/a.png', kind: 'image', updatedAt: antes(2) },
    { id: 'd2', projectId: 'p1', title: 'b.pdf', path: '/x/b.pdf', kind: 'pdf', updatedAt: antes(1) },
  ],
  environment: {
    processes: [{ projectId: 'p1', name: 'node', pid: 7, ports: [], rssMiB: 10, cpuPercent: 1 }],
    worktrees: [],
    diskFreeGiB: 70,
    diskTotalGiB: 926,
  },
};

describe('vila por dentro: retrato do projeto', () => {
  it('conta só o que é do projeto, do mais novo para o mais antigo', () => {
    const r = retrato(base);
    expect(r.sessions.map((s) => s.uid)).toEqual(['s1', 's2']);
    expect(r.total).toEqual({ sessions: 2, deliver: 2, files: 0, env: 1, memory: 2, tasks: 1, done: 1 });
    expect(r.harness).toEqual({ Claude: 1, Codex: 1 });
    expect(r.days[0]).toBe(1);
    expect(r.days[3]).toBe(1);
    expect(r.memory.map((m) => m.kind)).toEqual(['registro', 'commit']);
    expect(r.deliver.map((d) => d.kind)).toEqual(['documento', 'imagem']);
  });
  it('explica por que não há arquivos e ignora pastas de máquina', () => {
    expect(retrato({ ...base, semArquivos: 'Sem pasta neste Mac' }).semArquivos).toBe('Sem pasta neste Mac');
    const pasta = [
      { name: 'node_modules', path: '/x/node_modules', isDirectory: true, size: 1 },
      { name: 'src', path: '/x/src', isDirectory: true, size: 1, items: 4, modifiedAt: antes(1) },
    ];
    const r = retrato({ ...base, pasta });
    expect(r.files.map((f) => [f.name, f.n])).toEqual([['src', 4]]);
    expect(r.semArquivos).toBe('');
  });
  it('só pede para redesenhar quando o conteúdo muda', () => {
    const a = assinatura(retrato(base));
    expect(assinatura(retrato({ ...base, agora: agora + 60_000 }))).toBe(a);
    expect(assinatura(retrato({ ...base, tasks: [] }))).not.toBe(a);
  });
  it('sessão sem data conta no total, vai para o fim e fica fora do calendário', () => {
    const r = retrato({
      ...base,
      sessions: [
        { uid: 's0', projectId: 'p1', tool: 'Pi', title: 'sem data', updatedAt: '' },
        ...base.sessions,
      ],
    });
    expect(r.total.sessions).toBe(3);
    expect(r.sessions.at(-1)?.uid).toBe('s0');
    expect(r.days.reduce((a, b) => a + b, 0)).toBe(2);
    expect(r.ages.at(-1)).toBeGreaterThan(90);
  });
  it('pede miniatura só de imagens e descarta datas ruins', () => {
    expect(capasDe('p1', base.deliverables)).toEqual(['/x/a.png']);
    expect(local('ontem')).toBe('');
    expect(local(undefined)).toBe('');
  });
});

describe('vila por dentro: quadros', () => {
  const linhas = (porte: number, id: string, r = retrato({ ...base, porte })) => {
    const p = fazPorte({ porte, lares: ['claude', 'codex', 'hermes', 'antigravity', 'pi'], open: 1 });
    const terreno = fazTerreno({ porte: p });
    const lugares = fazLugares({ porte: p, terreno });
    return { lugares, rows: fazTelas({ lugares }).rowsOf(id, r) };
  };
  it('todo tamanho de vila tem os seis lugares', () => {
    for (const p of [0, 1, 2, 3, 4])
      expect(Object.keys(linhas(p, 'projeto').lugares.PLACES).sort()).toEqual(
        ['ambiente', 'arquivos', 'entregas', 'memoria', 'projeto', 'sessoes'].sort(),
      );
  });
  it('duas vilas de tamanhos diferentes não se misturam', () => {
    const a = linhas(4, 'projeto').lugares.PLACES.sessoes.x;
    linhas(0, 'projeto');
    expect(linhas(4, 'projeto').lugares.PLACES.sessoes.x).toBe(a);
  });
  it('cada marca aponta para o item real do Bordo', () => {
    expect(linhas(4, 'sessoes').rows[0].ref).toEqual({ tipo: 'sessao', id: 's1' });
    expect(linhas(4, 'projeto').rows[0].ref).toEqual({ tipo: 'tarefa', id: 't1' });
    expect(linhas(4, 'entregas').rows[0].ref).toEqual({ tipo: 'entrega', id: '/x/b.pdf' });
    expect(linhas(4, 'ambiente').rows[0].t).toBe('node');
  });
});
