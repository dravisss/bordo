/** O que a vila mostra por dentro: os dados do Bordo de um projeto, no formato dos quadros 3D. Funções puras. */
import type {
  DeliverableItem,
  EnvironmentSnapshot,
  MemoryFact,
  Project,
  SessionRecord,
  TaskItem,
} from '@bordo/domain';

export type Area = 'projeto' | 'sessoes' | 'entregas' | 'arquivos' | 'ambiente' | 'memoria';
export const AREAS: Array<{ id: Area; nome: string; predio: string }> = [
  { id: 'projeto', nome: 'Visão geral', predio: 'Praça' },
  { id: 'sessoes', nome: 'Sessões', predio: 'Correio' },
  { id: 'entregas', nome: 'Entregas', predio: 'Galeria' },
  { id: 'arquivos', nome: 'Arquivos', predio: 'Arquivo' },
  { id: 'ambiente', nome: 'Ambiente', predio: 'Moinho' },
  { id: 'memoria', nome: 'Memória', predio: 'Carvalho' },
];
/** Item de uma pasta do projeto; `modifiedAt` e `items` só vêm quando a leitura pede detalhes. */
export interface ItemDePasta {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt?: string;
  items?: number;
}
/** O que abrir quando a pessoa clica numa marca do quadro. */
export interface Alvo {
  tipo: 'sessao' | 'tarefa' | 'entrega' | 'arquivo';
  id: string;
}
export interface Retrato {
  slug: string;
  name: string;
  subtitle: string;
  at: string;
  porte: number;
  tags: string[];
  total: Record<'sessions' | 'deliver' | 'files' | 'env' | 'memory' | 'tasks' | 'done', number>;
  harness: Record<string, number>;
  tools: string[];
  /** Dias desde cada sessão, na ordem de `tools`. */
  ages: number[];
  /** Sessões por dia nos últimos 90 dias; o primeiro é hoje. */
  days: number[];
  sessions: Array<{ uid: string; tool: string; title: string; summary: string; at: string; model: string }>;
  deliver: Array<{ name: string; path: string; kind: string; at: string; thumb?: string }>;
  files: Array<{ name: string; path: string; dir: boolean; n: number; at: string }>;
  /** Por que não há arquivos, quando não há. */
  semArquivos: string;
  procs: Array<{ name: string; pid: number; ports: number[]; mem: number; cpu: number }>;
  trees: Array<{ branch: string; name: string; main: boolean; orphan: boolean }>;
  disk: { free_gb: number; total_gb: number };
  tasks: Array<{ id: string; title: string; status: string }>;
  memory: Array<{ kind: 'commit' | 'registro'; title: string; at: string }>;
  mkinds: string[];
}

const DIA = 86_400_000;
/** Idade de sessão que o harness gravou sem data: conta no total, não no calendário. */
export const SEM_DATA = 9999;
const p2 = (n: number): string => String(n).padStart(2, '0');
/** Data e hora locais: os quadros contam dias pelo calendário de quem olha. */
export function local(iso: string | undefined): string {
  const d = new Date(iso ?? '');
  return Number.isNaN(d.getTime())
    ? ''
    : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
const TIPO: Record<string, string> = { image: 'imagem', doc: 'documento', pdf: 'documento', html: 'web' };
const FORA = new Set(['node_modules', 'dist', '__pycache__']);

export const capasDe = (projeto: string, deliverables: DeliverableItem[]): string[] =>
  deliverables
    .filter((d) => d.projectId === projeto && d.kind === 'image')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6)
    .map((d) => d.path);

export function retrato(op: {
  projeto: Project;
  porte: number;
  territorio: string;
  sessions: SessionRecord[];
  tasks: TaskItem[];
  memoryFacts: MemoryFact[];
  deliverables: DeliverableItem[];
  environment?: EnvironmentSnapshot;
  pasta?: ItemDePasta[] | null;
  semArquivos?: string;
  capas?: Record<string, string>;
  agora?: number;
}): Retrato {
  const { projeto: p, capas = {} } = op;
  const agora = op.agora ?? Date.now();
  const at = local(new Date(agora).toISOString());
  const meu = <T extends { projectId?: string | null }>(l: T[]): T[] => l.filter((x) => x.projectId === p.id);
  const novo = (a = '', b = ''): number => b.localeCompare(a);
  const sessions = meu(op.sessions)
    // a mesma regra da aba Conversas da biblioteca de sessões
    .filter((s) => (s.memoryKind ?? (s.archived ? 'archive' : s.child ? 'execution' : 'work')) === 'work')
    .sort((a, b) => novo(a.updatedAt, b.updatedAt));
  const tarefas = meu(op.tasks);
  const hoje = Date.parse(at.slice(0, 10) + 'T12:00:00Z');
  const dias = (iso: string): number =>
    Math.round((hoje - Date.parse(iso.slice(0, 10) + 'T12:00:00Z')) / DIA);
  const harness: Record<string, number> = {};
  const days = Array<number>(90).fill(0);
  for (const s of sessions) {
    harness[s.tool] = (harness[s.tool] ?? 0) + 1;
    const d = dias(local(s.updatedAt));
    if (d >= 0 && d < 90) days[d]!++;
  }
  const deliver = meu(op.deliverables)
    .sort((a, b) => novo(a.updatedAt, b.updatedAt))
    .map((d) => ({
      name: d.title,
      path: d.path,
      kind: TIPO[d.kind] ?? d.kind,
      at: local(d.updatedAt),
      ...(capas[d.path] ? { thumb: capas[d.path] } : {}),
    }));
  const files = (op.pasta ?? [])
    .filter((f) => !FORA.has(f.name))
    .map((f) => ({
      name: f.name,
      path: f.path,
      dir: f.isDirectory,
      n: f.items ?? 0,
      at: local(f.modifiedAt),
    }));
  const procs = meu(op.environment?.processes ?? [])
    .sort((a, b) => b.rssMiB - a.rssMiB)
    .map((x) => ({ name: x.name, pid: x.pid, ports: x.ports, mem: x.rssMiB, cpu: x.cpuPercent }));
  const trees = meu(op.environment?.worktrees ?? []).map((w) => ({
    branch: w.branch,
    name: w.path.split('/').at(-1) ?? w.path,
    main: !!(w as { main?: boolean }).main,
    orphan: w.orphan,
  }));
  const memory = meu(op.memoryFacts)
    .sort((a, b) => novo(a.validFrom, b.validFrom))
    .map((f) => ({
      kind: f.kind === 'commit' ? ('commit' as const) : ('registro' as const),
      title: f.title,
      at: local(f.validFrom),
    }));
  const abertas = tarefas.filter((t) => t.status !== 'completed').length;
  return {
    slug: p.id,
    name: p.name,
    subtitle: op.territorio,
    at,
    porte: op.porte,
    tags: p.tags,
    total: {
      sessions: sessions.length,
      deliver: deliver.length,
      files: op.pasta?.length ?? 0,
      env: procs.length + trees.length,
      memory: memory.length,
      tasks: abertas,
      done: tarefas.length - abertas,
    },
    harness,
    tools: sessions.map((s) => s.tool),
    ages: sessions.map((s) =>
      local(s.updatedAt) ? Math.max(0, (agora - Date.parse(s.updatedAt)) / DIA) : SEM_DATA,
    ),
    days,
    sessions: sessions.map((s) => ({
      uid: s.uid,
      tool: s.tool,
      title: s.title,
      summary: s.summary?.sentence ?? '',
      at: local(s.updatedAt),
      model: s.model ?? '',
    })),
    deliver,
    files,
    semArquivos: files.length ? '' : (op.semArquivos ?? 'Nenhum arquivo nesta pasta'),
    procs,
    trees,
    disk: { free_gb: op.environment?.diskFreeGiB ?? 0, total_gb: op.environment?.diskTotalGiB ?? 0 },
    tasks: tarefas.map((t) => ({ id: t.id, title: t.title, status: t.status })),
    memory,
    mkinds: memory.map((m) => m.kind),
  };
}
/** Muda quando algum quadro precisa ser redesenhado. */
export const assinatura = (r: Retrato): string =>
  JSON.stringify({ ...r, at: r.at.slice(0, 10) }, (k, v) =>
    k === 'thumb' ? 1 : k === 'ages' ? undefined : v,
  );
