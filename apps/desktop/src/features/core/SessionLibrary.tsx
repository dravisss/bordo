import { OriginReceipt } from '../chat/OriginReceipt';
import React, { useDeferredValue, useMemo, useState, useEffect, useRef } from 'react';
import type { SessionRecord as Session } from '@bordo/domain';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  MessageSquare,
  Sparkles,
  X,
} from 'lucide-react';
import { AgentBadge, Badge, Button, EmptyState, Frame, PillFilter, cx } from '@bordo/ui';
import { renderSafeMarkdown } from '@bordo/agent-ui';
import { useBordoStore } from '../../store/useBordoStore';
import {
  invokeNative,
  loadRealDataset,
  loadSessionTranscript,
  openOriginThread, desktopRestriction,
  openQuickLook,
  revealInFinder,
} from '../../bridge/client';
import { Filter, Sections, field, fold, stamp, useSaved } from './LibraryTools';

const lenses = [
  ['period', 'Período'],
  ['project', 'Projeto'],
  ['harness', 'Harness'],
  ['topic', 'Assunto'],
] as const;
const tools = ['Codex', 'Claude', 'Antigravity', 'Hermes'];
export const topicOf = (s: Session) =>
  s.subject && s.subject !== s.tool && s.subject !== s.native
    ? s.subject
    : s.title
        .replace(/^(?:@\S+|#+|\[.*?\])\s*/, '')
        .trim()
        .split(/[\s·:–—-]+/)
        .slice(0, 2)
        .join(' ') || 'Sem assunto';
import {periodOf,sessionMatches} from './sessionFilter';
export {periodOf};
const txt = (s: string) => s.replace(/\s+/g, ' ').trim();
const defaults = { tool: '', project: '', origin: '', period: '' };
export function SessionsView({ projectId }: { projectId?: string }) {
  const { dataset, activeSessionUid, selectSessionDetail } = useBordoStore();
  const [group, groupBy] = useSaved(projectId ? 'sessions:projectGroup' : 'sessions:group', 'period');
  const {sessionFilter,sessionSearch,sessionScroll}=useBordoStore();
  const [localFilter,localSet]=useState(defaults);
  const filter=projectId?localFilter:sessionFilter??defaults;
  const setFilter:React.Dispatch<React.SetStateAction<typeof defaults>>=value=>{
    if(projectId)return localSet(value);
    const f=typeof value==='function'?value(filter):value;
    useBordoStore.setState({sessionFilter:{...f,allowed:undefined}})
  };
  const [localQuery,setQuery]=useState('');
  const query=projectId?localQuery:sessionSearch??'';
  const search=(v:string)=>projectId?setQuery(v):useBordoStore.setState({sessionSearch:v});
  const term = fold(useDeferredValue(query).trim());
  const [closed, collapse] = useState(new Set<string>());
  const [cap, more] = useState(30);
  const [loaded, grow] = useState<Record<string, number>>({});
  const top = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(projectId)return;
    let el=top.current?.parentElement;
    while(el&&!['auto','scroll'].includes(getComputedStyle(el).overflowY))el=el.parentElement;
    if(!el)return;
    const scroller=el;
    scroller.scrollTop=sessionScroll??0;
    const remember=()=>useBordoStore.setState({sessionScroll:scroller.scrollTop});
    scroller.addEventListener('scroll',remember);
    return ()=>scroller.removeEventListener('scroll',remember);
  },[projectId]);
  const [focused, setFocused] = useState<string | null>(activeSessionUid);
  const all = useMemo(
    () =>
      dataset.sessions
        .filter((s) => !projectId || s.projectId === projectId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [dataset.sessions, projectId],
  );
  const now = Date.parse(dataset.generatedAt) || Date.now();
  const sessions = useMemo(
    () =>
      all.filter(
        (s) =>
sessionMatches(s,filter,term,now),
      ),
    [all, term, filter, now],
  );
  const groups = useMemo(() => {
    const buckets = new Map<string, Session[]>();
    for (const s of sessions) {
      const name =
        (group === 'project'
          ? s.projectName
          : group === 'harness'
            ? s.tool
            : group === 'topic'
              ? topicOf(s)
              : periodOf(s.updatedAt, now)) || 'Sem projeto';
      if (!buckets.has(name)) buckets.set(name, []);
      buckets.get(name)!.push(s);
    }
    return [...buckets];
  }, [group, sessions, now]);
  const projects = useMemo(
    () =>
      [...new Map(all.map((s) => [s.projectId, s.projectName || 'Sem projeto'])).entries()].sort((a, b) =>
        a[1].localeCompare(b[1], 'pt-BR'),
      ),
    [all],
  );
  useEffect(() => {
    grow({});
    more(30);
    collapse(new Set());
  }, [term, group, filter, projectId]);
  useEffect(() => {
    setFocused(activeSessionUid);
  }, [activeSessionUid]);
  const selected = sessions.find((s) => s.uid === focused);
  const pick = (s: Session) => {
    setFocused(s.uid);
    void selectSessionDetail(s.uid);
    if ((top.current?.clientWidth ?? 1000) < 711) top.current?.scrollIntoView?.({ block: 'start' });
  };
  const limitGroups = groups.map(([name, items]) => ({ name, items }));

  const adjust = (key: keyof typeof defaults) => (val: string) =>
    setFilter((prev) => ({ ...prev, [key]: val }));
  const toggle = (k: string) =>
    collapse((prev) => {
      const n = new Set(prev);
      if (!n.delete(k)) n.add(k);
      return n;
    });
  const heading = (name: string, count: number, key: string) => (
    <button
      type="button"
      aria-expanded={!closed.has(key)}
      onClick={() => toggle(key)}
      className="w-full flex items-center gap-2 py-2 px-3 text-left rounded-md text-ink hover:bg-paper-hover cursor-pointer"
    >
      {closed.has(key) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
      <span className="truncate text-[14px] font-semibold">{name}</span>
      <span className="text-xs text-muted tabular-nums ml-auto">{count}</span>
    </button>
  );
  const row = (s: Session) => (
    <button
      key={s.uid}
      type="button"
      title={s.title}
      aria-pressed={selected?.uid === s.uid}
      onClick={() => pick(s)}
      className={cx(
        'block w-full min-w-0 text-left px-3 py-2.5 border-t border-line-soft cursor-pointer hover:bg-paper-hover',
        selected?.uid === s.uid && 'bg-moss-wash',
      )}
    >
      <span className="flex items-center gap-2 text-[11.5px] text-ink-quiet">
        <AgentBadge agent={s.tool} />
        <span className="truncate">{s.projectName || 'Sem projeto'}</span>
        <time className="ml-auto whitespace-nowrap">{s.updatedAt?stamp(s.updatedAt):'Sem data'}</time>
      </span>
      <span className="block truncate mt-1 text-[14px] font-medium text-ink">
        {s.child ? '↳ ' : ''}
        {txt(s.title)}
      </span>
      <span className="block text-[12px] text-ink-quiet truncate mt-0.5">
        {s.archived ? 'Arquivada · ' : ''}
        {s.originKind === 'desktop' ? 'Desktop' : 'CLI'}
        {s.external ? ' · Externa' : ''}
        {s.refs?.length ? ' · ' + s.refs.length + ' arquivos' : ''}
        {s.summary
          ? ' · ' + s.summary.sentence
          : s.preview && s.preview !== s.title
            ? ' · ' + txt(s.preview).slice(0, 170)
            : ''}
      </span>
    </button>
  );
  const moreButton = (key: string, shown: number, total: number, label='sessões') =>
    shown < total && (
      <Button
        size="sm"
        variant="ghost"
        className="w-full"
        onClick={() => grow((prev) => ({ ...prev, [key]: shown + 40 }))}
      >
        Mostrar mais {label} · {total - shown}
      </Button>
    );
  const subgroup = (items: Session[], key: string) => {
    if (group !== 'harness') {
      const shown = loaded[key] ?? (group === 'period' ? 16 : 5);
      return (
        <>
          {items.slice(0, shown).map(row)}
          {moreButton(key, shown, items.length)}
        </>
      );
    }
    const ps = new Map<string, Session[]>();
    for (const s of items) {
      if (!ps.has(s.projectId)) ps.set(s.projectId, []);
      ps.get(s.projectId)!.push(s);
    }
    const visible = loaded[key] ?? 6;
    return (
      <>
        {[...ps].slice(0, visible).map(([id, list]) => {
          const k = key + id;
          const shown = loaded[k] ?? (ps.size === 1 ? 20 : 3);
          return (
            <div key={id} className="ml-3 border-l border-line-soft">
              {heading(list[0]?.projectName || 'Sem projeto', list.length, k)}
              {!closed.has(k) && (
                <>
                  {list.slice(0, shown).map(row)}
                  {moreButton(k, shown, list.length)}
                </>
              )}
            </div>
          );
        })}
        {moreButton(key, visible, ps.size, 'projetos')}
      </>
    );
  };
  const visible = limitGroups.slice(0, cap).map(({ name, items }) => (
    <section key={name} className="rounded-lg bg-card border border-line overflow-hidden">
      {heading(name, items.length, name)}
      {!closed.has(name) && subgroup(items, name)}
    </section>
  ));
  const remaining = groups.length - cap;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div>
          {!projectId && <h1 className="font-editorial text-[30px] leading-tight text-ink">Sessões</h1>}
          <p className="text-[12.5px] text-ink-quiet">
            {sessions.length.toLocaleString('pt-BR')} de {all.length.toLocaleString('pt-BR')} sessões ·{' '}
            {new Set(sessions.map((s) => s.projectId)).size} projetos
          </p>
          {!projectId && <p className="text-xs text-ink-quiet mt-1">Abra uma conversa para ler o histórico e consultar o resumo do DeepSeek.</p>}
        </div>
        <input
          aria-label="Buscar sessões"
          className={cx(field, 'w-72')}
          type="search"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder="Título, ID, arquivo ou trecho…"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {['', ...tools].map((t) => (
          <PillFilter key={t} active={filter.tool === t} onClick={() => adjust('tool')(t)}>
            {t || 'Todos'} · {t ? all.filter((s) => s.tool === t).length : all.length}
          </PillFilter>
        ))}
        {!projectId && (
          <Filter
            label="Filtrar por projeto"
            options={[['', 'Todos os projetos'], ...projects]}
            value={filter.project}
            set={adjust('project')}
          />
        )}
        <Filter
          label="Origem da sessão"
          options={[
            ['', 'Todas as origens'],
            ['desktop', 'Desktop'],
            ['cli', 'CLI'],
            ['archive', 'Arquivadas'],
            ['external', 'Externas'],
            ['linked', 'Com arquivos'],['child','Subagentes'],
          ]}
          value={filter.origin}
          set={adjust('origin')}
        />
        <Filter
          label="Período"
          options={['', 'Últimas 24 horas', 'Últimos 7 dias', 'Últimos 30 dias', 'Anteriores','Sem data informada'].map(
            (v) => [v, v || 'Qualquer período'],
          )}
          value={filter.period}
          set={adjust('period')}
        />
        {(query || Object.values(filter).some(Boolean)) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              search('');
              setFilter(defaults);
            }}
          >
            Limpar
          </Button>
        )}
      </div>
      {filter.tool === 'Claude' && (
        <p className="text-xs text-ink-quiet">
          {sessions.filter((s) => s.originKind === 'desktop').length} no Desktop ·{' '}
          {sessions.filter((s) => s.external).length} fora das pastas monitoradas
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
        <span className="text-[12px] text-ink-quiet mr-1">Agrupar por</span>
        {lenses
          .filter(([key]) => !(projectId && key === 'project'))
          .map(([key, name]) => (
            <PillFilter key={key} active={group === key} onClick={() => groupBy(key)}>
              {name}
            </PillFilter>
          ))}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          onClick={() => collapse(closed.size ? new Set() : new Set(groups.map(([name]) => name)))}
        >
          {closed.size ? 'Expandir grupos' : 'Recolher grupos'}
        </Button>
      </div>
      <div ref={top}>
        <Sections
          detail={
            selected ? (
              <Reader
                key={selected.uid}
                session={selected}
                close={() => {
                  setFocused(null);
                  useBordoStore.setState({ activeSessionUid: null });
                }}
              />
            ) : null
          }
        >
          {!sessions.length && (
            <EmptyState
              title="Nenhuma sessão neste recorte"
              description="Limpe os filtros ou atualize o índice do Mac."
            />
          )}
          {visible}
          {remaining > 0 && (
            <Button className="w-full" onClick={() => more(cap + 30)}>
              Mais grupos · {remaining} restantes
            </Button>
          )}
        </Sections>
      </div>
    </div>
  );
}

function Reader({ session: s, close }: { session: Session; close: () => void }) {
  const { dataset, navigate, resumeSession, selectSessionDetail, sessionSummaryLoadingId } =
    useBordoStore();
  const busy = sessionSummaryLoadingId === s.uid;
  const [transcript, setTranscript] = useState(s.messages);
  const [pending, wait] = useState(!s.messages?.length);
  const clicked = useRef(busy);
  useEffect(() => {
    if (clicked.current || s.messages?.length) {
      wait(false);
      return;
    }
    let ignore = false;
    void loadSessionTranscript(s.tool, s.id).then((data) => {
      if (!ignore) {
        setTranscript(data ?? []);
        wait(false);
      }
    });
    return () => {
      ignore = true;
    };
  }, [s.uid, s.messages]);
  const loaded = s.messages ?? transcript;
  const previewOnly = s.tool === 'Antigravity';
  const messages = previewOnly ? loaded?.filter(m=>txt(m.text)!==txt(s.title)) : loaded;
  const hasPreview = !!s.preview && txt(s.preview)!==txt(s.title);
  const hasExcerpt=hasPreview || messages?.some(m=>m.role==='assistant' && m.text.trim());
  const project = dataset.projects.find((p) => p.id === s.projectId);
  const relink = async (id: string) => {
    if (!id || id === s.projectId) return;
    const map = (dataset as { sessionAssignments?: Record<string, string> }).sessionAssignments;
    const saved = await invokeNative<{ ok: boolean }>('saveState', {
      patch: { sessionAssignments: { ...map, [s.uid]: id } },
    });
    const data = saved?.ok ? await loadRealDataset() : null;
    if (!data) return useBordoStore.getState().notify('Não foi possível salvar o vínculo.');
    useBordoStore.getState().applyNativeDataset(data);
    useBordoStore.getState().notify('Vínculo atualizado. A conversa permanece na pasta de origem.');
  };
  return (
    <Frame className="break-words">
      <div className="flex items-center gap-2 text-xs text-ink-quiet">
        <AgentBadge agent={s.tool} />
        {s.model} · {s.updatedAt?stamp(s.updatedAt):'Sem data'}
        <Button variant="ghost" size="sm" className="ml-auto" aria-label="Fechar sessão" onClick={close}>
          <X size={15} />
        </Button>
      </div>
      <h2 className="font-editorial text-[20px] leading-tight line-clamp-3 my-2" title={s.title}>
        {s.title}
      </h2>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted mb-3">
        {project && (
          <button
            type="button"
            className="text-moss cursor-pointer underline"
            onClick={() => navigate('project', { projectId: s.projectId })}
          >
            {s.projectName}
          </button>
        )}
        <Badge>{s.native || (s.originKind === 'desktop' ? 'Desktop' : 'CLI')}</Badge>
        {s.archived && <Badge tone="warn">Arquivada</Badge>}
        {s.external && <Badge>Externa</Badge>}
      </div>
      <div className="flex flex-wrap gap-1.5 mb-4">
        {!s.desktopOnly && !(s.tool === 'Antigravity' && !s.cli) && (
          <Button variant="primary" size="sm" onClick={() => void resumeSession(s)}>
            <MessageSquare size={14} />
            Responder aqui
          </Button>
        )}
        {desktopRestriction(s) ? <p className="text-xs text-ink-quiet">{desktopRestriction(s)}</p> : <Button size="sm" onClick={() => openOriginThread(s.tool, s.id, s.desktopId)}>
          <ArrowUpRight size={14} />
          Abrir no {s.tool}
        </Button>}
        <OriginReceipt tool={s.tool} id={s.id}/>
        {s.cwd && (
          <Button
            size="sm"
            variant="ghost"
            aria-label="Mostrar pasta no Finder"
            onClick={() => revealInFinder(s.cwd!)}
          >
            <FolderOpen size={14} />
          </Button>
        )}
      </div>
      <details className="mb-3 text-xs text-ink-quiet">
        <summary className="cursor-pointer">Identificação e pasta</summary>
        <p className="font-mono mt-1 break-all">{s.id}</p>
        <p>{s.cwd}</p>
        {!project?.private && (
          <div className="mt-2 space-y-1">
            <p>Associar sem mover a conversa</p>
            <Filter
              label="Associar sessão a projeto"
              options={[
                ['', 'Escolha um projeto'],
                ...dataset.projects
                  .filter((p) => p.source !== 'api')
                  .map((p): [string, string] => [p.id, p.name]),
              ]}
              value={s.projectId}
              set={(v) => void relink(v)}
            />
          </div>
        )}
      </details>
      <div className="bg-moss-wash/60 rounded-md p-3 space-y-2 text-[13px] mb-4" aria-live="polite">
        <div className="flex items-center gap-1.5 text-moss font-semibold text-xs">
          <Sparkles size={14} />
          DeepSeek Flash {s.summary?.cached && '· cache local'}
        </div>
        {s.summary && (
          <>
            <p>{s.summary.sentence}</p>
            <ol className="list-decimal pl-4 space-y-1">
              {s.summary.actions.map((a, i) => (
                <li key={i}>
                  {a.text} <small className="text-muted">{a.source}</small>
                </li>
              ))}
            </ol>
          </>
        )}
        {busy ? (
          <p role="status">Resumindo a sessão…</p>
        ) : project?.private ? (
          <p>Projeto privado. Resumo externo desativado.</p>
        ) : (
          <>
            {!s.summary && (
              <p>
                {clicked.current
                  ? 'Resumo indisponível. O histórico local continua acessível.'
                  : 'O resumo utiliza o título e nomes dos arquivos citados.'}
              </p>
            )}
            <div className="flex flex-wrap gap-1">
              <Button
                size="sm"
                onClick={() => {
                  clicked.current = true;
                  void selectSessionDetail(s.uid, true);
                }}
              >
                {s.summary ? 'Regerar resumo' : clicked.current ? 'Tentar novamente' : 'Gerar resumo'}
              </Button>
              {hasExcerpt && !s.external && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="whitespace-normal"
                  onClick={() => {
                    clicked.current = true;
                    void selectSessionDetail(s.uid, true, true);
                  }}
                >
                  Incluir até 500 caracteres da resposta
                </Button>
              )}
            </div>
          </>
        )}
      </div>
      {!!s.refs?.length && (
        <details className="text-sm border-b border-line pb-3 mb-3">
          <summary className="cursor-pointer">Arquivos citados · {s.refs.length}</summary>
          {s.refs.map((path, i) => (
            <div key={i} className="flex items-center gap-1">
              <button
                title={path}
                type="button"
                onClick={() => openQuickLook(path)}
                className="cursor-pointer truncate text-moss"
              >
                {path.split('/').at(-1)}
              </button>
              <Button
                size="sm"
                variant="ghost"
                aria-label="Mostrar arquivo no Finder"
                onClick={() => revealInFinder(path)}
              >
                <FolderOpen size={14} />
              </Button>
            </div>
          ))}
        </details>
      )}
      <div className="space-y-3">
        <div className="text-xs text-muted font-semibold">
          {messages?.length
            ? (previewOnly ? 'Prévia do Antigravity' : 'Histórico recente')
            : pending || busy
              ? 'Lendo histórico…'
              : hasPreview ? 'Prévia do índice' : 'Histórico indisponível'}
        </div>
        {!messages?.length && !hasPreview && !busy && !pending && <p className="text-[13px] leading-relaxed text-ink-quiet">{s.originKind === 'desktop' ? 'O índice só contém o título. Abra a conversa no aplicativo de origem para ler as mensagens.' : 'O cliente não disponibilizou mensagens para esta sessão.'}</p>}
        {(messages?.length ? messages : hasPreview ? [{ role: 'assistant', text: s.preview }] : []).map((m, i) => (
          <div
            key={i}
            className={cx(
              'rounded-md p-2.5 text-[13px]',
              m.role === 'user' ? 'bg-paper-sunk' : 'border border-line-soft',
            )}
          >
            <div className="text-[11px] font-semibold text-ink-quiet mb-1">
              {m.role === 'user' ? 'Você' : s.tool}
            </div>
            <div className="bordo-md" dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(m.text) }} />
          </div>
        ))}
      </div>
    </Frame>
  );
}
