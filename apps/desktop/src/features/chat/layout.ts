import type { SidebarConfig } from '../../bridge/client';

type Args = Record<string, unknown>;
const labels: Record<string, string> = {
  pinned: 'Fixados',
  work: 'Trabalho',
  agents: 'Agentes',
  archive: 'Acervo',
  system: 'Sistema',
  now: 'Agora',
  projects: 'Projetos',
  atlas: 'Atlas',
  attention: 'Atenção',
  chat: 'Chat',
  sessions: 'Sessões',
  resume: 'Retomar',
  skills: 'Skills',
  deliverables: 'Entregas',
  diary: 'Diário',
  memory: 'Memória',
  notes: 'Notas e Soltas',
  environment: 'Ambiente',
  settings: 'Preferências',
};
export const section = (id: string) => (Object.hasOwn(labels, id) ? labels[id] : id);
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && sameValue(v, (b as Args)[k]))
  );
}
export function planLayout(cfg: SidebarConfig, a: Args) {
  const next = structuredClone(cfg);
  const edits = Array.isArray(a.changes) ? a.changes : [a];
  if (!edits.length || edits.length > 20 || ('changes' in a && Object.keys(a).length !== 1))
    throw Error('Confira a lista de mudanças na lateral.');
  const summary: string[] = [];
  for (const e of edits) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw Error('Mudança de navegação inválida.');
    const { groupId: g, itemId: item, direction, collapsed, panel, open } = e;
    if (panel !== undefined) {
      if (!['left', 'right'].includes(panel) || typeof open !== 'boolean' || Object.keys(e).length !== 2)
        throw Error('Escolha o painel e se ele deve ficar aberto.');
      next[panel === 'left' ? 'leftOpen' : 'rightOpen'] = open;
      summary.push((panel === 'left' ? 'Navegação' : 'Inspetor') + ' · ' + (open ? 'abrir' : 'fechar'));
      continue;
    }
    if (
      !next.groupOrder.includes(g) ||
      Object.keys(e).some((k) => !['groupId', 'itemId', 'direction', 'collapsed'].includes(k))
    )
      throw Error('Seção ou campo indisponível.');
    if (collapsed !== undefined) {
      if (typeof collapsed !== 'boolean' || item !== undefined)
        throw Error('Recolha ou expanda a seção inteira.');
      next.collapsed[g] = collapsed;
      summary.push(section(g) + ' · ' + (collapsed ? 'recolher' : 'expandir'));
    }
    if (direction !== undefined) {
      const order = item === undefined ? next.groupOrder : next.itemOrder[g];
      const from = order?.indexOf(item ?? g) ?? -1,
        to = from + (direction === 'up' ? -1 : 1);
      if (!order || from < 0 || !['up', 'down'].includes(direction) || !order[to])
        throw Error('Essa posição não está disponível.');
      [order[from], order[to]] = [order[to]!, order[from]!];
      summary.push((item ? section(g) + ' · ' : '') + order.map(section).join(' → '));
    } else if (collapsed === undefined) throw Error('Escolha a posição ou o estado da seção.');
  }
  return { next, summary: summary.join('\n') };
}
