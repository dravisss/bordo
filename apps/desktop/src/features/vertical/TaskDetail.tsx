import {observeRelations,focusAtlas, isAtlasHistorical} from '@bordo/atlas';
import React, { useEffect, useState } from 'react';
import { Archive, Plus, X } from 'lucide-react';
import { Badge, Button, Frame } from '@bordo/ui';
import { renderSafeMarkdown } from '@bordo/agent-ui';
import { invokeNative } from '../../bridge/client';
import { useBordoStore } from '../../store/useBordoStore';
import { field, localDate, stamp } from '../core/LibraryTools';
import type { ApiProject } from '../core/ProjectsSessionsDeliverablesDiary';

type Task = {
  id: string;
  title: string;
  description: string | null;
  project_id: string | null;
  created_at: string;
  updated_at: string;
  due_date: string | null;
  completed_at: string | null;
  archived_at: string | null;
  status: 'open' | 'doing' | 'completed';
  metadata: Record<string, unknown>;
};
type Entry = {
  id: string;
  task_id: string;
  text: string;
  type: string;
  created_at: string;
  origin?: string;
  agent?: string;
};
type Page<T> = { items: T[]; next_cursor?: string | null };
const labels: Record<string, string> = {
  'task.created': 'Tarefa criada',
  'task.updated': 'Tarefa atualizada',
  'task.moved': 'Projeto alterado',
  'task.completed': 'Tarefa concluída',
  'task.reopened': 'Tarefa reaberta',
  'task.archived': 'Tarefa arquivada',
  'task.unarchived': 'Tarefa restaurada',
  'log.created': 'Registro',
  'capture.received': 'Captura',
};
const statuses = { open: 'Aberta', doing: 'Em andamento', completed: 'Concluída' };
const next = { open: 'Começar', doing: 'Concluir', completed: 'Reabrir' };
const formatDay = (day: string) => localDate(day + 'T12:00:00');
export const openTask = (id: string) =>
  window.dispatchEvent(new CustomEvent('bordo:task', { detail: id }));

async function request<T>(action: string, id?: string, input: Record<string, unknown> = {}) {
  const res = await invokeNative<{ ok: boolean; result?: T; error?: string }>(
    'bordoApi',
    { action, id, input },
    25000,
  );
  if (!res?.ok || !res.result)
    throw new Error(res?.error || 'A API não respondeu. Confira a conexão e tente novamente.');
  return res.result;
}

function usePage<T>(action: string, id?: string) {
  const [page, set] = useState<Page<T>>({ items: [] });
  const [busy, wait] = useState(true);
  const [error, report] = useState('');
  const [revision, reload] = useState(0);
  const [cursor, more] = useState<string>();
  useEffect(() => {
    let live = true;
    wait(true);
    report('');
    void request<Page<T>>(action, id, { cursor })
      .then((r) => {
        if (live) set((prev) => ({ ...r, items: cursor ? [...prev.items, ...r.items] : r.items }));
      })
      .catch((e) => {
        if (live) report(e.message);
      })
      .finally(() => {
        if (live) wait(false);
      });
    return () => {
      live = false;
    };
  }, [action, id, cursor, revision]);
  return {
    items: page.items,
    controls: busy ? (
      <p role="status">Carregando…</p>
    ) : error ? (
      <div role="alert">
        {error}{' '}
        <Button size="sm" onClick={() => reload((n) => n + 1)}>
          Tentar novamente
        </Button>
      </div>
    ) : page.next_cursor ? (
      <Button size="sm" onClick={() => more(page.next_cursor!)}>
        Carregar mais
      </Button>
    ) : null,
  };
}
function Archived({ projectId }: { projectId?: string }) {
  const { items, controls } = usePage<Task>('taskArchive', projectId);
  const rows = items.filter((t) => t.archived_at && (!projectId || t.project_id === projectId));
  return (
    <div className="my-2 space-y-2">
      {!rows.length && items.length > 0 && controls && (
        <p className="text-ink-quiet">
          Nenhuma arquivada entre as {items.length} tarefas conferidas.
        </p>
      )}
      {rows.map((t) => (
        <button
          key={t.id}
          type="button"
          className="block w-full cursor-pointer text-left hover:underline break-words"
          onClick={() => openTask(t.id)}
        >
          {t.title}{' '}
          <small className="text-ink-quiet">Arquivada em {localDate(t.archived_at!)}</small>
        </button>
      ))}
      {!rows.length && !controls && <p>Nenhuma tarefa arquivada.</p>}
      {controls}
    </div>
  );
}
export function TaskArchive({ projectId }: { projectId?: string }) {
  const [opened, toggle] = useState(false);
  const [version, refresh] = useState(0);
  useEffect(() => {
    if (!opened) return;
    const reload = () => refresh((v) => v + 1);
    window.addEventListener('bordo:archive-changed', reload);
    return () => window.removeEventListener('bordo:archive-changed', reload);
  }, [opened]);
  return (
    <div className="pt-2 text-[13px]">
      <Button size="sm" variant="ghost" aria-expanded={opened} onClick={() => toggle(!opened)}>
        <Archive size={14} />
        {opened ? 'Ocultar arquivadas' : 'Tarefas arquivadas'}
      </Button>
      {opened && <Archived key={version + '-' + projectId} projectId={projectId} />}
    </div>
  );
}

function History({ task }: { task: Task }) {
  const { items, controls } = usePage<Entry>('taskJournal', task.id);
  const rows = items.filter((e) => e.task_id === task.id);
  return (
    <Frame title="Histórico" count={rows.length} className="text-[13px]">
      {rows.map((e, i) => (
        <React.Fragment key={e.id}>
          {(i === 0 || localDate(e.created_at) !== localDate(rows[i - 1]!.created_at)) && (
            <h3 className="mt-3 text-ink-quiet text-xs font-medium">{localDate(e.created_at)}</h3>
          )}
          <div className="flex gap-3 py-2 border-b border-line-soft">
            <time className="text-ink-quiet tabular-nums" dateTime={e.created_at}>
              {new Date(e.created_at).toLocaleTimeString('pt-BR', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </time>
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <strong>{labels[e.type] || e.type}</strong>
              {(e.agent || e.origin) && (
                <span className="text-ink-quiet"> · via {e.agent || e.origin}</span>
              )}
              {e.text && e.text !== task.title && <p className="whitespace-pre-wrap">{e.text}</p>}
            </div>
          </div>
        </React.Fragment>
      ))}
      {!rows.length && !controls && <p>Ainda não há registros desta tarefa.</p>}
      {controls}
    </Frame>
  );
}

type Row = { key: string; value: string; json: boolean };
const stringify = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
export function metadataPatch(original: Task['metadata'], rows: Row[]) {
  const values = new Map<string, unknown>();
  for (const row of rows) {
    const key = row.key.trim();
    if (!key && !row.value) continue;
    if (!key || ['__proto__', 'prototype', 'constructor'].includes(key))
      throw Error('Use um nome válido para cada detalhe.');
    if (values.has(key))
      throw Error('Há dois detalhes com o nome “' + key + '”. Escolha nomes diferentes.');
    let value: unknown = row.value;
    if (row.json) {
      try {
        value = JSON.parse(row.value);
      } catch {
        throw Error('Confira o JSON de “' + key + '”.');
      }
      if (value === null) throw Error('Para excluir um detalhe, use o botão de remover.');
    }
    values.set(key, value);
  }
  const patch: Record<string, unknown> = Object.create(null);
  for (const k of Object.keys(original)) if (!values.has(k)) patch[k] = null;
  for (const [k, v] of values) if (JSON.stringify(original[k]) !== JSON.stringify(v)) patch[k] = v;
  if (JSON.stringify(Object.fromEntries(values)).length > 16384)
    throw Error('Os detalhes ultrapassam o limite de 16 KB.');
  return patch;
}
function Editor({
  task,
  projects,
  busy,
  save,
  cancel,
}: {
  task: Task;
  projects: ApiProject[];
  busy: boolean;
  save: (patch: Record<string, unknown>) => void;
  cancel: () => void;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    Object.entries(task.metadata).map(([key, v]) => ({
      key,
      value: stringify(v),
      json: typeof v !== 'string',
    })),
  );
  const [error, report] = useState('');
  const update = (i: number, patch: Partial<Row>) =>
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        const fields = new FormData(e.currentTarget);
        const title = String(fields.get('title') || '').trim();
        if (!title) return report('Dê um título à tarefa.');
        const patch: Record<string, unknown> = {};
        for (const key of ['title', 'description', 'project_id', 'due_date', 'status'] as const) {
          const value = key === 'title' ? title : fields.get(key) || null;
          if (value !== task[key]) patch[key] = value;
        }
        try {
          const metadata = metadataPatch(task.metadata, rows);
          if (Object.keys(metadata).length) patch.metadata = metadata;
        } catch (e) {
          return report((e as Error).message);
        }
        report('');
        if (Object.keys(patch).length) save(patch);
        else cancel();
      }}
    >
      <fieldset disabled={busy} className="space-y-3 min-w-0">
        <label className="block">
          Título
          <input
            name="title"
            className={field + ' w-full block'}
            defaultValue={task.title}
            required
            autoFocus
          />
        </label>
        <label className="block">
          Descrição
          <textarea
            name="description"
            className={field + ' w-full block resize-y'}
            rows={4}
            defaultValue={task.description ?? ''}
          />
        </label>
        <div className="flex gap-3 flex-wrap">
          <label className="min-w-0 grow max-w-full basis-full">
            Projeto
            <select
              className={field + ' w-full block'}
              name="project_id"
              defaultValue={task.project_id ?? ''}
            >
              <option value="">Sem projeto · Soltas</option>
              {task.project_id && !projects.some((p) => p.apiId === task.project_id) && (
                <option value={task.project_id}>Manter projeto atual</option>
              )}
              {projects.map((p) => (
                <option key={p.apiId} value={p.apiId}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Situação
            <select className={field + ' block'} name="status" defaultValue={task.status}>
              <option value="open">Aberta</option>
              {task.status !== 'completed' && <option value="doing">Em andamento</option>}
              <option value="completed">Concluída</option>
            </select>
          </label>
          <label>
            Prazo
            <input
              type="date"
              className={field + ' block'}
              name="due_date"
              defaultValue={task.due_date ?? ''}
            />
          </label>
        </div>
        <h3 className="font-medium pt-2 border-t border-line-soft">Detalhes</h3>
        {rows.map((r, i) => (
          <div className="flex flex-wrap gap-2 items-start" key={i}>
            <input
              className={field + ' flex-1'}
              aria-label={'Nome do detalhe ' + (i + 1)}
              value={r.key}
              placeholder="Ex. prioridade"
              onChange={(e) => update(i, { key: e.target.value })}
            />
            <textarea
              rows={Math.min(8, Math.max(1, r.value.split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(line.length/25)),0)))}
              className={field + ' flex-[2] leading-5 resize-y [overflow-wrap:anywhere]'}
              aria-label={'Valor do detalhe ' + (i + 1)}
              value={r.value}
              placeholder="Ex. alta"
              onChange={(e) => update(i, { value: e.target.value })}
            />
            {r.json && <Badge>JSON</Badge>}
            <Button
              size="sm"
              variant="ghost"
              aria-label={'Remover detalhe ' + r.key}
              onClick={() => setRows(rows.filter((_, j) => j !== i))}
            >
              <X size={14} />
            </Button>
          </div>
        ))}
        <Button size="sm" onClick={() => setRows([...rows, { key: '', value: '', json: false }])}>
          <Plus size={14} /> Adicionar detalhe
        </Button>
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2 pt-3 border-t border-line-soft">
          <Button type="submit" variant="primary">
            {busy ? 'Salvando…' : 'Salvar alterações'}
          </Button>
          <Button variant="ghost" onClick={cancel}>
            Cancelar
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

export function TaskDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const store=useBordoStore();
  const local=store.dataset.tasks.find(t=>t.id===id&&!t.id.startsWith('api-task-'));
  if(local)return <div className="space-y-4">
    <div className="flex justify-between items-center"><Badge tone="neutral">Registro local</Badge><button onClick={onClose} aria-label="Fechar ficha"><X size={16}/></button></div>
    <h2 className="text-lg break-words">{local.title}</h2>
    <p className="text-xs text-ink-quiet">{store.dataset.projects.find(p=>p.id===local.projectId)?.name??'Sem projeto'} · {local.source} · {new Date(local.updatedAt).toLocaleString('pt-BR')}</p>
    <Button size="sm" onClick={()=>store.toggleTaskStatus(id)}>{local.status==='completed'?'Reabrir':'Concluir'}</Button>
  </div>;
  return <ApiTaskDetail id={id} onClose={onClose}/>;
}
type TaskLink={id:string;source_id:string;target_id:string;state:string;relation_type:string;metadata?:{evidence?:string[]}};
export function TaskRelations({id,dismiss}:{id:string;dismiss:()=>void}){
 const {dataset,navigate}=useBordoStore();
 const [rows,setRows]=useState<TaskLink[]|null>();
 const [revision,refresh]=useState(0);
 useEffect(()=>observeRelations(()=>refresh(r=>r+1)),[]);
 useEffect(()=>{
   let active=true;
   setRows(undefined);
   request<TaskLink[]>('listRelations',undefined,{entity_id:id}).then(items=>{
     if(active)setRows(Array.isArray(items)?items:null);
   },()=>{if(active)setRows(null)});
   return ()=>{active=false};
 },[id,revision]);
 const visible=new Set(dataset.projects.filter(p=>!p.private).map(p=>p.id));
 const titles=new Map<string,string>();
 const allowed=[...visible];
 for(const p of dataset.projects)if(visible.has(p.id)&&p.apiId)titles.set(p.apiId,p.name);
 for(const t of dataset.tasks)if(t.projectId&&visible.has(t.projectId)&&t.id.startsWith('api-task-')){
    titles.set(t.id.slice(9),t.title);allowed.push(t.id)
 }
 const links=rows?.filter(r=>r.state==='declared'&&(r.source_id===id||r.target_id===id)&&titles.has(r.source_id)&&titles.has(r.target_id));
 const verbs:Record<string,string>={blocks:'bloqueia',depends_on:'depende de',related_to:'tem relação com',uses:'usa',originated_from:'surgiu de',inspired_by:'se inspira em'};
 const canFocus=dataset.tasks.some(t=>t.id==='api-task-'+id && t.status!=='completed') && titles.has(id);
 return <section className="mt-4 border-t border-line-soft pt-3 space-y-2" aria-label="Relações da tarefa">
   <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-medium text-ink">Relações declaradas</h3>
      {canFocus && !isAtlasHistorical() && <Button size="sm" variant="ghost" onClick={()=>{
        focusAtlas({id:'api-task-'+id,allowed,at:null,impact:true});dismiss();navigate('atlas')
      }}>Ver impacto no Atlas</Button>}
   </div>
   {rows===null?<p>API indisponível. Não foi possível conferir os vínculos.</p>:!rows?<p>Consultando relações…</p>:!links?.length?<p>Nenhum vínculo visível neste recorte.</p>:links.map(r=>
     <div key={r.id} className="border-l-2 border-line pl-3">
      <p>{titles.get(r.source_id)} <strong className="text-moss">{Object.hasOwn(verbs,r.relation_type)?verbs[r.relation_type]:r.relation_type}</strong> {titles.get(r.target_id)}</p>
      {Array.isArray(r.metadata?.evidence)&&r.metadata.evidence.filter(e=>typeof e==='string').map((e,i)=><p key={i} className="text-xs text-ink-quiet">{e}</p>)}
     </div>)}
 </section>
}
function ApiTaskDetail({ id, onClose }: { id: string; onClose: () => void }){
  const apiId = id.replace(/^api-task-/, '');
  const projects = useBordoStore((s) => s.dataset.projects) as ApiProject[];
  const [task, setTask] = useState<Task>();
  const [editing, edit] = useState(false);
  const [busy, wait] = useState(false);
  const [error, report] = useState('');
  const [revision, reload] = useState(0);
  const [history, bump] = useState(0);
  useEffect(() => {
    let live = true;
    report('');
    setTask(undefined);
    edit(false);
    void request<Task>('getTask', apiId)
      .then((r) => {
        if (r.id !== apiId) throw new Error('A API retornou outra tarefa. Atualize o índice.');
        if (live) setTask(r);
      })
      .catch((e) => {
        if (live) report(e.message);
      });
    return () => {
      live = false;
    };
  }, [apiId, revision]);
  async function change(action: string, input: Record<string, unknown> = {}) {
    if (!task || busy) return;
    wait(true);
    report('');
    try {
      const latest = await request<Task>('getTask', apiId);
      if (latest.id !== apiId || latest.updated_at !== task.updated_at)
        throw Error(
          'Outra alteração chegou enquanto a ficha estava aberta. Copie suas edições antes de recarregar.',
        );
      const result = await request<Task>(action, apiId, input);
      if (result.id !== apiId)
        throw Error('A gravação não foi confirmada. Confira a tarefa antes de tentar de novo.');
      setTask(result);
      if (result.archived_at !== task.archived_at)
        window.dispatchEvent(new Event('bordo:archive-changed'));
      edit(false);
      bump((n) => n + 1);
      useBordoStore
        .getState()
        .notify(
          result.archived_at
            ? 'Tarefa arquivada. Você pode restaurá-la aqui.'
            : 'Tarefa atualizada.',
        );
      void useBordoStore.getState().triggerRefreshIndex();
    } catch (e) {
      report((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const available = projects
    .filter((p) => p.apiId && (p.status !== 'archived' || p.apiId === task?.project_id))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const project = available.find((p) => p.apiId === task?.project_id);
  const data = useBordoStore(s=>s.dataset);
  const meta = task?.metadata ?? {};
  const displayProject=project && !project.private ? project.id : null;
  const origin=displayProject && data.sessions.find(s=>s.projectId===displayProject && s.uid===meta.sessionUid);
  const decision=displayProject && data.memoryFacts.find(d=>d.projectId===displayProject && d.kind==='decision' && d.id===meta.decisionId);
  const extra=Object.entries(meta).filter(([key])=>!['criteria','decisionId','sessionUid','decisionSource','bordo_operation'].includes(key));
  const late =
    task?.due_date &&
    new Date(task.due_date + 'T23:59:59') < new Date() &&
    task.status !== 'completed';
  return (
    <article data-task-id={task?.id} className="max-w-[840px] mx-auto space-y-4 text-[13px] text-ink-soft [overflow-wrap:anywhere]">
      <header className="flex items-center justify-between gap-2">
        <span className="font-medium text-ink-quiet">Ficha da tarefa</span>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={onClose}
          title="Fechar ficha · ⌘["
          aria-label="Fechar ficha da tarefa"
        >
          <X size={16} />
        </Button>
      </header>
      {!task && !error && <p role="status">Abrindo tarefa…</p>}
      {task && (
        <Frame>
          <div className="flex gap-2 flex-wrap items-center mb-3">
            <Badge tone={task.archived_at ? 'neutral' : 'moss'}>
              {task.archived_at ? 'Arquivada' : statuses[task.status]}
            </Badge>
            {task.due_date && (
              <Badge tone={late ? 'danger' : 'neutral'}>
                {late ? 'Em atraso · ' : 'Prazo · '}
                {formatDay(task.due_date)}
              </Badge>
            )}
            <span>
              {project?.name ||
                (task.project_id ? 'Projeto fora do índice' : 'Sem projeto · Soltas')}
            </span>
          </div>
          {editing ? (
            <Editor
              task={task}
              projects={available}
              busy={busy}
              save={(patch) => void change('updateTask', patch)}
              cancel={() => {
                edit(false);
                report('');
              }}
            />
          ) : (
            <>
              <h1 className="text-[29px] leading-tight text-ink font-editorial mb-2">
                {task.title}
              </h1>
              <p className="text-xs text-ink-quiet">
                Criada em {stamp(task.created_at)}
                {task.completed_at ? ' · Concluída em ' + stamp(task.completed_at) : ''}
                {task.archived_at ? ' · Arquivada em ' + stamp(task.archived_at) : ''}
              </p>
              {task.description && (
                <div
                  className="bordo-md mt-4 text-sm overflow-x-auto"
                  dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(task.description) }}
                />
              )}
              <div className="flex flex-wrap items-center gap-2 mt-5">
                {task.archived_at ? (
                  <Button
                    disabled={busy}
                    variant="primary"
                    onClick={() => void change('unarchiveTask')}
                  >
                    Restaurar tarefa
                  </Button>
                ) : (
                  <>
                    <Button
                      variant="primary"
                      disabled={busy}
                      onClick={() =>
                        void (task.status === 'doing'
                          ? change('completeTask')
                          : change('updateTask', {
                              status: task.status === 'open' ? 'doing' : 'open',
                            }))
                      }
                    >
                      {next[task.status]}
                    </Button>
                    {task.status === 'open' && (
                      <Button disabled={busy} onClick={() => void change('completeTask')}>
                        Concluir
                      </Button>
                    )}
                    <Button disabled={busy} onClick={() => edit(true)}>
                      Editar tarefa
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={busy}
                      title="Retirar da lista ativa. A tarefa pode ser restaurada."
                      onClick={() => void change('archiveTask')}
                    >
                      <Archive size={14} />
                      Arquivar
                    </Button>
                  </>
                )}
                {busy && <span role="status">Salvando…</span>}
              </div>
              <div className="space-y-3">
                {displayProject && <TaskRelations id={apiId} dismiss={onClose}/>}
                {typeof meta.criteria==='string' && <section className="mt-4 border-t border-line-soft pt-3"><h3 className="font-medium text-ink">Critério de conclusão</h3><p className="whitespace-pre-wrap">{meta.criteria}</p></section>}
                {typeof meta.decisionId==='string' && <section><h3 className="font-medium text-ink">Decisão de origem</h3>
                  {decision ? <><p>{decision.title}{(decision.validTo||decision.supersededBy) && ' · Superada'}</p>{decision.detail && <p className="text-ink-quiet">{decision.detail}</p>}</> : <p>Decisão indisponível neste projeto.</p>}</section>}
                {typeof meta.sessionUid==='string' && (origin ? <Button size="sm" variant="secondary" onClick={()=>{
                  const store=useBordoStore.getState();
                  onClose();
                  store.navigate('sessions');
                  void store.selectSessionDetail(origin.uid);
                }}>Abrir conversa · {origin.title || origin.tool}</Button> : <p>Conversa indisponível neste projeto.</p>)}
              </div>
              {extra.length > 0 && (
                <dl className="mt-4 border-t border-line-soft pt-3 space-y-2">
                  {extra.map(([key, v]) => (
                    <div key={key} className="grid grid-cols-[minmax(80px,1fr)_3fr] gap-3">
                      <dt className="text-ink-quiet">{key}</dt>
                      <dd className="whitespace-pre-wrap">{stringify(v)}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </>
          )}
        </Frame>
      )}
      {error && (
        <div className="text-danger" role="alert">
          {error}{' '}
          <Button size="sm" disabled={busy} onClick={() => reload((n) => n + 1)}>
            {editing ? 'Descartar edições e recarregar' : 'Recarregar ficha'}
          </Button>
        </div>
      )}
      {task && <History key={task.id + '-' + history} task={task} />}
    </article>
  );
}
