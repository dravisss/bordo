import { useMemo, useState } from 'react';
import type { GraphNode, GraphResult } from './types';

import {
  categoryIndex,
  declaredBlockers,
  hasFilters,
  otherReason,
  projectStatus,
  taskState,
} from './model';
import type { Filters, ProjectEntry } from './model';

interface Props {
  graph: GraphResult;
  filters: Filters;
  hits: Set<string> | null;
  entity: string | null;
  focus: string | null;
  names: Map<string, string>;
  onEntity: (id: string) => void;
  onClear: () => void;
  onUniverse: () => void;
}

/** Categoria → projeto → tarefas. Cada registro tem uma só casa, mesmo com várias tags. */
export function AtlasList({
  graph,
  filters,
  hits,
  entity,
  focus,
  names,
  onEntity,
  onClear,
  onUniverse,
}: Props) {
  const [sort, setSort] = useState('activity');
  const [diagnose, setDiagnose] = useState(false);
  const index = useMemo(
    () => categoryIndex(graph, filters, hits, focus),
    [graph, filters, hits, focus],
  );
  const diagnostic = diagnose && !hits;
  const others = graph.nodes.filter((p) => p.type === 'project' && p.group === '~outros');
  const visible = index.categories
    .map((c) => ({
      ...c,
      projects: c.projects
        .filter(({ project }) => !diagnostic || project.group === '~outros')
        .sort((a, b) =>
          sort === 'name'
            ? a.project.title.localeCompare(b.project.title, 'pt-BR')
            : (b.project.signals?.last_activity ?? '').localeCompare(
                a.project.signals?.last_activity ?? '',
              ) || a.project.title.localeCompare(b.project.title, 'pt-BR'),
        ),
    }))
    .filter((c) => c.projects.length);
  const loose = diagnostic ? [] : index.loose;
  const taskButton = (t: GraphNode) => (
    <button
      key={t.id}
      className={`a-index-task${entity === t.id ? ' sel' : ''}`}
      aria-pressed={entity === t.id}
      onClick={() => onEntity(t.id)}
    >
      <span>{t.title}</span>
      <small>
        {taskState(t, graph)}
        {t.due_date ? ` · prazo ${t.due_date.split('-').reverse().join('/')}` : ''}
      </small>
    </button>
  );
  const projectRow = ({ project: p, tasks }: ProjectEntry) => {
    const state = projectStatus(p);
    const selected = p.id === entity || tasks.some((t) => t.id === entity);
    const doing = tasks.filter((t) => t.status === 'doing').length;
    return (
      <details
        key={`${p.id}:${Boolean(hits)}:${selected}`}
        className="a-index-project"
        open={selected || Boolean(hits)}
      >
        <summary>
          <span>{p.title}</span>
          <small>
            {state.label} ·{' '}
            {tasks.length
              ? `${tasks.length} tarefa${tasks.length === 1 ? '' : 's'}${doing ? ` · ${doing} em andamento` : ''}`
              : 'sem tarefa aberta'}
          </small>
        </summary>
        <div className="a-index-context">
          {p.subtitle && <p>{p.subtitle}</p>}
          {diagnostic && <p>{otherReason(p)}</p>}
          {p.constellations.length > 0 && (
            <p>Perspectivas: {p.constellations.map((t) => names.get(t) ?? t).join(' · ')}</p>
          )}
          {declaredBlockers(graph, p.id).length > 0 && (
            <p>Bloqueado por impedimento declarado. Veja a ficha.</p>
          )}
          <button className="a-link" aria-pressed={p.id === entity} onClick={() => onEntity(p.id)}>
            Ver ficha e relações
          </button>
        </div>
        {tasks
          .sort(
            (a, b) =>
              Number(b.status === 'doing') - Number(a.status === 'doing') ||
              a.title.localeCompare(b.title, 'pt-BR'),
          )
          .map(taskButton)}
        {!tasks.length && (
          <p className="a-none">
            Sem tarefa aberta registrada. O estado do projeto permanece {state.label}.
          </p>
        )}
      </details>
    );
  };
  return (
    <div className="atlas-list">
      <div className="a-index-tools">
        <label>
          Ordenar{' '}
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="activity">Última atividade</option>
            <option value="name">Nome</option>
          </select>
        </label>
        <button
          className="a-textbtn"
          aria-pressed={diagnose}
          onClick={() => {
            if (!diagnose) onUniverse();
            setDiagnose((v) => !v);
          }}
        >
          {diagnose ? 'Ver todo o índice' : `Diagnosticar Outros (${others.length})`}
        </button>
      </div>
      {focus && (
        <p className="a-index-note">
          Perspectiva:{' '}
          {names.get(focus) ?? graph.groups.find((g) => g.key === focus)?.name ?? 'Soltas'}.{' '}
          <button className="a-inline" onClick={onUniverse}>
            Ver todas as categorias
          </button>
        </p>
      )}
      {diagnostic && (
        <p className="a-index-note">
          “Outros” reúne sobras do agrupamento espacial. {others.filter((p) => p.category).length}{' '}
          de {others.length} já têm categoria. Revise o contexto de cada projeto antes de mudar sua
          classificação.
        </p>
      )}
      {visible.map((c) => (
        <section key={c.name} className="a-index-category" aria-label={`Categoria ${c.name}`}>
          <h2>
            {c.name}
            <small>
              {c.projects.length} projeto{c.projects.length === 1 ? '' : 's'}
            </small>
          </h2>
          {c.projects.map(projectRow)}
        </section>
      ))}
      {loose.length > 0 && (
        <section className="a-index-category" aria-label="Tarefas soltas">
          <h2>
            Soltas <small>{loose.length} tarefas</small>
          </h2>
          <p className="a-index-note">Tarefas sem projeto: uma forma legítima de capturar.</p>
          {loose.map(taskButton)}
        </section>
      )}
      {!visible.length && !loose.length && (
        <p className="a-empty">
          Nenhum item neste recorte.{' '}
          {hasFilters(filters) && (
            <button className="a-inline" onClick={onClear}>
              Limpar filtros
            </button>
          )}{' '}
          {focus && (
            <button className="a-inline" onClick={onUniverse}>
              Sair da perspectiva
            </button>
          )}
        </p>
      )}
    </div>
  );
}
