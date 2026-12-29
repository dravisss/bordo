/** Estado do Atlas na URL (`/atlas#entity=…&view=list`): deep links compartilháveis, sem router novo. */

export type AtlasView = 'map' | 'vilas' | 'topo' | 'list' | 'lanes';
export type Lens = 'eco' | 'work' | 'theme' | 'hist';
export type Shortcut = 'late' | 'doing' | 'stalled' | 'new';

export const VIEWS: readonly AtlasView[] = ['map', 'vilas', 'topo', 'list', 'lanes'];
export const LENSES: readonly Lens[] = ['eco', 'work', 'theme', 'hist'];
export const SHORTCUTS: readonly Shortcut[] = ['late', 'doing', 'stalled', 'new'];

export interface AtlasState {
  view: AtlasView;
  lens: Lens;
  /** Projeto ou tarefa selecionado. */
  entity: string | null;
  /** Relação derivada/declarada selecionada (id da aresta). */
  edge: string | null;
  /** Tag da constelação em foco (`_loose` = Soltas). */
  focus: string | null;
  status: 'all' | 'active' | 'paused' | 'completed';
  shortcut: Shortcut | null;
  tag: string;
  /** Dia (`YYYY-MM-DD`) do estado histórico; `null` = hoje. */
  at: string | null;
  /** Índice da janela de mudança (14 dias, 1 mês, 3 meses). */
  win: number;
}

export const INITIAL: AtlasState = {
  view: 'map',
  lens: 'eco',
  entity: null,
  edge: null,
  focus: null,
  status: 'all',
  shortcut: null,
  tag: '',
  at: null,
  win: 0,
};

const STATUSES = ['all', 'active', 'paused', 'completed'] as const;

export function parseHash(hash: string): AtlasState {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const pick = <T extends string>(v: string | null, allowed: readonly T[], fallback: T): T =>
    v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  return {
    view: pick(p.get('view'), VIEWS, INITIAL.view),
    lens: pick(p.get('lens'), LENSES, INITIAL.lens),
    entity: p.get('entity') || null,
    edge: p.get('relation') || null,
    focus: p.get('constellation') || null,
    status: pick(p.get('status'), STATUSES, 'all'),
    shortcut: pick<Shortcut | ''>(p.get('show'), [...SHORTCUTS, ''], '') || null,
    tag: p.get('tag') ?? '',
    at: /^\d{4}-\d{2}-\d{2}$/.test(p.get('at') ?? '') ? p.get('at') : null,
    win: [0, 1, 2].includes(Number(p.get('win'))) ? Number(p.get('win')) : 0,
  };
}

/** Só grava o que difere do padrão, para a URL ficar curta. */
export function toHash(s: AtlasState): string {
  const p = new URLSearchParams();
  if (s.view !== INITIAL.view) p.set('view', s.view);
  if (s.lens !== INITIAL.lens) p.set('lens', s.lens);
  if (s.entity) p.set('entity', s.entity);
  if (s.edge) p.set('relation', s.edge);
  if (s.focus) p.set('constellation', s.focus);
  if (s.status !== 'all') p.set('status', s.status);
  if (s.shortcut) p.set('show', s.shortcut);
  if (s.tag) p.set('tag', s.tag);
  if (s.at) p.set('at', s.at);
  if (s.win) p.set('win', String(s.win));
  const out = p.toString();
  return out ? `#${out}` : '';
}
