import React, { useMemo, useState, useRef, useEffect } from 'react';
import { FileText, Star, Sparkles, X } from 'lucide-react';
import type { SessionRecord } from '@bordo/domain';
import type { IndexedDelivery as FileItem } from '../chat/deliveries';
import { Badge, Button, Frame, EmptyState, PillFilter, cx } from '@bordo/ui';
import { useBordoStore } from '../../store/useBordoStore';
import { invokeNative, openQuickLook, revealInFinder } from '../../bridge/client';
import { Filter, Sections, field, fold, stamp, labelSize, useSaved } from './LibraryTools';

type Group = { nome: string; motivo: string; paths: string[] };
const types: Record<string, string> = {
  image: 'Imagens',
  doc: 'Documentos',
  audio: 'Áudio',
  code: 'Código',
  pdf: 'PDF',
  html: 'HTML',
  video: 'Vídeo',
};
const thumbCache = new Map<string, string>();
const requests: Array<() => Promise<void>> = [];
let running = 0;
function drain() {
  while (running < 2 && requests.length) {
    running++;
    void requests.shift()!().finally(() => {
      running--;
      drain();
    });
  }
}
export function Cover({ file: f }: { file: FileItem }) {
  const ref = useRef<HTMLDivElement>(null);
  const cacheKey = f.path + '-' + (f.contentId || f.changeStamp || f.updatedAt);
  const [src, set] = useState(thumbCache.get(cacheKey));
  useEffect(() => {
    const el = ref.current;
    if (!el || !window.IntersectionObserver || src) return;
    let live = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      requests.push(async () => {
        if (!live) return;
        const data =
          thumbCache.get(cacheKey) ??
          (await invokeNative<{ dataUrl?: string }>('thumbnail', { path: f.path }, 9000))?.dataUrl;
        if (!live || !data?.startsWith('data:image/')) return;
        if (thumbCache.size > 75) thumbCache.delete(thumbCache.keys().next().value!);
        thumbCache.set(cacheKey, data);
        set(data);
      });
      drain();
    });
    observer.observe(el);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [cacheKey, f.path, src]);
  return (
    <div
      ref={ref}
      className="bg-paper-sunk rounded-md h-28 flex items-center justify-center text-moss overflow-hidden"
    >
      {src ? (
        <img src={src} className="object-contain h-full w-full" alt="" />
      ) : (
        <FileText size={28} strokeWidth={1.4} />
      )}
    </div>
  );
}
const family = (d: FileItem & { family?: string }) =>
  d.family ||
  d.path
    .toLowerCase()
    .replace(
      /[-_. ]+(?:v(?:ers[aã]o)?\s*)?\d+(?:[._-]\d+)*|[-_ ]+(?:final|revisado|rascunho|c[oó]pia)(?=\.[^.]+$)/g,
      '',
    );
const defaultFilters = { kind: '', status: '', project: '', collection: '', order: 'recent' };
export function DeliverablesView({ projectId }: { projectId?: string }) {
  const { dataset, toggleDeliverableApproved, toggleDeliverableFavorite, notify, navigate } =
    useBordoStore();
  const [f, set] = useState(defaultFilters);
  const [q, search] = useState('');
  const [mode, setMode] = useSaved('library:mode', 'grid');
  const [cap, more] = useState(30);
  const [id, select] = useState('');
  const [compare, pair] = useState('');
  const [busy, wait] = useState(false);
  const [suggestedGroups, setGroups] = useSaved<Group[]>('library:groups', []);
  const comparisonRequest=useBordoStore(s=>s.deliveryComparison);
  const [report,setReport]=useState('');
  useEffect(()=>{
    if(!comparisonRequest||projectId)return;
    set(defaultFilters);
    search('');
    select(comparisonRequest.second);
    pair(comparisonRequest.first);
    setReport(comparisonRequest.report);
    useBordoStore.setState({deliveryComparison:undefined});
  },[comparisonRequest,projectId]);
  const all = useMemo(
    () => dataset.deliverables.filter((d) => !projectId || d.projectId === projectId),
    [dataset.deliverables, projectId],
  );
  const groups = useMemo(() => {
    const saved = new Map<string,Group>();
    for (const row of all as FileItem[]) {
      if (!row.savedCollection) continue;
      const key=row.savedCollection;
      if(!saved.has(key)) saved.set(key,{nome:key,motivo:'Coleção salva no Bordo',paths:[]});
      saved.get(key)!.paths.push(row.path);
    }
    return [...saved.values(),...suggestedGroups.filter(g=>!saved.has(g.nome))];
  },[all,suggestedGroups]);
  const mentions = useMemo(() => {
    const map = new Map<string, SessionRecord[]>();
    for (const s of dataset.sessions)
      for (const path of s.refs ?? []) {
        if (!map.has(path)) map.set(path, []);
        map.get(path)!.push(s);
      }
    return map;
  }, [dataset.sessions]);
  const versions = useMemo(() => {
    const map = new Map<string, FileItem[]>();
    for (const d of all) {
      const key = family(d);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(d);
    }
    return map;
  }, [all]);
  const items = useMemo(() => {
    const paths = groups.find((g) => g.nome === f.collection)?.paths;
    return all
      .filter(
        (d) =>
          (!f.kind || f.kind === d.kind) &&
          (!f.project || d.projectId === f.project) &&
          (!paths || paths.includes(d.path)) &&
          (!q ||
            fold(
              [d.title, d.path, d.projectName, ...(mentions.get(d.path) ?? []).map((s) => s.title)].join(
                ' ',
              ),
            ).includes(fold(q))) &&
          (!f.status ||
            (f.status === 'approved' && d.approved) ||
            (f.status === 'pending' && !d.approved) ||
            (f.status === 'fav' && d.favorite) ||
            (f.status === 'linked' && mentions.has(d.path)) ||
            (f.status === 'versions' && (versions.get(family(d))?.length ?? 0) > 1)),
      )
      .sort((a, b) =>
        f.order === 'name'
          ? a.title.localeCompare(b.title, 'pt-BR')
          : f.order === 'size'
            ? (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0)
            : b.updatedAt.localeCompare(a.updatedAt),
      );
  }, [all, f, groups, q, versions, mentions]);
  const current:FileItem|undefined = items.find((d) => d.id === id);
  const comparison = all.find((d) => d.id === compare);
  const pick = (id: string) => {
    select(id);
    setReport('');
    pair('');
  };
  const adjust = (key: keyof typeof f) => (val: string) => {
    set((prev) => ({ ...prev, [key]: val }));
    more(30);
    pick('');
  };
  const projects = [...new Map(all.map((d) => [d.projectId, d.projectName])).entries()].sort((a, b) =>
    a[1].localeCompare(b[1], 'pt-BR'),
  );
  const group = async () => {
    const eligible = items
      .filter((d) => dataset.projects.some((p) => p.id === d.projectId && !p.private))
      .slice(0, 45);
    if (eligible.length < 2) return notify('Selecione ao menos duas entregas de projetos não privados.');
    wait(true);
    const res = await invokeNative<{ groups?: Group[]; error?: string }>(
      'semanticGroup',
      {
        items: eligible.map((d) => ({
          name: d.title,
          path: d.path,
          project: d.projectName,
          kind: d.kind,
        })),
      },
      95000,
    );
    wait(false);
    if (!res?.groups?.length)
      return notify(res?.error || 'Sem coleções propostas. Confira a conexão do Hermes.');
    const fresh = res.groups;
    setGroups([...fresh, ...suggestedGroups.filter((g) => !fresh.some((h) => g.nome === h.nome))].slice(0, 80));
    set({ ...f, collection: fresh[0]!.nome });
    pick('');
  };
  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,select,button,textarea,[contenteditable]')) return;
      const i = items.indexOf(current);
      if (e.key === 'Escape') pick('');
      if (e.key === ' ') {
        e.preventDefault();
        openQuickLook(current.path);
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        pick(items[(items.length + i + (e.key === 'ArrowLeft' ? -1 : 1)) % items.length]!.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, items]);
  function inspect(d: FileItem) {
    return (
      <button
        type="button"
        className="w-full text-left cursor-pointer"
        onClick={() => openQuickLook(d.path)}
      >
        <Cover key={d.id + d.updatedAt} file={d} />
        <span className="block mt-1 text-xs">
          {d.title} · {stamp(d.updatedAt)} · {labelSize(d.sizeBytes)}
        </span>
      </button>
    );
  }
  const approvedCount = all.filter((d) => d.approved).length;
  const approvedPct = all.length ? Math.round((approvedCount / all.length) * 100) : 0;
  const kindCounts = Object.entries(types)
    .map(([k, lbl]) => ({ key: k, label: lbl, count: all.filter((d) => d.kind === k).length }))
    .filter((x) => x.count > 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {!projectId && <h1 className="font-editorial text-[30px]">Entregas</h1>}
        <span className="mr-auto text-xs text-muted">
          {items.length} arquivos · {items.filter((d) => d.approved).length} aprovados
        </span>
        <input
          className={field}
          type="search"
          aria-label="Buscar nas entregas"
          value={q}
          onChange={(e) => {
            search(e.target.value);
            more(30);
          }}
          placeholder="Nome, pasta ou sessão…"
        />
        <PillFilter active={mode === 'grid'} onClick={() => setMode('grid')}>
          Galeria
        </PillFilter>
        <PillFilter active={mode === 'list'} onClick={() => setMode('list')}>
          Lista
        </PillFilter>
      </div>
      {all.length > 0 && (
        <section className="rounded-[10px] border border-line bg-card p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
            <span className="text-ink-soft">
              <strong className="text-moss">{approvedCount} aprovadas</strong> ({approvedPct}%) ·{' '}
              {all.length - approvedCount} em revisão
            </span>
            <div className="flex flex-wrap gap-1.5">
              {kindCounts.map((kc) => (
                <button
                  key={kc.key}
                  type="button"
                  onClick={() => adjust('kind')(f.kind === kc.key ? '' : kc.key)}
                  className={cx(
                    'rounded-full border px-2 py-0.5 text-[10.5px] font-mono cursor-pointer transition-colors',
                    f.kind === kc.key
                      ? 'border-moss bg-moss-wash text-foreground font-semibold'
                      : 'border-line bg-paper text-ink-quiet hover:text-foreground',
                  )}
                >
                  {kc.label} {kc.count}
                </button>
              ))}
            </div>
          </div>
          <div className="h-[6px] rounded-full bg-paper-sunk overflow-hidden">
            <div style={{ width: `${approvedPct}%` }} className="h-full bg-moss rounded-full" />
          </div>
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!projectId && (
          <Filter
            label="Projeto"
            value={f.project}
            set={adjust('project')}
            options={[['', 'Todos os projetos'], ...projects]}
          />
        )}
        <Filter
          label="Formato"
          value={f.kind}
          set={adjust('kind')}
          options={['', ...new Set(all.map((d) => d.kind))].map((k) => [
            k,
            types[k] || k || 'Todos os tipos',
          ])}
        />
        <Filter
          label="Estado"
          value={f.status}
          set={adjust('status')}
          options={[
            ['', 'Todos os estados'],
            ['approved', 'Aprovadas'],
            ['pending', 'Sem aprovação'],
            ['fav', 'Favoritas'],
            ['linked', 'Citadas em sessões'],
            ['versions', 'Com versões'],
          ]}
        />
        <Filter
          label="Ordenação"
          value={f.order}
          set={adjust('order')}
          options={[
            ['recent', 'Mais recentes'],
            ['name', 'Nome'],
            ['size', 'Maior tamanho'],
          ]}
        />
        {!!groups.length && (
          <Filter
            label="Coleção"
            value={f.collection}
            set={adjust('collection')}
            options={['', ...groups.map((g) => g.nome)].map((t) => [t, t || 'Todas as coleções'])}
          />
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            set(defaultFilters);
            search('');
            pick('');
            more(30);
          }}
        >
          Limpar
        </Button>
        <Button
          size="sm"
          disabled={busy || items.length < 2}
          title="Envia apenas nomes, tipos e projetos das primeiras 45 entregas elegíveis"
          onClick={() => void group()}
        >
          <Sparkles size={14} />
          {busy ? 'Agrupando…' : 'Agrupar com DeepSeek'}
        </Button>
      </div>
      {f.collection && (
        <p className="text-xs text-ink-quiet">{groups.find((g) => g.nome === f.collection)?.motivo}</p>
      )}
      <Sections
        detail={
          current && (
            <Frame>
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-editorial text-xl">{current.title}</h2>
                <Button size="sm" variant="ghost" aria-label="Fechar entrega" onClick={() => pick('')}>
                  <X size={15} />
                </Button>
              </div>
              <div className="flex flex-wrap gap-1 items-center my-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    pick(items[(items.indexOf(current) + items.length - 1) % items.length]!.id)
                  }
                >
                  ← Anterior
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => pick(items[(items.indexOf(current) + 1) % items.length]!.id)}
                >
                  Próxima →
                </Button>
                {comparison && (
                  <Button size="sm" onClick={() => pair('')}>
                    Sair da comparação
                  </Button>
                )}
              </div>
              <div className={cx('grid gap-2', comparison && 'grid-cols-2')}>
                {comparison && inspect(comparison)}
                {inspect(current)}
              </div>
              <div className="flex flex-wrap gap-2 my-3">
                <Button variant="primary" size="sm" onClick={() => openQuickLook(current.path)}>
                  Prévia rápida
                </Button>
                <Button size="sm" onClick={() => void invokeNative('openFile', { path: current.path })}>
                  Abrir
                </Button>
                <Button size="sm" onClick={() => revealInFinder(current.path)}>
                  Finder
                </Button>
                <Button size="sm" onClick={() => toggleDeliverableApproved(current.id)}>
                  {current.approved ? 'Remover aprovação' : 'Aprovar versão'}
                </Button>
                <Button size="sm" onClick={() => toggleDeliverableFavorite(current.id)}>
                  <Star size={13} fill={current.favorite ? 'currentColor' : 'none'} />
                  {current.favorite ? 'Favorita' : 'Favoritar'}
                </Button>
              </div>
              {comparison && report && <p className="text-xs whitespace-pre-wrap break-words my-2">{report}</p>}
              {current.approvedAt && current.approved && <p className="text-xs my-2">Aprovação conferida · {stamp(current.approvedAt)}</p>}
              {current.legacyApproval && !current.approved && <p className="text-xs my-2">Registro antigo sem confirmação por conteúdo. Confira esta versão antes de aprovar.</p>}
              {current.savedCollection && <p className="text-xs my-2">Coleção · {current.savedCollection}</p>}
              <p className="text-xs font-mono break-all select-text">{current.path}</p>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('project', { projectId: current.projectId })}
              >
                {current.projectName} ↗
              </Button>
              {(versions.get(family(current))?.length ?? 0) > 1 && (
                <details open className="text-xs my-2">
                  <summary>Comparar versões prováveis</summary>
                  {versions
                    .get(family(current))
                    ?.filter((d) => d !== current)
                    .map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        className="block text-left py-1 cursor-pointer text-moss"
                        onClick={() => { setReport(''); pair(d.id); }}
                      >
                        {d.title}
                      </button>
                    ))}
                </details>
              )}
              {!!mentions.get(current.path)?.length && (
                <details open className="text-xs my-3">
                  <summary>Citada em sessões</summary>
                  {mentions.get(current.path)?.map((s) => (
                    <button
                      type="button"
                      key={s.uid}
                      className="block w-full truncate text-left py-2 cursor-pointer text-moss"
                      onClick={() => {
                        useBordoStore.setState({ activeSessionUid: s.uid });
                        navigate('sessions');
                      }}
                    >
                      {s.tool} · {s.title}
                    </button>
                  ))}
                </details>
              )}
            </Frame>
          )
        }
      >
        {!items.length && (
          <EmptyState
            title="Nenhuma entrega"
            description="Ajuste os filtros ou atualize o índice local."
          />
        )}
        <div
          className="grid gap-2"
          style={{
            gridTemplateColumns:
              mode === 'grid' ? 'repeat(auto-fill,minmax(min(100%,205px),1fr))' : 'minmax(0,1fr)',
          }}
        >
          {items.slice(0, cap).map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => pick(d.id)}
              onKeyDown={(e) => {
                if (e.key === ' ') {
                  e.preventDefault();
                  openQuickLook(d.path);
                }
              }}
              title={d.path}
              className={cx(
                'text-left p-3 rounded-lg min-w-0 border bg-card space-y-1.5 hover:bg-paper-hover cursor-pointer',
                id === d.id ? 'border-moss' : 'border-line',
              )}
            >
              {mode === 'grid' && <Cover key={d.updatedAt} file={d} />}
              <div className="flex items-center gap-1 text-xs text-muted">
                <Badge>{d.kind.toUpperCase()}</Badge>
                <span className="truncate">{d.projectName}</span>
                {d.favorite && <Star className="text-terracotta" size={14} />}
              </div>
              <div className="text-[14px] font-medium line-clamp-2 break-words">{d.title}</div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-ink-quiet tabular-nums">
                <span className="truncate">
                  {d.approved ? '✓ Aprovada · ' : ''}
                  {stamp(d.updatedAt)}
                </span>
                <span className="shrink-0 font-mono text-[10.5px] text-muted">
                  {labelSize(d.sizeBytes)}
                </span>
              </div>
            </button>
          ))}
        </div>
        {items.length > cap && (
          <Button className="w-full" onClick={() => more(cap + 30)}>
            Mostrar mais · {items.length - cap} restantes
          </Button>
        )}
      </Sections>
    </div>
  );
}
