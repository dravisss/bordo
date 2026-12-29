/** Os outros quadros da vila: conversas, entregas, arquivos, ambiente e memória, com as ações ali mesmo. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Check,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  GitBranch,
  MessageSquare,
  Search,
  Star,
} from 'lucide-react';
import type { MemoryFact, Project, SessionRecord } from '@bordo/domain';
import type { InsideFolderItem } from '@bordo/atlas';
import { ActivityStrip14d, Button, ProvenanceTag, cx } from '@bordo/ui';
import {
  desktopRestriction,
  invokeNative,
  loadRealDataset,
  openOriginThread,
  openQuickLook,
  revealInFinder,
} from '../../bridge/client';
import { useBordoStore } from '../../store/useBordoStore';
import type { IndexedDelivery } from '../chat/deliveries';
import { Cover } from '../core/Deliverables';
import { fold, labelSize } from '../core/LibraryTools';
import { Verify } from '../system/EnvironmentView';
import { investigatePerformance } from './ProjectPanels';
import type { WaitingChat } from './VillageBoard';

const HARNESS: Record<string, string> = {
  Claude: '#cf6a45',
  Codex: '#4b86a8',
  Hermes: '#d8a02f',
  Antigravity: '#8a75b8',
  Pi: '#4f9c84',
};
const DAY = 86_400_000;
/** "hoje", "ontem", "há 5 dias" e, depois de um mês, a data. */
export function ago(iso: string | undefined, now = Date.now()): string {
  const t = Date.parse(iso ?? '');
  if (!Number.isFinite(t)) return 'sem data';
  const days = Math.round((new Date(now).setHours(12, 0, 0, 0) - new Date(t).setHours(12, 0, 0, 0)) / DAY);
  if (days <= 0) return 'hoje';
  if (days === 1) return 'ontem';
  if (days <= 30) return `há ${days} dias`;
  const d = new Date(t);
  const year = d.getFullYear() !== new Date(now).getFullYear();
  return d
    .toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', ...(year ? { year: '2-digit' } : {}) })
    .replace(/ de |\./g, (m) => (m === '.' ? '' : ' '));
}
/** Prévia de conversa sem marcação: tabela, título, ênfase e código viram texto corrido. */
export function plain(text: string | undefined, max = 360): string {
  const clean = (text ?? '')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?/g, ' ')
    .replace(/\s*\|\s*/g, ' · ')
    .replace(/(^|\s)(#{1,6}|>|[-*])\s+/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/( · )+(?=\s*(·|$))/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s·]+|[\s·]+$/g, '');
  if (clean.length <= max) return clean;
  return clean.slice(0, clean.lastIndexOf(' ', max)).replace(/[\s·,;:]+$/, '') + '…';
}

const quiet = 'text-[12px] text-ink-quiet';
const line =
  'group/r flex w-full min-w-0 items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-[13px] text-ink';
const scroll = 'min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 [scrollbar-width:thin]';
/** Rola só no quadro largo; no estreito quem rola é o quadro inteiro. */
const wide =
  '@min-[560px]:min-h-0 @min-[560px]:flex-1 @min-[560px]:overflow-y-auto @min-[560px]:overscroll-contain @min-[560px]:pr-1 [scrollbar-width:thin]';

function Sheet({
  title,
  count,
  tools,
  children,
}: {
  title: string;
  count?: React.ReactNode;
  tools?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="@container h-full">
      <div className="flex h-full flex-col gap-2.5 px-[4%] pb-[2.5%] pt-[3%]">
        <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line pb-2.5">
          <h3 className="m-0 font-editorial text-[21px] leading-none text-ink">{title}</h3>
          {count != null && <span className={quiet}>{count}</span>}
          <div className="ml-auto flex min-w-0 flex-wrap items-center gap-1">{tools}</div>
        </header>
        {children}
      </div>
    </div>
  );
}
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] px-2 py-1 text-[12.5px] text-ink-soft hover:bg-paper-hover hover:text-ink aria-pressed:bg-moss-wash aria-pressed:font-medium aria-pressed:text-moss-deep"
    >
      {children}
    </button>
  );
}
function Find({ value, set, label }: { value: string; set: (v: string) => void; label: string }) {
  return (
    <label className="relative inline-flex items-center">
      <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-ink-quiet" />
      <input
        type="search"
        value={value}
        aria-label={label}
        placeholder={label}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !value) return;
          e.stopPropagation();
          set('');
        }}
        className="w-[150px] rounded-[6px] border border-line-input bg-card py-1 pl-7 pr-2 text-[12.5px] text-ink"
      />
    </label>
  );
}
const Nothing = ({ children }: { children: React.ReactNode }) => (
  <p className="m-0 rounded-[8px] border border-dashed border-line-input px-4 py-6 text-center text-[13px] text-ink-quiet">
    {children}
  </p>
);
const More = ({ left, onClick }: { left: number; onClick: () => void }) =>
  left > 0 ? (
    <button
      type="button"
      onClick={onClick}
      className="mt-1 w-full cursor-pointer rounded-[6px] py-1.5 text-[12.5px] text-moss-text hover:bg-paper-hover"
    >
      Mostrar mais {left}
    </button>
  ) : null;

// --- Sessões ---------------------------------------------------------------------------------------------

/** Conversas de trabalho do projeto, da mais recente para a mais antiga; as que esperam você vêm antes. */
export function projectChats(
  sessions: SessionRecord[],
  projectId: string,
  waiting: string[],
): SessionRecord[] {
  return sessions
    .filter(
      (s) =>
        s.projectId === projectId &&
        (s.memoryKind ?? (s.archived ? 'archive' : s.child ? 'execution' : 'work')) === 'work',
    )
    .sort(
      (a, b) =>
        Number(waiting.includes(b.uid)) - Number(waiting.includes(a.uid)) ||
        (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
    );
}

export function VillageSessions({
  project,
  waiting,
  days,
  onChat,
}: {
  project: Project;
  waiting: WaitingChat[];
  days: number[];
  onChat: (uid: string) => void;
}) {
  const sessions = useBordoStore((s) => s.dataset.sessions);
  const resumeSession = useBordoStore((s) => s.resumeSession);
  const [tool, setTool] = useState('');
  const [query, setQuery] = useState('');
  const [cap, setCap] = useState(40);
  const [picked, pick] = useState<string>();
  const reader = useRef<HTMLElement>(null);
  const waits = waiting.map((w) => w.uid);
  const key = waits.join();
  const all = useMemo(() => projectChats(sessions, project.id, waits), [sessions, project.id, key]);
  const tools = [...new Set(all.map((s) => s.tool))];
  const shown = all.filter(
    (s) =>
      (!tool || s.tool === tool) &&
      fold(s.title + ' ' + (s.summary?.sentence ?? '')).includes(fold(query.trim())),
  );
  const current = shown.find((s) => s.uid === picked) ?? shown[0];
  const favorite = async (s: SessionRecord) => {
    const saved = await invokeNative<{ ok?: boolean }>('saveState', {
      patch: { sessionFavorites: { [s.uid]: !s.favorite } },
    });
    const data = saved?.ok ? await loadRealDataset() : null;
    if (data) useBordoStore.getState().applyNativeDataset(data);
    else useBordoStore.getState().notify('Não foi possível salvar a favorita.');
  };
  const restricted = current ? desktopRestriction(current) : '';
  const said = plain(current?.summary?.sentence || current?.preview);
  const about = said === plain(current?.title) ? '' : said;
  return (
    <Sheet
      title="Sessões"
      count={all.length}
      tools={
        <>
          {tools.length > 1 &&
            tools.map((t) => (
              <Chip key={t} on={tool === t} onClick={() => setTool(tool === t ? '' : t)}>
                <i className="h-2 w-2 rounded-full" style={{ background: HARNESS[t] }} />
                {t}
              </Chip>
            ))}
          {all.length > 8 && <Find value={query} set={setQuery} label="Buscar" />}
        </>
      }
    >
      {!shown.length ? (
        <Nothing>
          {all.length ? 'Nenhuma conversa neste filtro.' : 'Nenhuma conversa neste projeto ainda.'}
        </Nothing>
      ) : (
        <div className="grid min-h-0 flex-1 gap-5 @min-[560px]:grid-cols-[1.45fr_1fr]">
          <div className={scroll}>
            {shown.slice(0, cap).map((s) => (
              <button
                key={s.uid}
                type="button"
                data-session={s.uid}
                aria-pressed={current?.uid === s.uid}
                title={s.title}
                onClick={() => {
                  pick(s.uid);
                  // sem lugar para a ficha ao lado, a conversa abre direto
                  if (reader.current && !reader.current.offsetParent) onChat(s.uid);
                }}
                onDoubleClick={() => onChat(s.uid)}
                className={cx(line, 'cursor-pointer hover:bg-paper-hover aria-pressed:bg-card')}
              >
                <i className="h-2 w-2 shrink-0 rounded-full" style={{ background: HARNESS[s.tool] }} />
                <span className="min-w-0 flex-1 truncate">{s.title}</span>
                {s.favorite && (
                  <Star className="h-3 w-3 shrink-0 fill-current text-terracotta" aria-label="Favorita" />
                )}
                {waits.includes(s.uid) ? (
                  <span className="shrink-0 text-[12px] font-medium text-terracotta">espera você</span>
                ) : (
                  <span className={cx(quiet, 'shrink-0')}>{ago(s.updatedAt)}</span>
                )}
              </button>
            ))}
            <More left={shown.length - cap} onClick={() => setCap(cap + 40)} />
          </div>
          {current && (
            <aside
              ref={reader}
              data-chat-card
              className="hidden min-h-0 flex-col border-l border-line pl-5 @min-[560px]:flex"
            >
              <p className={cx(quiet, 'm-0')}>
                {[current.tool, current.model, ago(current.updatedAt)].filter(Boolean).join(' · ')}
              </p>
              <h4 className="mb-0 mt-1.5 font-editorial text-[18px] font-normal leading-[1.25] text-ink line-clamp-4 [overflow-wrap:anywhere]">
                {current.title}
              </h4>
              <p className="mb-0 mt-2 min-h-0 overflow-y-auto text-[13px] leading-[1.5] text-ink-soft [overflow-wrap:anywhere] [scrollbar-width:thin]">
                {about || 'Sem resumo ainda. Abra a conversa para ler o histórico.'}
              </p>
              <div className="mt-3 flex shrink-0 flex-wrap gap-1.5">
                <Button size="sm" variant="primary" onClick={() => onChat(current.uid)}>
                  Ler conversa
                </Button>
                {!current.recovered &&
                  !current.desktopOnly &&
                  current.tool !== 'Pi' &&
                  !(current.tool === 'Antigravity' && !current.cli) && (
                    <Button
                      size="sm"
                      title="Continua no Chat do Bordo"
                      onClick={() => void resumeSession(current)}
                    >
                      <MessageSquare className="h-3.5 w-3.5" /> Responder
                    </Button>
                  )}
                {!restricted && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void openOriginThread(current.tool, current.id, current.desktopId).then((r) =>
                        useBordoStore.getState().notify(r.message),
                      )
                    }
                  >
                    Abrir no {current.tool} <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  aria-pressed={!!current.favorite}
                  onClick={() => void favorite(current)}
                >
                  <Star className={cx('h-3.5 w-3.5', current.favorite && 'fill-current text-terracotta')} />
                  {current.favorite ? 'Favorita' : 'Favoritar'}
                </Button>
              </div>
              {restricted && <p className={cx(quiet, 'mb-0 mt-2')}>{restricted}</p>}
              {days.some(Boolean) && (
                <div className="mt-auto flex shrink-0 items-center justify-between pt-3">
                  <span className={quiet}>Últimos 14 dias</span>
                  <ActivityStrip14d values={days} />
                </div>
              )}
            </aside>
          )}
        </div>
      )}
    </Sheet>
  );
}

// --- Entregas --------------------------------------------------------------------------------------------

const KIND: Record<string, string> = {
  image: 'Imagem',
  doc: 'Documento',
  audio: 'Áudio',
  code: 'Código',
  pdf: 'PDF',
  html: 'Página',
  video: 'Vídeo',
};
type Shelf = 'all' | 'review' | 'approved' | 'favorite';
const SHELVES: Array<[Shelf, string]> = [
  ['all', 'Todas'],
  ['review', 'Em revisão'],
  ['approved', 'Aprovadas'],
  ['favorite', 'Favoritas'],
];

export function VillageDeliverables({ project }: { project: Project }) {
  const deliverables = useBordoStore((s) => s.dataset.deliverables);
  const approve = useBordoStore((s) => s.toggleDeliverableApproved);
  const favorite = useBordoStore((s) => s.toggleDeliverableFavorite);
  const [shelf, setShelf] = useState<Shelf>('all');
  const [query, setQuery] = useState('');
  const [cap, setCap] = useState(24);
  const all = useMemo(
    () =>
      deliverables
        .filter((d) => d.projectId === project.id)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) as IndexedDelivery[],
    [deliverables, project.id],
  );
  const on = (s: Shelf) =>
    all.filter((d) =>
      s === 'all' ? true : s === 'review' ? !d.approved : s === 'approved' ? d.approved : d.favorite,
    );
  const shown = on(shelf).filter((d) => fold(d.title).includes(fold(query.trim())));
  return (
    <Sheet
      title="Entregas"
      count={all.length}
      tools={
        all.length > 0 && (
          <>
            {SHELVES.map(([id, name]) => (
              <Chip key={id} on={shelf === id} onClick={() => setShelf(id)}>
                {name}
                {id !== 'all' && <span className="tabular-nums opacity-70">{on(id).length}</span>}
              </Chip>
            ))}
            {all.length > 12 && <Find value={query} set={setQuery} label="Buscar" />}
          </>
        )
      }
    >
      {!shown.length ? (
        <Nothing>{all.length ? 'Nada nesta prateleira.' : 'Nenhuma entrega neste projeto ainda.'}</Nothing>
      ) : (
        <div className={scroll}>
          <div
            className="grid gap-3"
            style={{
              gridTemplateColumns: `repeat(auto-fill,minmax(${shown.length <= 6 ? 210 : 150}px,1fr))`,
            }}
          >
            {shown.slice(0, cap).map((d) => (
              <article
                key={d.id}
                data-delivery={d.id}
                className="min-w-0 rounded-[8px] border border-line bg-card p-1.5"
              >
                <button
                  type="button"
                  title={`Ver ${d.title}`}
                  onClick={() => openQuickLook(d.path)}
                  className="block w-full cursor-pointer text-left"
                >
                  <Cover file={d} />
                  <span className="mt-1.5 block px-1 text-[13px] leading-[1.3] text-ink line-clamp-2 [overflow-wrap:anywhere]">
                    {d.title}
                  </span>
                </button>
                <div className="flex items-center gap-0.5 pl-1">
                  <span className={cx(quiet, 'min-w-0 flex-1 truncate')}>
                    {KIND[d.kind] ?? d.kind} · {ago(d.updatedAt)}
                  </span>
                  <button
                    type="button"
                    aria-pressed={!!d.favorite}
                    aria-label={`Favoritar ${d.title}`}
                    title={d.favorite ? 'Tirar das favoritas' : 'Favoritar'}
                    onClick={() => favorite(d.id)}
                    className="cursor-pointer rounded-[5px] p-1 text-ink-quiet hover:bg-paper-hover aria-pressed:text-terracotta"
                  >
                    <Star className={cx('h-3.5 w-3.5', d.favorite && 'fill-current')} />
                  </button>
                  <button
                    type="button"
                    aria-pressed={!!d.approved}
                    aria-label={`Aprovar ${d.title}`}
                    title={d.approved ? 'Remover aprovação' : 'Aprovar esta versão'}
                    onClick={() => approve(d.id)}
                    className="cursor-pointer rounded-[5px] p-1 text-ink-quiet hover:bg-paper-hover aria-pressed:bg-moss aria-pressed:text-white"
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={2.6} />
                  </button>
                </div>
              </article>
            ))}
          </div>
          <More left={shown.length - cap} onClick={() => setCap(cap + 24)} />
        </div>
      )}
    </Sheet>
  );
}

// --- Arquivos --------------------------------------------------------------------------------------------

const BUILD = new Set(['node_modules', 'dist', 'build', 'out', '__pycache__']);
/** Pastas antes de arquivos; ocultos e pastas geradas só quando pedidos. */
export function folderRows(rows: InsideFolderItem[], hidden: boolean): InsideFolderItem[] {
  return rows
    .filter((r) => hidden || !(r.name.startsWith('.') || BUILD.has(r.name)))
    .sort(
      (a, b) =>
        Number(b.isDirectory) - Number(a.isDirectory) ||
        a.name.localeCompare(b.name, 'pt-BR', { numeric: true }),
    );
}

export function VillageFiles({ project }: { project: Project & { roots?: string[] } }) {
  const roots = project.roots?.length ? project.roots : project.root.startsWith('/') ? [project.root] : [];
  const [stack, setStack] = useState<string[]>(roots.slice(0, 1));
  const [rows, setRows] = useState<InsideFolderItem[]>();
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [hidden, setHidden] = useState(false);
  const path = stack.at(-1);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setRows(undefined);
    setError('');
    setQuery('');
    void invokeNative<{ rows?: InsideFolderItem[]; error?: string }>('listFolder', {
      path,
      details: true,
    }).then((r) => {
      if (!live) return;
      setRows(r?.rows ?? []);
      if (!r?.rows) setError(r?.error || 'Pasta indisponível agora.');
    });
    return () => {
      live = false;
    };
  }, [path]);
  const listed = rows ? folderRows(rows, hidden) : [];
  const shown = listed.filter((r) => fold(r.name).includes(fold(query.trim())));
  const concealed = rows ? rows.length - folderRows(rows, false).length : 0;
  return (
    <Sheet
      title="Arquivos"
      count={rows && path ? listed.length : undefined}
      tools={
        path && (
          <>
            {concealed > 0 && (
              <Chip on={hidden} onClick={() => setHidden(!hidden)}>
                Ocultos <span className="tabular-nums opacity-70">{concealed}</span>
              </Chip>
            )}
            {listed.length > 8 && <Find value={query} set={setQuery} label="Filtrar pasta" />}
            <Button size="sm" variant="ghost" onClick={() => revealInFinder(path)}>
              Finder <ArrowUpRight className="h-3.5 w-3.5" />
            </Button>
          </>
        )
      }
    >
      {!path ? (
        <Nothing>Este projeto não tem pasta neste Mac.</Nothing>
      ) : (
        <>
          <nav aria-label="Caminho" className="flex shrink-0 flex-wrap items-center gap-0.5 text-[12.5px]">
            {roots.length > 1 && stack.length === 1
              ? roots.map((r) => (
                  <Chip key={r} on={stack[0] === r} onClick={() => setStack([r])}>
                    {r.split('/').at(-1)}
                  </Chip>
                ))
              : stack.map((p, i) => (
                  <React.Fragment key={p}>
                    {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-ink-quiet" />}
                    <button
                      type="button"
                      aria-current={i === stack.length - 1 ? 'page' : undefined}
                      onClick={() => setStack(stack.slice(0, i + 1))}
                      className="cursor-pointer rounded-[5px] px-1.5 py-0.5 text-moss-text hover:bg-paper-hover aria-[current=page]:font-medium aria-[current=page]:text-ink"
                    >
                      {p.split('/').at(-1)}
                    </button>
                  </React.Fragment>
                ))}
          </nav>
          <div className={scroll}>
            {!rows ? (
              <p role="status" className={quiet}>
                Lendo a pasta…
              </p>
            ) : error || !shown.length ? (
              <Nothing>{error || (query ? 'Nenhum arquivo com esse nome.' : 'Pasta vazia.')}</Nothing>
            ) : (
              <div className="grid gap-x-4 @min-[560px]:grid-cols-2">
                {shown.slice(0, 200).map((r) => (
                  <div key={r.path} data-file={r.name} className={cx(line, 'hover:bg-paper-hover')}>
                    <button
                      type="button"
                      title={r.isDirectory ? `Entrar em ${r.name}` : `Ver ${r.name}`}
                      onClick={() => (r.isDirectory ? setStack([...stack, r.path]) : openQuickLook(r.path))}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                    >
                      {r.isDirectory ? (
                        <Folder
                          className="h-4 w-4 shrink-0 fill-[#e2b75e] text-[#a97c2c]"
                          strokeWidth={1.5}
                        />
                      ) : (
                        <FileText className="h-4 w-4 shrink-0 text-ink-quiet" strokeWidth={1.6} />
                      )}
                      <span className="min-w-0 flex-1 truncate">{r.name}</span>
                      <span className={cx(quiet, 'shrink-0 tabular-nums')}>
                        {r.isDirectory ? (r.items != null ? `${r.items} itens` : '') : labelSize(r.size)}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Mostrar ${r.name} no Finder`}
                      title="Mostrar no Finder"
                      onClick={() => revealInFinder(r.path)}
                      className="shrink-0 cursor-pointer rounded-[4px] p-0.5 text-ink-quiet opacity-0 hover:text-ink focus-visible:opacity-100 group-hover/r:opacity-100"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </Sheet>
  );
}

// --- Ambiente --------------------------------------------------------------------------------------------

const mib = (n: number) =>
  n >= 1024 ? `${(n / 1024).toFixed(1).replace('.', ',')} GB` : `${Math.round(n)} MB`;

export function VillageEnvironment({ project }: { project: Project }) {
  const env = useBordoStore((s) => s.dataset.environment);
  const [open, setOpen] = useState<string>();
  const processes = env.processes
    .filter((p) => p.projectId === project.id)
    .sort((a, b) => b.rssMiB - a.rssMiB);
  const trees = env.worktrees.filter((w) => w.projectId === project.id) as Array<
    (typeof env.worktrees)[number] & { main?: boolean; locked?: boolean }
  >;
  const top = Math.max(1, ...processes.map((p) => p.rssMiB));
  const used = env.diskTotalGiB ? 1 - env.diskFreeGiB / env.diskTotalGiB : 0;
  const toggle = (id: string) => setOpen(open === id ? undefined : id);
  return (
    <Sheet
      title="Ambiente"
      count={
        env.sampledAt
          ? `medido ${ago(env.sampledAt)} às ${new Date(env.sampledAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
          : undefined
      }
      tools={
        <Button
          size="sm"
          disabled={!!project.private}
          title="Abre uma conversa no Chat e envia o pedido ao Hermes"
          onClick={() => investigatePerformance(project)}
        >
          <Activity className="h-3.5 w-3.5" /> Investigar com Hermes
        </Button>
      }
    >
      <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto @min-[560px]:grid-cols-[1.35fr_1fr] @min-[560px]:content-stretch @min-[560px]:overflow-hidden">
        <section aria-label="Processos" className="flex flex-col @min-[560px]:min-h-0">
          <h4 className="m-0 mb-1 px-2 text-[13px] font-semibold text-ink">
            Rodando agora{' '}
            <span className="font-normal text-ink-quiet">
              {processes.length
                ? `${processes.length} · ${mib(processes.reduce((a, p) => a + p.rssMiB, 0))} de memória`
                : ''}
            </span>
          </h4>
          <div className={wide}>
            {!processes.length && <Nothing>Nenhum processo deste projeto está rodando.</Nothing>}
            {processes.map((p) => {
              const id = `p${p.pid}`;
              return (
                <div key={p.pid} data-process={p.pid} className="rounded-[6px] hover:bg-paper-hover">
                  <button
                    type="button"
                    aria-expanded={open === id}
                    onClick={() => toggle(id)}
                    className={cx(line, 'cursor-pointer flex-wrap')}
                  >
                    <span className="min-w-0 flex-1 truncate" title={p.command}>
                      {p.name}
                      {p.cwd && <span className="text-ink-quiet"> em {p.cwd.split('/').at(-1)}</span>}
                    </span>
                    {p.ports.length > 0 && (
                      <span className="shrink-0 rounded-[4px] bg-moss-wash px-1.5 text-[12px] tabular-nums text-moss-deep">
                        :{p.ports.slice(0, 2).join(' :')}
                      </span>
                    )}
                    <span className={cx(quiet, 'w-[104px] shrink-0 text-right tabular-nums')}>
                      {mib(p.rssMiB)} · {Math.round(p.cpuPercent)}%
                    </span>
                    <span className="h-1 w-full overflow-hidden rounded-full bg-paper-sunk">
                      <span
                        className={cx(
                          'block h-full rounded-full',
                          p.cpuPercent > 80 ? 'bg-terracotta' : 'bg-moss',
                        )}
                        style={{ width: `${Math.max(2, (p.rssMiB / top) * 100)}%` }}
                      />
                    </span>
                  </button>
                  {open === id && (
                    <div className="space-y-2 px-2 pb-2 text-[12.5px] text-ink-soft [overflow-wrap:anywhere]">
                      <p className="m-0">
                        PID {p.pid}
                        {p.cwd ? ` · ${p.cwd}` : ''}
                      </p>
                      {p.ports.length === 1 ? (
                        <Verify target={{ op: 'port', pid: String(p.pid), port: String(p.ports[0]) }} />
                      ) : (
                        <p className="m-0 text-ink-quiet">O Bordo só para processos com uma porta própria.</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
        <section aria-label="Cópias de trabalho" className="flex flex-col @min-[560px]:min-h-0">
          {env.diskTotalGiB > 0 && (
            <div className="mb-3 px-2">
              <div className="flex items-baseline justify-between text-[13px]">
                <h4 className="m-0 font-semibold text-ink">Disco do Mac</h4>
                <span className={env.diskFreeGiB < 20 ? 'text-danger' : 'text-ink-quiet'}>
                  {Math.round(env.diskFreeGiB)} GB livres
                </span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-paper-sunk">
                <div
                  className={cx('h-full rounded-full', env.diskFreeGiB < 20 ? 'bg-danger' : 'bg-moss')}
                  style={{ width: `${used * 100}%` }}
                />
              </div>
            </div>
          )}
          <h4 className="m-0 mb-1 px-2 text-[13px] font-semibold text-ink">
            Cópias de trabalho <span className="font-normal text-ink-quiet">{trees.length || ''}</span>
          </h4>
          <div className={wide}>
            {!trees.length && <Nothing>Nenhuma cópia Git deste projeto.</Nothing>}
            {trees.map((t) => {
              const id = `t${t.path}`;
              const [state, warn] = t.orphan
                ? ['órfã', true]
                : t.dirty == null
                  ? ['não verificada', false]
                  : t.dirty
                    ? ['com alterações', true]
                    : ['limpa', false];
              return (
                <div key={t.path} data-tree={t.path} className="rounded-[6px] hover:bg-paper-hover">
                  <button
                    type="button"
                    aria-expanded={open === id}
                    title={t.path}
                    onClick={() => toggle(id)}
                    className={cx(line, 'cursor-pointer')}
                  >
                    <GitBranch className="h-3.5 w-3.5 shrink-0 text-ink-quiet" />
                    <span className="min-w-0 flex-1 truncate">{t.branch}</span>
                    <span className={cx('shrink-0 text-[12px]', warn ? 'text-terracotta' : 'text-ink-quiet')}>
                      {state}
                    </span>
                  </button>
                  {open === id && (
                    <div className="space-y-2 px-2 pb-2 text-[12.5px] text-ink-soft [overflow-wrap:anywhere]">
                      <p className="m-0">{t.path}</p>
                      <div className="flex flex-wrap items-start gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => revealInFinder(t.path)}>
                          Finder <ArrowUpRight className="h-3.5 w-3.5" />
                        </Button>
                        {!t.main && !t.orphan && !t.locked && (
                          <Verify target={{ op: 'tree', path: t.path }} />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </Sheet>
  );
}

// --- Memória ---------------------------------------------------------------------------------------------

type Lens = 'all' | 'decision' | 'commit' | 'other';
const lensOf = (f: MemoryFact): Lens => (f.kind === 'decision' || f.kind === 'commit' ? f.kind : 'other');
const LENSES: Array<[Lens, string]> = [
  ['all', 'Tudo'],
  ['decision', 'Decisões'],
  ['commit', 'Commits'],
  ['other', 'Registros'],
];
const monthOf = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Sem data';
  const m = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return m[0]!.toUpperCase() + m.slice(1);
};
/** Fatos do mais novo para o mais antigo, em grupos de mês. */
export function byMonth(facts: MemoryFact[]): Array<[string, MemoryFact[]]> {
  const groups = new Map<string, MemoryFact[]>();
  for (const f of [...facts].sort((a, b) => (b.validFrom ?? '').localeCompare(a.validFrom ?? ''))) {
    const m = monthOf(f.validFrom);
    groups.set(m, [...(groups.get(m) ?? []), f]);
  }
  return [...groups];
}

export function VillageMemory({ project }: { project: Project }) {
  const facts = useBordoStore((s) => s.dataset.memoryFacts);
  const registerDecision = useBordoStore((s) => s.registerDecision);
  const [lens, setLens] = useState<Lens>('all');
  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const [open, setOpen] = useState<string>();
  const [cap, setCap] = useState(60);
  const all = useMemo(() => facts.filter((f) => f.projectId === project.id), [facts, project.id]);
  const shown = all.filter(
    (f) =>
      (lens === 'all' || lensOf(f) === lens) &&
      fold(`${f.title} ${f.detail ?? ''}`).includes(fold(query.trim())),
  );
  const newest = [...shown]
    .sort((a, b) => (b.validFrom ?? '').localeCompare(a.validFrom ?? ''))
    .slice(0, cap);
  return (
    <Sheet
      title="Memória"
      count={all.length}
      tools={
        <>
          {LENSES.filter(([id]) => id === 'all' || all.some((f) => lensOf(f) === id)).map(([id, name]) => (
            <Chip key={id} on={lens === id} onClick={() => setLens(id)}>
              {name}
            </Chip>
          ))}
          {all.length > 8 && <Find value={query} set={setQuery} label="Buscar" />}
        </>
      }
    >
      <form
        className="flex shrink-0 gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const title = text.trim();
          if (!title) return;
          registerDecision({ projectId: project.id, title, detail: '', source: 'Vila do Atlas' });
          setText('');
          setLens('all');
          setQuery('');
        }}
      >
        <input
          value={text}
          aria-label="Decisão"
          placeholder="Registrar uma decisão deste projeto…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || !text) return;
            e.stopPropagation();
            setText('');
          }}
          className="min-w-0 flex-1 rounded-[6px] border border-line-input bg-card px-2.5 py-1.5 text-[13px] text-ink"
        />
        <Button size="sm" variant="primary" type="submit" disabled={!text.trim()}>
          Registrar
        </Button>
      </form>
      <div className={scroll}>
        {!shown.length && (
          <Nothing>
            {all.length
              ? 'Nada neste filtro.'
              : 'Nada registrado ainda. A primeira decisão começa a história.'}
          </Nothing>
        )}
        {byMonth(newest).map(([month, list]) => (
          <section key={month} aria-label={month}>
            <h4 className="m-0 px-2 pb-1 pt-2 text-[12px] font-semibold text-ink-quiet">{month}</h4>
            <ol className="m-0 list-none p-0">
              {list.map((f) => (
                <li key={f.id} data-fact={f.id}>
                  <button
                    type="button"
                    aria-expanded={open === f.id}
                    title={f.title}
                    onClick={() => setOpen(open === f.id ? undefined : f.id)}
                    className={cx(line, 'cursor-pointer hover:bg-paper-hover')}
                  >
                    <span className={cx(quiet, 'w-6 shrink-0 text-right tabular-nums')}>
                      {f.validFrom ? new Date(f.validFrom).getDate() || '' : ''}
                    </span>
                    <i
                      className={cx(
                        'h-2 w-2 shrink-0 rounded-full',
                        f.kind === 'decision'
                          ? 'bg-terracotta'
                          : f.kind === 'commit'
                            ? 'bg-moss'
                            : 'border border-ink-quiet',
                      )}
                    />
                    <span
                      className={cx(
                        'min-w-0 flex-1',
                        open === f.id ? '[overflow-wrap:anywhere]' : 'truncate',
                      )}
                    >
                      {f.title}
                    </span>
                    {f.kind === 'decision' && (
                      <span className="shrink-0 text-[12px] text-terracotta">decisão</span>
                    )}
                  </button>
                  {open === f.id && (
                    <div className="space-y-1.5 pb-2 pl-[52px] pr-2 text-[12.5px] leading-[1.5] text-ink-soft [overflow-wrap:anywhere]">
                      {f.detail && <p className="m-0 whitespace-pre-wrap">{f.detail.slice(0, 900)}</p>}
                      <p className="m-0 flex flex-wrap items-center gap-2 text-ink-quiet">
                        {f.source} · {ago(f.validFrom)} <ProvenanceTag provenance={f.provenance} />
                      </p>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </section>
        ))}
        <More left={shown.length - newest.length} onClick={() => setCap(cap + 60)} />
      </div>
    </Sheet>
  );
}
