import { isWorkConversation } from '@bordo/domain';
import type { Project } from '@bordo/domain';
import { field, fold, stamp, Filter, useSaved } from './LibraryTools';
import React, { useMemo, useState } from 'react';
import { ActivityFeedGroup, type ActivityEvent } from '@/components/monitor/activity-feed';
import { InlineConfirmButton } from '@/components/ui/inline-confirm-button';
import { Pin } from 'lucide-react';
import { ActivityStrip14d, Badge, Button, EmptyState, EntityRow, Frame, PillFilter } from '@bordo/ui';
import { CalendarHeatmap120d, ProjectPortfolioCard } from './VisualWidgets';
import { useBordoStore } from '../../store/useBordoStore';
import { invokeNative, openQuickLook, revealInFinder } from '../../bridge/client';

export function ProjectsView() {
  const { dataset, navigate, toggleProjectPin } = useBordoStore();
  const [sourceFilter, setSourceFilter] = useState<'all' | 'mac' | 'api' | 'hybrid'>('all');
  const [q, setQ] = useState('');

  const [order, sort] = useSaved('projects:order', 'time');
  const [layout, setLayout] = useSaved('projects:layout', 'portfolio');
  const [tool, choose] = useState('');
  const [category, byCategory] = useState('');
  const [status, setStatus] = useState('');
  const [cap, more] = useState(65);
  const stats = useMemo(() => {
    const map = new Map<string, { n: number; tools: Set<string> }>();
    for (const s of dataset.sessions.filter(isWorkConversation)) {
      const entry = map.get(s.projectId) ?? { n: 0, tools: new Set<string>() };
      entry.n++;
      entry.tools.add(s.tool);
      map.set(s.projectId, entry);
    }
    return map;
  }, [dataset.sessions]);
  const count = (id: string) => stats.get(id)?.n ?? 0;
  const totalRssMiB = useMemo(
    () =>
      dataset.environment.processes
        .filter((pr) => pr.state === 'active')
        .reduce((s, pr) => s + (pr.rssMiB || 0), 0),
    [dataset.environment.processes],
  );
  const categories = [...new Set(dataset.projects.map((p) => p.category || 'Sem categoria'))].sort();
  const scores = new Map<string, number>();
  for (const a of dataset.attention)
    if (!a.resolved) scores.set(a.projectId, (scores.get(a.projectId) ?? 0) + 1);
  const [kind,setKind]=useState("");
  const [separate, setSeparate] = useSaved('projects:separateAliases',false);
  const matches = useMemo(() => {
    return dataset.projects
      .filter(
        (p: ApiProject) =>
          (kind==='*' || (kind ? p.projectKind===kind : q.trim() || !p.portfolioHidden)) &&
          (sourceFilter === 'all' ||
            p.source === sourceFilter ||
            (sourceFilter === 'hybrid' && !!p.apiId && p.source === 'mac')) &&
          (!tool || stats.get(p.id)?.tools.has(tool)) &&
          (!category || (p.category || 'Sem categoria') === category) &&
          (!status || (status === 'pinned' && p.pinned) || status === p.status) &&
          (!q || fold([p.name, ...(p.aliases ?? []), p.root, p.nextStep, p.context, ...p.tags].join(' ')).includes(fold(q))),
      )
      .sort((a, b) =>
        order === 'name'
          ? a.name.localeCompare(b.name, 'pt-BR')
          : order === 'count'
            ? count(b.id) - count(a.id)
            : order === 'attention'
              ? (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0)
              : order === 'category'
                ? (a.category || 'Sem categoria').localeCompare(b.category || 'Sem categoria', 'pt-BR')
                : Number(!!b.pinned) - Number(!!a.pinned) ||
                  b.lastActivityAt.localeCompare(a.lastActivityAt),
      );
  }, [dataset, sourceFilter, q, order, status, tool, category, stats,kind]);

  const seen = new Set<string>();
  const filtered = separate ? matches : matches.filter(p=>{
    const key=p.familyId ?? p.id;
    if(seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const related = (p: Project) => p.familyId && !separate && matches.find(q=>q.id!==p.id && q.familyId===p.familyId);
  const sibling = (p: Project) => {
    const other=related(p);
    return other ? <button type="button" className="px-2 py-1.5 text-xs text-ink-quiet hover:text-moss text-left truncate max-w-full"
      title="Mesmo nome normalizado na pasta do Mac e na API. Os registros continuam independentes."
      onClick={()=>navigate('project',{projectId:other.id})}>Cadastro relacionado · {other.name} ↗</button> : null;
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-editorial text-[30px] text-ink m-0">Projetos</h1>
          <p className="text-[13.5px] text-ink-quiet mt-1 mb-0">
            Atividade dos últimos 14 dias nas pastas do Mac e na API do Bordo.
          </p>
        </div>
        <Filter label="Tipo de projeto" value={kind} set={setKind} options={[
          ['','Portfólio'],['*','Todo o acervo'],
          ...[...new Set(dataset.projects.map(p=>p.projectKind).filter((k):k is string=>!!k))].sort().map((k):[string,string]=>[k,k+' · '+dataset.projects.filter(p=>p.projectKind===k).length])
        ]}/>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Projeto, tag, pasta ou contexto…"
          className="rounded-[5px] border border-line-input bg-card px-3 py-1.5 text-[13px] w-56"
        />
        <ProjectEditor />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ['all', 'Todos'],
            ['hybrid', 'Mac + API'],
            ['mac', 'Pastas do Mac'],
            ['api', 'API · Bordo'],
          ] as const
        ).map(([k, lbl]) => (
          <PillFilter key={k} active={sourceFilter === k} onClick={() => setSourceFilter(k)}>
            {lbl}
          </PillFilter>
        ))}
        <Filter
          label="Harness"
          value={tool}
          set={choose}
          options={['', 'Hermes', 'Antigravity', 'Claude', 'Codex'].map((t) => [
            t,
            t || 'Todos os harnesses',
          ])}
        />
        <Filter
          label="Categoria"
          value={category}
          set={byCategory}
          options={['', ...categories].map((t) => [t, t || 'Todas as categorias'])}
        />
        <Filter
          label="Estado"
          value={status}
          set={setStatus}
          options={[
            ['', 'Todos os estados'],
            ['pinned', 'Só fixados'],
            ['active', 'Ativos'],
            ['paused', 'Pausados'],
            ['done', 'Concluídos'],
            ['archived', 'Arquivados'],
          ]}
        />
        <Filter
          label="Ordenar projetos"
          value={order}
          set={sort}
          options={[
            ['time', 'Fixados e recentes'],
            ['attention', 'Por atenção'],
            ['count', 'Mais sessões'],
            ['category', 'Por categoria'],
            ['name', 'A → Z'],
          ]}
        />
      </div>

      <Frame
        title="Projetos"
        count={filtered.length}
        action={
          <div className="flex gap-1">
            {matches.some(p=>p.familyId) && <Button size="sm" variant="ghost" onClick={()=>setSeparate(!separate)}>
              {separate ? 'Agrupar nomes equivalentes' : 'Separar cadastros'}
            </Button>}
            <PillFilter active={layout === 'portfolio'} onClick={() => setLayout('portfolio')}>
              Portfólio
            </PillFilter>
            <PillFilter active={layout === 'list'} onClick={() => setLayout('list')}>
              Lista
            </PillFilter>
          </div>
        }
      >
        {!filtered.length && (
          <EmptyState
            title="Nenhum projeto encontrado"
            description="Tente outra busca ou ajuste os filtros."
          />
        )}
        {layout === 'portfolio' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filtered.slice(0, cap).map((p) => (
              <div className="min-w-0" key={p.id}>
              <ProjectPortfolioCard
                key={p.id}
                project={p}
                sessions={dataset.sessions.filter((s) => s.projectId === p.id && isWorkConversation(s))}
                tasks={dataset.tasks.filter((t) => t.projectId === p.id)}
                rssMiB={dataset.environment.processes
                  .filter((pr) => pr.state === 'active' && pr.projectId === p.id)
                  .reduce((sum, pr) => sum + (pr.rssMiB || 0), 0)}
                totalRssMiB={totalRssMiB}
                worktrees={dataset.environment.worktrees.filter((w) => w.projectId === p.id).length}
                latestFact={dataset.memoryFacts.find((f) => f.projectId === p.id)?.title}
                onOpen={() => navigate('project', { projectId: p.id })}
                onTogglePin={() => toggleProjectPin(p.id)}
              />
              {sibling(p)}</div>
            ))}
          </div>
        ) : (
          filtered.slice(0, cap).map((p, i) => (
            <React.Fragment key={p.id}>
              {order === 'category' && (i === 0 || filtered[i - 1]?.category !== p.category) && (
                <h3 className="text-xs font-semibold text-moss mt-4">
                  {p.category || 'Sem categoria'}
                </h3>
              )}
              <EntityRow
                key={p.id}
                onClick={() => navigate('project', { projectId: p.id })}
                title={
                  <span className="inline-flex items-center gap-2">
                    {p.pinned && <Pin className="w-3.5 h-3.5 text-terracotta" />}
                    <span className="font-editorial text-[16px]">{p.name}</span>
                    <Badge tone={p.status === 'active' ? 'moss' : 'warn'}>
                      {{ active: 'Ativo', paused: 'Pausado', done: 'Concluído', archived: 'Arquivado' }[
                        p.status
                      ] ?? p.status}
                    </Badge>
                  </span>
                }
                meta={[
                  count(p.id) === 1 ? '1 sessão' : count(p.id) + ' sessões',
                  [...(stats.get(p.id)?.tools ?? [])].join(' · '),
                  p.nextStep || p.root,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                actions={
                  <Button size="sm" variant="ghost" onClick={() => toggleProjectPin(p.id)}>
                    {p.pinned ? 'Desafixar' : 'Fixar'}
                  </Button>
                }
                right={
                  <div className="flex items-center gap-3">
                    <ActivityStrip14d values={p.activity14d} />
                    <span className="text-[11.5px] text-muted">
                      {Date.parse(p.lastActivityAt) < 10000
                        ? 'Sem atividade registrada'
                        : stamp(p.lastActivityAt).split(' de ').slice(0, 2).join(' ')}
                    </span>
                  </div>
                }
              />
              {sibling(p)}
            </React.Fragment>
          ))
        )}
        {filtered.length > cap && (
          <Button className="w-full" onClick={() => more(cap + 65)}>
            Mostrar mais · {filtered.length - cap} restantes
          </Button>
        )}
      </Frame>
    </div>
  );
}

export { SessionsView } from './SessionLibrary';
export { DeliverablesView } from './Deliverables';
export function DiaryView() {
  const { dataset, navigate } = useBordoStore();
  const [q, search] = useState('');
  const [mode, set] = useState('');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [cap, more] = useState(14);
  const days = useMemo(() => {
    const byDate = new Map(
      dataset.diary.map((d) => [d.date, { ...d, events: [] as typeof dataset.memoryFacts }]),
    );
    for (const event of dataset.memoryFacts) {
      if (event.kind !== 'event') continue;
      const date = event.validFrom.slice(0, 10);
      if (!byDate.has(date))
        byDate.set(date, {
          date,
          summary: '',
          commits: [],
          decisions: [],
          sessionCountByProject: [],
          events: [],
        });
      byDate.get(date)!.events.push(event);
    }
    return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
  }, [dataset.diary, dataset.memoryFacts]);
  const rows = days.filter(
    (day) =>
      (!selectedDate || day.date === selectedDate) &&
      (!mode ||
        (mode === 'file' && day.diaryFile) ||
        (mode === 'events' && day.events.length) ||
        (mode === 'commits' && day.commits.length) ||
        (mode === 'decisions' && day.decisions.length) ||
        (mode === 'sessions' && day.sessionCountByProject.length)) &&
      (!q || fold(JSON.stringify(day)).includes(fold(q))),
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-editorial text-[30px] text-ink m-0">Diário</h1>
        <p className="text-[13.5px] text-ink-quiet mt-1 mb-0">
          Consulte sessões, decisões, commits e registros do Bordo por dia.
        </p>
      </div>

      <CalendarHeatmap120d
        sessions={dataset.sessions.filter(isWorkConversation)}
        facts={dataset.memoryFacts}
        selectedDate={selectedDate}
        onSelectDate={setSelectedDate}
      />

      <div className="flex flex-wrap gap-2">
        <input
          className={field}
          type="search"
          aria-label="Buscar no diário"
          placeholder="Projeto, data ou texto…"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <Filter
          label="Mostrar dias com"
          value={mode}
          set={set}
          options={[
            ['', 'Todos os dias'],
            ['file', 'Arquivos do diário'],
            ['events', 'Registros da API'],
            ['sessions', 'Sessões'],
            ['commits', 'Commits'],
            ['decisions', 'Decisões'],
          ]}
        />
      </div>
      {!rows.length && (
        <EmptyState title="Sem registros" description="Ajuste os filtros ou atualize o índice local." />
      )}
      {rows.slice(0, cap).map((day, idx) => (
        <Frame
          key={day.date}
          title={new Date(day.date + 'T12:00:00').toLocaleDateString('pt-BR', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
          action={
            day.diaryFile && (
              <>
                <Button size="sm" onClick={() => openQuickLook(day.diaryFile!)}>
                  Ler diário
                </Button>
                <Button variant="ghost" size="sm" onClick={() => revealInFinder(day.diaryFile!)}>
                  Finder
                </Button>
              </>
            )
          }
          subtitle={day.diaryFile ? `Arquivo: ${day.diaryFile}` : undefined}
          variant={idx === 0 ? 'primary' : 'sunk'}
        >
          <p className="font-editorial text-[16px] text-ink-soft mb-3">{/^(Registros consolidados|Movimentações registradas) (de|em) /.test(day.summary)?'':day.summary}</p>
          <div className="flex flex-wrap gap-1.5">
            {day.sessionCountByProject.map((p) => (
              <Button
                key={p.projectId}
                size="sm"
                onClick={() => navigate('project', { projectId: p.projectId, tab: 'sessions' })}
              >
                {p.projectName} · {p.count}
              </Button>
            ))}
          </div>
          {!!day.events.length && (
            <details className="my-3 text-[13px]" open={mode === 'events' || !!q}>
              <summary className="cursor-pointer">Registros do Bordo · {day.events.length}</summary>
              {day.events.map((ev) => (
                <article className="py-2 border-b border-line-soft break-words" key={ev.id}>
                  <div className="text-xs text-ink-quiet">
                    {dataset.projects.find((p) => p.id === ev.projectId)?.name} · {stamp(ev.validFrom)}
                  </div>
                  <p className="whitespace-pre-wrap">{ev.detail || ev.title}</p>
                </article>
              ))}
            </details>
          )}
          {day.decisions.length > 0 && (
            <div className="mb-3 space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-terracotta">
                Decisões registradas
              </div>
              {day.decisions.map((d) => (
                <EntityRow
                  key={d.id}
                  title={d.title}
                  right={<Badge tone="terracotta">{d.projectName}</Badge>}
                  onClick={() => navigate('memory', { projectId: d.projectId })}
                />
              ))}
            </div>
          )}
          {day.commits.length > 0 && (
            <div className="mt-2">
              <ActivityFeedGroup
                label="Commits observados"
                events={day.commits.map(
                  (c): ActivityEvent => ({
                    id: c.hash,
                    status: 'success',
                    agent: c.projectName,
                    action: c.message,
                    target: c.hash,
                    time: day.date,
                  }),
                )}
              />
            </div>
          )}
        </Frame>
      ))}
      {rows.length > cap && (
        <Button onClick={() => more(cap + 14)}>Carregar mais · {rows.length - cap} dias</Button>
      )}
    </div>
  );
}

export type ApiProject = Project & {
  apiId?: string;
  roots?: string[];
  apiFields?: Partial<Record<'name' | 'description' | 'category' | 'subtitle', string>> & {
    tags?: string[];
  };
};
export async function writeApi(action: string, id?: string, input: Record<string, unknown> = {}) {
  const res = await invokeNative<{ ok: boolean; error?: string }>(
    'bordoApi',
    { action, id, input },
    25000,
  );
  if (!res?.ok) {
    useBordoStore.getState().notify(res?.error || 'A API do Bordo não confirmou a alteração.');
    return false;
  }
  useBordoStore.getState().notify('Salvo na API do Bordo.');
  void useBordoStore.getState().triggerRefreshIndex();
  return true;
}
export function ProjectEditor({ project: p }: { project?: ApiProject }) {
  const [editing, set] = useState(false);
  const [busy, wait] = useState(false);
  const [confirm, ask] = useState(false);
  const [error, report] = useState('');
  if (p && !p.apiId) return null;
  const values = p?.apiFields;
  const properties = {
    name: values?.name ?? p?.name ?? '',
    subtitle: values?.subtitle ?? '',
    category: values?.category ?? '',
    tags: (values?.tags ?? []).join(', '),
    description: values?.description ?? '',
  };
  const labels = {
    name: 'Nome',
    subtitle: 'Subtítulo',
    category: 'Categoria',
    tags: 'Tags separadas por vírgula',
    description: 'Descrição',
  };
  const archive = p?.status !== 'archived';
  const save = async (data?: FormData) => {
    if (busy) return;
    const input: Record<string, unknown> = {};
    for (const [key, v] of data?.entries() ?? []) {
      const value = String(v).trim();
      if (p && properties[key as keyof typeof properties] === value) continue;
      if (key === 'name' && !value) return report('Informe um nome.');
      input[key] =
        key === 'tags'
          ? value
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean)
          : value || null;
    }
    if (data && p && !Object.keys(input).length) {
      set(false);
      return;
    }
    wait(true);
    report('');
    const ok = await writeApi(
      !data ? (archive ? 'archiveProject' : 'unarchiveProject') : p ? 'updateProject' : 'createProject',
      p?.apiId,
      input,
    );
    wait(false);
    if (ok) {
      set(false);
      ask(false);
    } else report('Não foi possível confirmar. Confira a conexão com o Bordo.');
  };
  return editing ? (
    <Frame title={p ? 'Editar projeto na API' : 'Novo projeto na API'} className="w-full">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save(new FormData(e.currentTarget));
        }}
      >
        <div
          className="grid gap-2"
          style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,200px),1fr))' }}
        >
          {Object.entries(properties).map(([k, v]) => (
            <label key={k} className="grid gap-1 text-xs text-ink-quiet">
              {labels[k as keyof typeof labels]}
              {k === 'description' ? (
                <textarea className={field} name={k} defaultValue={v} />
              ) : (
                <input
                  className={field}
                  name={k}
                  defaultValue={v}
                  required={k === 'name'}
                  maxLength={k === 'subtitle' ? 200 : undefined}
                />
              )}
            </label>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="flex gap-2 flex-wrap">
          <Button type="submit" variant="primary" size="sm" disabled={busy}>
            Salvar
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => {
              set(false);
              ask(false);
            }}
          >
            Cancelar
          </Button>
          {p && (
            <InlineConfirmButton
              idleLabel={archive ? 'Arquivar' : 'Desarquivar'}
              confirmLabel={archive ? 'Confirmar arquivamento?' : 'Confirmar desarquivamento?'}
              disabled={busy}
              onConfirm={() => void save()}
            />
          )}
        </div>
      </form>
    </Frame>
  ) : (
    <Button size="sm" onClick={() => set(true)}>
      {p ? 'Editar projeto' : '+ Novo projeto'}
    </Button>
  );
}
