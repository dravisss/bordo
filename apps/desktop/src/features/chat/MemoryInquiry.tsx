import React from 'react';
import { flushSync } from 'react-dom';
import { ArrowLeft, ArrowRightLeft, BookOpenText, Compass, FileClock, GitFork, Search } from 'lucide-react';
import { toast } from 'sonner';
import { readMemoryFocus, resolveMemorySession, type MemoryFocus } from '@bordo/atlas';
import type { BordoDataset, ChatRoom } from '@bordo/domain';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Disclosure, DisclosureTrigger, DisclosureContent } from '@/components/ui/disclosure';
import { Input } from '@/components/ui/input';
import { CitationCard } from '@/components/agent/citation-card';
import { invokeNative } from '../../bridge/client';
import { useBordoStore } from '../../store/useBordoStore';

type Reply = {
  answer: string;
  evidence: Array<MemoryFocus & { kind?: string; recovered?: boolean }>;
  model?: string | null;
  coverage?: string;
  indexed?: number;
};
type RecordLine = {
  projectId: string; sessionId?: string; source: string; at?: string;
  revision: string; title: string; kind: string; excerpt: string; status?: string; role?: string;
  recovered?: boolean; targetProjectId?: string; targetSessionId?: string;
};
type SharedReply = { answer: string; records: RecordLine[]; gaps?: string[] };
type Result = Reply | SharedReply | { error: string };
const views = [
  ['get_briefing', 'Panorama', FileClock],
  ['get_handoff', 'Retomar', ArrowRightLeft],
  ['get_connections', 'Conexões', GitFork],
] as const;
type Lookup = typeof views[number][0] | 'semantic_search' | 'get_thread_summary' | 'ask';
const fieldStyle = 'h-8 rounded-md bg-surface border border-line text-[13px] px-2 w-full min-w-0';


function visible(data: BordoDataset, projectId: string, evidence: unknown) {
  const detail = readMemoryFocus(evidence);
  if (detail && detail.projectId === projectId && (evidence as {recovered?: boolean}).recovered === true) {
    const owners = data.projects.filter(p=>p.id===projectId);
    return owners.length===1 && owners[0]?.private===false && owners[0]?.status==='active';
  }
  return detail && detail.projectId === projectId && resolveMemorySession(detail, data.projects, data.sessions);
}

function focusEvidence(raw: MemoryFocus & {recovered?:boolean}) {
  const detail = readMemoryFocus(raw);
  const store = useBordoStore.getState();
  if (!detail || !visible(store.dataset, detail.projectId, raw)) {
    toast.error('A fonte saiu do escopo. Consulte novamente.');
    return;
  }
  // The Atlas listener is registered in a layout effect. Flush the route change before dispatch.
  flushSync(() => {
    store.navigate('atlas', { projectId: detail.projectId });
    store.setAssistantOpen(false);
  });
  if (!document.querySelector('[data-bordo-memory-ready="true"]')) {
    toast.error('Não foi possível localizar a fonte no Atlas.');
    return;
  }
  window.dispatchEvent(new CustomEvent('bordo:memory-focus', { detail: raw.recovered ? {...detail,recovered:true} : detail }));
}

function SharedResults({ result, ids, inspect }: {
  result: SharedReply; ids: string[]; inspect?: (pid: string, sid: string) => void;
}) {
  const data = useBordoStore(s => s.dataset);
  const names = new Map(data.projects.filter(p => ids.includes(p.id) && !p.private && p.status === 'active')
    .map(p => [p.id, p.name]));
  if (names.size !== ids.length || result.records.some(r =>
    !names.has(r.projectId) || (r.targetProjectId && !names.has(r.targetProjectId)) ||
    (r.sessionId && !visible(data, r.projectId, r)))) {
    return <p>Uma das fontes saiu do escopo. Consulte novamente.</p>;
  }
  if (!result.records.length) return <p>Nenhuma fonte no recorte selecionado. Tente outro projeto ou termo.</p>;
  return <div className="space-y-3">
    {result.answer && <p className="whitespace-pre-wrap">{result.answer}</p>}
    {result.gaps?.includes('preview_only') && <p className="text-xs text-ink-quiet">O Antigravity forneceu apenas uma prévia.</p>}
    {result.records.map((r, i) => {
      const focus = readMemoryFocus(r);
      const target = r.targetProjectId ?? r.projectId;
      const date = r.at && Number.isFinite(Date.parse(r.at)) ? new Date(r.at).toLocaleDateString('pt-BR') : '';
      const role = r.role === 'user' ? 'Pedido' : r.role === 'assistant' ? 'Resposta' : r.role === 'preview' ? 'Prévia' : '';
      const left = names.get(r.projectId);
      const right = names.get(target);
      return <article key={[r.projectId, r.sessionId, r.revision, i].join('/')} className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-medium text-ink-soft">
          <span>{left}</span>
          {r.targetProjectId && <><ArrowRightLeft size={12} aria-label="relacionado a"/><span>{right}</span></>}
          {r.kind === 'connection' && <span>{r.status === 'confirm' ? 'Confirmada' : 'Hipótese'}</span>}
          <span className="ml-auto text-ink-quiet">{date}</span>
        </div>
        <CitationCard kind="memory" index={i + 1} title={r.title || r.source}
          source={[r.source, role, r.recovered && 'Recuperada'].filter(Boolean).join(' · ')}
          snippet={r.title === r.excerpt ? undefined : r.excerpt} />
        {(r.excerpt?.length > 105 || r.title?.length > 42) && <Disclosure>
          <DisclosureTrigger className="inline-flex items-center gap-1 text-xs text-ink-soft">Ler trecho</DisclosureTrigger>
          <DisclosureContent><p className="my-2 whitespace-pre-wrap border-l border-line pl-3">{r.excerpt || r.title}</p></DisclosureContent>
        </Disclosure>}
        <div className="flex flex-wrap gap-1">
          {focus && <Button size="sm" variant="ghost" onClick={() => focusEvidence({...focus, recovered: r.recovered})}>
            <Compass size={14}/> Abrir no Atlas
          </Button>}
          {inspect && r.sessionId && <Button size="sm" variant="ghost"
            onClick={() => inspect(r.projectId, r.sessionId!)}>Ver resumo</Button>}
          {inspect && r.targetSessionId && <Button size="sm" variant="ghost"
            onClick={() => inspect(target, r.targetSessionId!)}>Outra conversa</Button>}
        </div>
      </article>;
    })}
  </div>;
}

function ProjectQuery({ projectId, compare }: { projectId: string; compare?: string }) {
  const dataset = useBordoStore(s => s.dataset);
  const [question, edit] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [result, setResult] = React.useState<Result | null>(null);
  const [previous, setPrevious] = React.useState<SharedReply>();
  const [view, setView] = React.useState<Lookup>('ask');
  const active = dataset.projects.some(p => p.id === projectId && p.status === 'active' && !p.private);
  const ids = compare ? [projectId, compare] : [projectId];
  const run = async (operation: Lookup, thread?: {project: string; uid: string}) => {
    const query = question.trim();
    if (pending || ((operation === 'semantic_search' || operation === 'ask') && !query)) return;
    setPrevious(thread && result && 'records' in result ? result : undefined);
    if (!thread) setView(operation);
    setResult(null);
    setPending(true);
    try {
      const reply = await invokeNative<Result>('queryMemory', operation === 'ask' ?
        {action: 'memory.query', projectId, query} : {
          action: 'knowledge.v1', operation, projects: thread ? [thread.project] : ids, limit: 6,
          ...(thread ? {session_id: thread.uid} : {}),
          ...(operation === 'semantic_search' ? {query} : {}),
        }, 90_000);
      if (!reply) setResult({ error: 'A memória local não respondeu. Tente novamente no Bordo para Mac.' });
      else if ('error' in reply) setResult({ error: reply.error || 'Consulta indisponível.' });
      else if (typeof reply.answer !== 'string' || (operation === 'ask'
          ? !('evidence' in reply && Array.isArray(reply.evidence))
          : !('records' in reply && Array.isArray(reply.records)))) {
        setResult({ error: 'Resposta incompleta. Atualize o Bordo e tente novamente.' });
      } else setResult(reply);
    } catch {
      setResult({ error: 'Falha de comunicação com a memória local. Tente novamente.' });
    } finally {
      setPending(false);
    }
  };
  const clear = () => {setResult(null); setPrevious(undefined); setView('ask');};
  return (
    <>
      {active && <ButtonGroup aria-label="Explorar memória" className="w-full">
        {views.map(([operation, label, Icon]) => <ButtonGroupItem key={operation} size="sm"
          className="flex-1" active={view === operation} disabled={pending} onClick={() => run(operation)}>
          <Icon size={13} className="max-[430px]:hidden"/>{label}
        </ButtonGroupItem>)}
      </ButtonGroup>}
      <form onSubmit={e=>{e.preventDefault(); run(compare ? 'semantic_search' : 'ask');}} className="space-y-1.5">
        <Input
          aria-label="Pergunta sobre o projeto"
          className="w-full"
          placeholder={compare ? 'O que esses projetos têm em comum?' : 'Onde paramos?'}
          value={question}
          onChange={e => { edit(e.target.value); clear(); }}
          disabled={pending}
          maxLength={650}
        />
        <div className="flex flex-wrap justify-end gap-1">
          {active && <Button type={compare ? 'submit' : 'button'} size="sm" variant={compare ? 'primary' : 'ghost'}
            onClick={compare ? undefined : () => run('semantic_search')}
            loading={pending && view === 'semantic_search' && !previous} disabled={pending || !question.trim()}>
            <Search size={14} /> Busca semântica
          </Button>}
          {!compare && <Button type="submit" size="sm" aria-label="Consultar memória"
            loading={pending && view === 'ask'} disabled={pending || !question.trim()}>
            Perguntar ao Qwen
          </Button>}
        </div>
      </form>
      <div role="status" aria-busy={pending} className="text-[13px] leading-5 text-ink break-words">
        {pending && 'Consultando as fontes locais…'}
        {previous && !pending && <Button className="mb-2" variant="ghost" size="sm"
          onClick={()=>{setResult(previous);setPrevious(undefined);}}><ArrowLeft size={13}/> Voltar aos resultados</Button>}
        {result && ('error' in result ? result.error :
          'records' in result ? <SharedResults result={result} ids={ids}
            inspect={previous ? undefined : (project, uid) => run('get_thread_summary',{project,uid})} /> :
          !result.evidence.length ? 'Sem fonte para essa pergunta no índice local. Tente outro termo.' :
          !result.evidence.every(e => visible(dataset, projectId, e)) ?
            'Uma das fontes não está mais acessível neste projeto. Consulte novamente.' :
            <div className="space-y-3">
              <p className="whitespace-pre-wrap">{result.answer}</p>
              <p className="text-[11px] leading-4 text-ink-quiet">
                {[
                  result.model || 'Trechos locais',
                  result.coverage,
                  typeof result.indexed === 'number' && `${result.indexed} sessões no índice`,
                ].filter(Boolean).join(' · ')}
              </p>
              {result.evidence.map((e, i) => (
                <div key={e.sessionId + ':' + i}>
                  <CitationCard
                    kind="memory"
                    index={i + 1}
                    title={dataset.sessions.find(s => s.uid === e.sessionId)?.title ?? e.source}
                    source={[e.source, e.kind, 'rev. ' + String(e.revision).slice(0, 9)].filter(Boolean).join(' · ')}
                    snippet={e.excerpt}
                  />
                  <Button variant="ghost" size="sm" className="mt-1" onClick={() => focusEvidence(e)}>
                    <Compass size={14} /> Abrir no Atlas
                  </Button>
                </div>
              ))}
            </div>
        )}
      </div>
    </>
  );
}

export function MemoryInquiry({ room }: { room: ChatRoom }) {
  const dataset = useBordoStore(s => s.dataset);
  const selectedId = useBordoStore(s => s.selectedProjectId);
  const [choice, choose] = React.useState('');
  const [second, compare] = React.useState('');
  const projects = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of dataset.projects) counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
    return dataset.projects.filter(p =>
      counts.get(p.id) === 1 && !p.private && p.status !== 'archived' && ((room.scopeMode === 'all' && !room.projectIds.length) || room.projectIds.includes(p.id)),
    ).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [dataset.projects, room.projectIds, room.scopeMode]);
  const project = projects.find(p => p.id === choice) ??
    (projects.length === 1 ? projects[0] : projects.find(p => p.id === selectedId));
  const alternatives = project?.status === 'active' ? projects.filter(p => p.id !== project.id && p.status === 'active') : [];
  const other = alternatives.find(p=>p.id===second);
  return (
    <Popover onOpenChange={open => { if (!open) {choose(''); compare('');} }}>
      <PopoverTrigger asChild>
        <Button size="icon" variant="ghost" className="shrink-0 size-7" title="Consultar memória local do projeto" aria-label="Consultar memória local do projeto">
          <BookOpenText size={16} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        data-bordo-assistant=""
        aria-label="Memória local do projeto"
        align="end"
        collisionPadding={12}
        className="w-[min(440px,calc(100vw-32px))] max-h-[min(640px,var(--radix-popover-content-available-height))] overflow-y-auto space-y-3 bg-card text-ink"
      >
        <div>
          <h3 className="font-editorial text-lg">Memória local</h3>
          <p className="text-xs text-ink-quiet">Explore conversas deste Mac ou compare dois projetos.</p>
        </div>
        {projects.length ? (
          <select
            className={fieldStyle}
            value={project?.id ?? ''}
            aria-label="Projeto da consulta"
            onChange={e => {choose(e.target.value);compare('');}}
          >
            <option value="" disabled>Escolha um projeto</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        ) : <p className="text-sm">Nenhum projeto disponível neste escopo.</p>}
        {alternatives.length > 0 && <select className={fieldStyle} value={other?.id ?? ''}
          aria-label="Comparar com outro projeto" onChange={e=>compare(e.target.value)}>
          <option value="">Somente este projeto</option>
          {alternatives.map(p=><option key={p.id} value={p.id}>Comparar com {p.name}</option>)}
        </select>}
        {project && <ProjectQuery key={project.id + '/' + (other?.id ?? '')} projectId={project.id} compare={other?.id} />}
      </PopoverContent>
    </Popover>
  );
}
