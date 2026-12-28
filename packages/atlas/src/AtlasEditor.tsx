import { useState } from 'react';
import { Button } from '@bordo/ui';
import type { AtlasRequest, Entity, useAtlasApi } from './atlasApi';
import type { GraphEdge, Relation } from './original/types';

export const verbs: Record<string, string> = {
  related_to: 'tem relação com',
  uses: 'usa',
  blocks: 'bloqueia',
  inspired_by: 'se inspira em',
  originated_from: 'surgiu de',
};
const field =
  'block w-full rounded-[5px] border border-line-control bg-paper px-2 py-1.5 text-ink mt-1 text-[13px]';
type Mutation = [string, Record<string, unknown>, string?];
const evidence = (r?: Relation) =>
  Array.isArray(r?.metadata.evidence) ? r.metadata.evidence.join('\n') : '';

function Chooser({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Entity[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [q, search] = useState('');
  const selected = options.find((e) => e.id === value);
  const matches = options.filter((e) => e.title.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div>
      <span className="font-medium">{label}</span>
      {selected ? (
        <div className="flex items-center gap-1 mt-1">
          <p className="flex-1 min-w-0 m-0">{selected.title}</p>
          <Button
            size="sm"
            onClick={() => {
              search('');
              onChange('');
            }}
            aria-label={'Trocar ' + label}
          >
            Trocar
          </Button>
        </div>
      ) : (
        <>
          <input
            type="search"
            className={field}
            aria-label={label}
            value={q}
            placeholder="Buscar projeto ou tarefa…"
            onChange={(e) => search(e.target.value)}
          />
          {q.trim() && (
            <div className="max-h-40 overflow-auto border-b border-line">
              {matches.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  className="text-left w-full hover:bg-paper-hover cursor-pointer py-1"
                  onClick={() => onChange(e.id)}
                >
                  {e.title}{' '}
                  <small className="text-muted">
                    {e.kind === 'task' ? 'Tarefa' : 'Projeto'} · {e.id.slice(0, 6)}
                  </small>
                </button>
              ))}

              {!matches.length && <p>Nenhum registro do Bordo encontrado.</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function AtlasEditor({
  api,
  request,
  entity,
  edge,
  focus,
  mode,
  onDone,
}: {
  api: ReturnType<typeof useAtlasApi>;
  request: AtlasRequest;
  entity: string | null;
  edge: GraphEdge | null;
  focus: string | null;
  mode: 'relations' | 'tags';
  onDone: () => void;
}) {
  const { entities, records, status } = api;
  const relations = records?.relations ?? [];
  const project = (local?: string | null) => entities.find((e) => e.local === local)?.id ?? '';
  const title = (id: string) =>
    entities.find((e) => e.id === id)?.title ?? 'Fora do índice · ' + id.slice(0, 8);
  const item = relations.find((r) => r.id === edge?.relation_id);
  const [source, from] = useState(item?.source_id ?? project(edge?.source ?? entity));
  const [target, to] = useState(item?.target_id ?? project(edge?.target));
  const [kind, change] = useState(
    item?.relation_type ?? (edge?.origin === 'declared' ? edge.type : 'related_to'),
  );
  const [custom, setCustom] = useState('');
  const [why, explain] = useState(item ? evidence(item) : (edge?.evidence.join('\n') ?? ''));
  const type = kind || custom.trim().toLowerCase().replace(/[ -]+/g, '_');
  const current = relations.find(
    (r) => r.source_id === source && r.target_id === target && r.relation_type === type,
  );
  const tags = new Map<string, string[]>();
  for (const e of entities) for (const tag of e.tags) tags.set(tag, [...(tags.get(tag) ?? []), e.title]);
  for (const c of records?.constellations ?? []) if (!tags.has(c.tag)) tags.set(c.tag, []);
  const existing = (key: string) => records?.constellations.find((c) => c.tag === key);
  const choices = [...tags.keys()].filter((t) => tags.get(t)!.length >= 2 || existing(t)).sort();
  const [tag, select] = useState(focus && choices.includes(focus) ? focus : '');
  const [name, rename] = useState(existing(tag)?.name ?? tag);
  const entry = existing(tag);
  const [pending, wait] = useState(false);
  const [error, fail] = useState(false);
  const [undo, setUndo] = useState<Mutation>();
  const [success, notify] = useState('');
  const [confirm, ask] = useState('');
  const [all, showAll] = useState(false);
  const [filter, filterList] = useState('');
  const list = relations.filter(
    (r) =>
      (!source || all || r.source_id === source || r.target_id === source) &&
      [title(r.source_id), title(r.target_id), verbs[r.relation_type] ?? r.relation_type, evidence(r)]
        .join(' ')
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  const run = async (action: Mutation, reverse?: (result: Relation) => Mutation) => {
    if (pending || status !== 'ready') return;
    wait(true);
    fail(false);
    notify('');
    ask('');
    try {
      const result = await request(...action);
      setUndo(reverse?.(result as Relation));
      notify(
        !reverse
          ? 'Alteração desfeita.'
          : action[0].startsWith('delete')
            ? 'Registro removido.'
            : 'Alteração salva no Bordo.',
      );
      api.retry();
      onDone();
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  };
  const save = (state: 'declared' | 'rejected') => {
    const patch = {
      state,
      metadata: {
        evidence: why
          .trim()
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
      },
    };
    if (current)
      void run(['updateRelation', patch, current.id], () => [
        'updateRelation',
        { state: current.state, metadata: { evidence: current.metadata.evidence ?? null } },
        current.id,
      ]);
    else
      void run(
        ['createRelation', { source_id: source, target_id: target, relation_type: type, ...patch }],
        (r) => ['deleteRelation', {}, r.id],
      );
  };
  const edit = (r: Relation) => {
    from(r.source_id);
    to(r.target_id);
    change(r.relation_type);
    explain(evidence(r));
    ask('');
    fail(false);
  };
  const valid = !!(source && target && source !== target && /^[a-z][a-z_]{1,39}$/.test(type) && why.trim());
  const chooseTag = (key: string) => {
    select(key);
    rename(existing(key)?.name ?? key);
    ask('');
  };
  const saveTag = (state: 'declared' | 'rejected') =>
    void run(['setConstellation', { tag, name: name.trim(), state }], () =>
      entry
        ? ['setConstellation', { tag, name: entry.name, state: entry.state }]
        : ['deleteConstellation', {}, tag],
    );
  const remove = (key: string, fn: () => void) =>
    key === confirm ? (
      <div className="space-y-1">
        <p>Remover o registro? O Atlas poderá voltar a sugerir este vínculo.</p>
        <Button size="sm" variant="danger" onClick={fn}>
          Confirmar remoção
        </Button>
        <Button size="sm" variant="ghost" onClick={() => ask('')}>
          Cancelar
        </Button>
      </div>
    ) : (
      <Button variant="ghost" size="sm" onClick={() => ask(key)}>
        Remover
      </Button>
    );
  return (
    <div className="text-[13px] space-y-3 [overflow-wrap:anywhere]">
      {status === 'offline' && (
        <p role="alert">
          API indisponível. Edição pausada para proteger os dados.{' '}
          <Button size="sm" onClick={api.retry}>
            Tentar novamente
          </Button>
        </p>
      )}
      {status === 'loading' && <p role="status">Atualizando vínculos…</p>}
      {pending && <p role="status">Salvando…</p>}
      {error && (
        <p role="alert" className="text-danger">
          Não consegui confirmar a alteração.{' '}
          <Button
            size="sm"
            onClick={() => {
              fail(false);
              api.retry();
            }}
          >
            Consultar o Bordo
          </Button>
        </p>
      )}
      {success && (
        <div role="status" className="text-moss">
          {success}{' '}
          {undo && (
            <Button size="sm" disabled={pending || status !== 'ready'} onClick={() => void run(undo)}>
              Desfazer
            </Button>
          )}
        </div>
      )}
      <fieldset disabled={status !== 'ready' || pending} className="space-y-3 min-w-0 border-0 p-0 m-0">
        {mode === 'relations' ? (
          <>
            <Chooser
              label="Origem"
              options={entities}
              value={source}
              onChange={(v) => {
                from(v);
                to('');
                explain('');
                ask('');
              }}
            />
            <select
              className={field}
              aria-label="Tipo da relação"
              value={kind}
              onChange={(e) => change(e.target.value)}
            >
              {Object.entries(verbs).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
              {kind && !verbs[kind] && <option value={kind}>{kind}</option>}
              <option value="">Outro tipo…</option>
            </select>
            {!kind && (
              <label>
                Use de 2 a 40 letras sem acentos. Separe as palavras com _.
                <input
                  className={field}
                  aria-label="Outro tipo"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  placeholder="depende_de"
                />
              </label>
            )}
            <Chooser
              label="Destino"
              options={entities.filter((e) => e.id !== source)}
              value={target}
              onChange={(v) => {
                to(v);
                explain('');
                ask('');
              }}
            />
            {source && target && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  from(target);
                  to(source);
                  ask('');
                }}
              >
                Inverter direção
              </Button>
            )}
            {!current && item && source && target && (
              <p className="text-ink-quiet">
                Alterar a direção ou o tipo cria outro vínculo e preserva o anterior.
              </p>
            )}
            {current && (
              <p className="text-ink-quiet">
                Vínculo {current.state === 'rejected' ? 'rejeitado' : 'declarado'}.{' '}
                {evidence(current) !== why && (
                  <Button size="sm" onClick={() => edit(current)}>
                    Usar justificativa salva
                  </Button>
                )}
              </p>
            )}
            <label className="block">
              Por que existe esse vínculo?
              <textarea
                className={field}
                aria-label="Justificativa"
                rows={3}
                placeholder="Uma evidência por linha"
                value={why}
                onChange={(e) => explain(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="primary" disabled={!valid} onClick={() => save('declared')}>
                {current?.state === 'declared' ? 'Salvar justificativa' : 'Declarar relação'}
              </Button>
              {current?.state !== 'rejected' && (
                <Button size="sm" disabled={!valid} onClick={() => save('rejected')}>
                  Rejeitar
                </Button>
              )}
              {current &&
                remove(
                  current.id,
                  () =>
                    void run(['deleteRelation', {}, current.id], () => [
                      'createRelation',
                      {
                        source_id: source,
                        target_id: target,
                        relation_type: type,
                        state: current.state,
                        metadata: current.metadata,
                      },
                    ]),
                )}
            </div>
            <p className="text-xs text-ink-quiet">
              Rejeitar oculta a sugestão entre os dois itens. Só entram na lista projetos e tarefas
              cadastrados no Bordo.
            </p>
            <div className="pt-2 border-t border-line">
              <strong>Vínculos salvos · {list.length}</strong>
              {source && (
                <Button size="sm" variant="ghost" onClick={() => showAll(!all)}>
                  {all ? 'Só da origem' : 'Ver todos'}
                </Button>
              )}
              <input
                className={field}
                type="search"
                placeholder="Filtrar vínculos…"
                aria-label="Filtrar vínculos"
                value={filter}
                onChange={(e) => filterList(e.target.value)}
              />
              {list.map((r) => (
                <button
                  key={r.id}
                  className="block w-full border-b border-line-soft py-2 text-left cursor-pointer hover:bg-paper-hover"
                  onClick={(e) => {
                    edit(r);
                    e.currentTarget.closest('section')?.scrollTo?.({ top: 0 });
                  }}
                >
                  {title(r.source_id)} <b>{verbs[r.relation_type] ?? r.relation_type}</b>{' '}
                  {title(r.target_id)}
                  {r.state === 'rejected' && <small className="block text-terracotta">Rejeitado</small>}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <p>Nomeie uma tag compartilhada por pelo menos dois projetos para destacá-la no mapa.</p>
            <label className="block">
              Tag compartilhada
              <select className={field} value={tag} onChange={(e) => chooseTag(e.target.value)}>
                <option value="">Selecionar tag…</option>
                {choices.map((t) => (
                  <option key={t} value={t}>
                    {t} · {tags.get(t)?.length} {existing(t)?.state === 'rejected' ? '· rejeitada' : ''}
                  </option>
                ))}
              </select>
            </label>
            {tag && (
              <>
                <label className="block">
                  Nome no mapa
                  <input className={field} value={name} onChange={(e) => rename(e.target.value)} />
                </label>
                <div className="flex flex-wrap gap-1">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!name.trim()}
                    onClick={() => saveTag('declared')}
                  >
                    {entry?.state === 'declared' ? 'Salvar nome' : 'Nomear constelação'}
                  </Button>
                  {entry?.state !== 'rejected' && (
                    <Button size="sm" onClick={() => saveTag('rejected')}>
                      Rejeitar
                    </Button>
                  )}
                  {entry &&
                    remove(
                      tag,
                      () =>
                        void run(['deleteConstellation', {}, tag], () => [
                          'setConstellation',
                          { tag, name: entry.name, state: entry.state },
                        ]),
                    )}
                </div>
                <p className="text-ink-quiet">
                  Rejeitar oculta a constelação sem alterar as tags dos projetos.
                </p>
                <strong>Projetos · {tags.get(tag)?.length}</strong>
                {tags.get(tag)?.map((p, i) => (
                  <div key={i} className="border-b border-line-soft pb-1">
                    {p}
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </fieldset>
    </div>
  );
}
