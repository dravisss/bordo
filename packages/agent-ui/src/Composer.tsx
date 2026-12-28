import React, { useState, useRef, useEffect } from 'react';
import { ComposerPrimitive, useAui } from '@assistant-ui/react';
import {
  ArrowUp,
  AtSign,
  Slash,
  Globe,
  X,
  Square,
  SlidersHorizontal,
  Star, Check, Pin, RefreshCw,
  Users,
  ChevronDown,
} from 'lucide-react';
import {

  harnesses,
  resolveAgents,
  type AppPreferences,
  type ChatRoom,
  type EffortLevel,
  type HarnessId,
  type Project,
  type SkillItem,
  type Access,
} from '@bordo/domain';
import { Button, cx, BordoPopover as Pop } from '@bordo/ui';

type Entry = { id: string; label: string };
type Models = {
  loadModels: (h: HarnessId) => Promise<Entry[] | null>;
  preferences: AppPreferences;
  setModel: (h: HarnessId, id: string) => void;
  setEffort: (h: HarnessId, e: EffortLevel) => void;
};
const control =
  'inline-flex items-center gap-1 px-2 py-1 rounded-[5px] cursor-pointer hover:bg-paper-hover text-[12px] text-ink-soft disabled:opacity-50';
const field =
  'w-full min-w-0 rounded-[5px] border border-line-input px-2 py-1.5 text-[12px] bg-card text-foreground';
function favorites(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : [];
  } catch { return []; }
}

function Catalog({ h, preferences, loadModels, setModel, setEffort, room, select }: Models & {
  h: HarnessId;
  room?: ChatRoom;
  select?: (h: HarnessId, id?: string) => void;
}) {
  const key = 'bordo:favoriteModels:' + h;
  const [stars, update] = useState(() => favorites(key));
  const [query, search] = useState('');
  const [rows, show] = useState<Entry[]>([]);
  const [loading, wait] = useState(true);
  const [revision, refresh] = useState(0);
  const [failed, fail] = useState(false);
  const standard = preferences.models[h];
  const override = room?.modelOverrides?.[h];
  const active = override ?? standard;
  useEffect(() => {
    let valid = true;
    wait(true);
    loadModels(h).then(data => {
      if (valid) show(Array.isArray(data) ? data : []);
    }).catch(() => { if (valid) show([]); }).finally(() => { if (valid) wait(false); });
    return () => { valid = false; };
  }, [h, revision, loadModels]);
  function toggle(id: string) {
    const next = stars.includes(id) ? stars.filter(m => m !== id) : [...stars, id];
    try { localStorage.setItem(key, JSON.stringify(next)); update(next); fail(false); }
    catch { fail(true); }
  }
  const matches = rows.filter(m => (m.label+' '+m.id).toLowerCase().includes(query.trim().toLowerCase()));
  const choose = (id: string) => select ? select(h, id === standard ? undefined : id) : setModel(h,id);
  return <>
    <div className="flex items-center gap-2 text-[12px] my-2">
      <button type="button" className={cx(control,'min-w-0 flex-1')} disabled={!override}
        title="Usar o padrão nesta conversa" onClick={() => select?.(h)}>
        <Pin size={12}/><span className="truncate">{override ? 'Voltar ao padrão' : 'Padrão'} · {standard}</span>
      </button>
      {h === 'Codex' && <select className={cx(field,'max-w-[95px]')} aria-label="Esforço do Codex"
        value={preferences.effort[h]} onChange={e => setEffort(h,e.target.value as EffortLevel)}>
        <option value="low">Baixo</option><option value="medium">Médio</option><option value="high">Alto</option>
      </select>}
    </div>
    <div className="flex gap-1">
      <input className={field} type="search" aria-label={'Buscar modelo de '+h}
        placeholder={h === 'Hermes' ? 'Buscar no OpenCode Go' : 'Buscar modelo'} value={query}
        onChange={e => search(e.target.value)} onKeyDown={e => {if(e.key==='Enter') e.preventDefault();}}/>
      <button type="button" className={control} title="Atualizar modelos" aria-label="Atualizar modelos"
        disabled={loading} onClick={() => refresh(n=>n+1)}><RefreshCw size={14}/></button>
    </div>
    <div className="max-h-[min(255px,40vh)] overflow-y-auto mt-2" key={query}>
      {loading ? <p role="status" className={control}>Consultando {h}…</p> :
        !rows.length ? <p role="status" className="text-xs text-ink-soft">Catálogo indisponível. Mantido {active}. Tente atualizar.</p> :
        !matches.length ? <p className="text-xs text-ink-soft">Nenhum modelo encontrado.</p> :
        [true,false].map(favorite => {
          const group = matches.filter(m => stars.includes(m.id) === favorite);
          return group.length > 0 && <section key={String(favorite)}>
            <h4 className="text-[11px] font-medium text-ink-quiet px-2 py-1">{favorite ? 'Favoritos' : 'Modelos'} · {group.length}</h4>
            {group.map(({id,label}) => <div key={id} className={cx('flex items-center rounded-md hover:bg-paper-hover',active===id && 'bg-moss-wash')}>
              <button type="button" title={id} aria-pressed={active===id} onClick={() => choose(id)}
                className="flex flex-1 min-w-0 text-left items-center gap-1.5 p-2 text-[12px]">
                <Check size={14} className={cx('shrink-0',active!==id && 'invisible')}/>
                <span className="break-all">{label}</span>
              </button>
              <button type="button" className={control} aria-pressed={standard===id} aria-label={'Definir padrão · '+label}
                title={standard===id?'Modelo padrão':'Definir como padrão'} onClick={()=>setModel(h,id)}>
                <Pin size={14} fill={standard===id?'currentColor':'none'}/>
              </button>
              <button type="button" className={control} aria-pressed={favorite} aria-label={'Favorito · '+label}
                title={favorite?'Remover dos favoritos':'Adicionar aos favoritos'} onClick={()=>toggle(id)}>
                <Star size={15} className={favorite?'text-amber-600':''} fill={favorite?'currentColor':'none'}/>
              </button>
            </div>)}
          </section>;
        })}
    </div>
    {failed && <p role="alert">Não foi possível salvar os favoritos.</p>}
    <p className="flex items-center gap-1 text-[11px] text-ink-quiet mt-2">
      {select ? 'Escolha nesta conversa' : 'Escolha o padrão'} · <Pin size={11}/> Padrão · <Star size={11}/> Favorito
    </p>
  </>;
}

export function ModelSettings(props: Models & {initial?: HarnessId; room?: ChatRoom; select?: (h: HarnessId,id?: string)=>void}) {
  const [h, change] = useState<HarnessId>(props.initial ?? 'Hermes');
  return <div>
    <div className="flex flex-wrap gap-0.5 border-b border-line-soft pb-2">
      {harnesses.map(name => <button key={name} type="button" aria-pressed={h===name}
        className={cx(control,'px-1.5',h===name && 'bg-moss-wash font-semibold text-foreground')}
        onClick={()=>change(name)}>{name}</button>)}
    </div>
    <Catalog key={h} h={h} {...props}/>
  </div>;
}
function Menu({
  label,
  children,
  trigger,
  disabled,
}: {
  label: string;
  children: React.ReactNode;
  trigger: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <Pop.Root>
      <Pop.Trigger type="button" disabled={disabled} aria-label={label} title={label} className={control}>
        {trigger}
      </Pop.Trigger>
      <Pop.Portal>
        <Pop.Content
          align="start"
          side="top"
          sideOffset={8}
          collisionPadding={12}
          className="z-[100] w-[min(350px,90vw)] max-h-[min(470px,72vh)] overflow-y-auto bg-popover text-popover-foreground p-3 rounded-[9px] border border-border shadow-lg"
        >
          <div className="flex justify-between items-center text-[14px] font-semibold mb-2">
            {label}
            <Pop.Close className={control} aria-label="Fechar">
              <X size={15} />
            </Pop.Close>
          </div>
          {children}
        </Pop.Content>
      </Pop.Portal>
    </Pop.Root>
  );
}

export function Composer({
  room,
  value,
  onChange,
  onSend,
  onCancel,
  busy,
  selectedProjects,
  allProjects,
  onPatch,
  skills,
  sharedCodex,
  renderScopeBar,
  ...models
}: Models & {
  room: ChatRoom;
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  onCancel: () => void;
  busy: boolean;
  selectedProjects: Project[];
  allProjects: Project[];
  onPatch: (patch: Partial<ChatRoom>) => void;
  skills: SkillItem[];
  sharedCodex?: boolean;
  renderScopeBar?: React.ReactNode;
}) {
  const current = { ...models.preferences.models };
  for (const h of harnesses) current[h] = room.modelOverrides?.[h] ?? current[h];
  const aui = useAui();
  const [query, search] = useState('');
  const editor = useRef<HTMLTextAreaElement>(null);
  const agents = resolveAgents(value, room.participants);
  const mentioned = resolveAgents(value, []).length > 0;
  const [index, choose] = useState(0);
  const [hide, close] = useState(false);
  const tail = value.match(/(?:^|\s)([@/])([\w.-]*)$/);
  const isAt = tail?.[1] === '@';
  const list =
    tail && !hide
      ? (isAt ? harnesses.map((name) => ({ name, origin: current[name] })) : skills)
          .filter((s) => s.name.toLowerCase().includes((tail[2] ?? '').toLowerCase()))
          .slice(0, 6)
      : [];

  // Mantém o ComposerRuntime do assistant-ui sincronizado com drafts[room.id] do Zustand
  useEffect(() => {
    const composer = aui.composer();
    if (composer.getState().text !== value) {
      composer.setText(value);
    }
  }, [aui, value]);

  const change = (v: string) => {
    close(false);
    choose(0);
    aui.composer().setText(v);
    onChange(v);
    editor.current?.focus();
  };
  const complete = (name: string) => change(value.replace(/[@/][\w.-]*$/, () => tail![1] + name + ' '));
  const scope = (ids: string[]) => onPatch({ scopeMode: ids.length ? 'projects' : 'all', projectIds: ids });
  const local = selectedProjects.length === 1 && selectedProjects[0]!.root.startsWith('/');
  const toggle = (h: HarnessId) => {
    const next = room.participants.includes(h)
      ? room.participants.filter((x) => x !== h)
      : [...room.participants, h];
    if (next.length) onPatch({ participants: next });
  };
  React.useLayoutEffect(() => {
    const el = editor.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = Math.min(152, Math.max(54, el.scrollHeight)) + 'px';
    }
  }, [value]);

  return (
    <ComposerPrimitive.Root
      data-slot="assistant-ui-composer"
      className="bg-card border border-line-input rounded-[10px] p-2.5 focus-within:border-moss/60 focus-within:ring-1 focus-within:ring-moss/25 transition-colors"
    >
      {renderScopeBar ?? (
      <div className="flex flex-wrap items-center gap-1">
        <Menu
          disabled={busy}
          label="Escopo da conversa"
          trigger={
            <>
              <Globe size={13} />
              {selectedProjects.length ? '+ Projeto' : 'Todo o Bordo'}
              <ChevronDown size={12} />
            </>
          }
        >
          <input
            className={field}
            placeholder="Buscar projeto ou pasta…"
            aria-label="Filtrar projetos"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <Pop.Close className={cx(control, 'w-full mt-2')} onClick={() => scope([])}>
            Todo o Bordo
          </Pop.Close>
          {allProjects
            .filter((p) => (p.name + ' ' + p.root).toLowerCase().includes(query.toLowerCase()))
            .map((p) => {
              const active = room.projectIds.includes(p.id);
              return (
                <Pop.Close
                  key={p.id}
                  className={cx(control, 'w-full text-left', active && 'bg-moss-wash')}
                  onClick={() => {
                    scope(active ? room.projectIds.filter((x) => x !== p.id) : [...room.projectIds, p.id]);
                    search('');
                  }}
                >
                  <span className="truncate">
                    {active ? '✓ ' : ''}
                    {p.name}
                    <small className="block text-muted truncate">{p.root}</small>
                  </span>
                </Pop.Close>
              );
            })}
        </Menu>
        {selectedProjects.map((p) => (
          <button
            type="button"
            key={p.id}
            title={p.root}
            disabled={busy}
            className={cx(control, 'bg-moss-wash max-w-[180px]')}
            onClick={() => scope(room.projectIds.filter((id) => id !== p.id))}
          >
            <span className="truncate">{p.name}</span>
            <X size={12} />
          </button>
        ))}
        {local ? (
          <select
            disabled={busy}
            title="Acesso do agente ao projeto"
            aria-label="Ferramentas e permissões"
            className={cx(control, 'ml-auto', room.access === 'work' && 'text-danger bg-danger-wash')}
            value={room.access ?? 'inspect'}
            onChange={(e) => onPatch({ access: e.target.value as Access })}
          >
            <option value="context">Contexto</option>
            <option value="inspect">Investigar</option>
            <option value="work">Executar · editar arquivos</option>
          </select>
        ) : (
          <span className="ml-auto text-[11px] text-muted">Somente contexto</span>
        )}
      </div>
      )}
      <div className="relative">
        {list.length > 0 && (
          <div className="absolute bottom-full bg-popover text-popover-foreground border border-border shadow-lg z-20 w-full p-1 rounded-[7px] max-h-48 overflow-auto">
            {list.map((s, i) => (
              <button
                type="button"
                key={s.name + i}
                className={cx(control, 'w-full justify-between', index === i && 'bg-moss-wash')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => complete(s.name)}
              >
                <span className="truncate">
                  {tail![1]}
                  {s.name}
                </span>
                <span className="text-muted truncate">{s.origin}</span>
              </button>
            ))}
          </div>
        )}
        <ComposerPrimitive.Input
          aria-label="Mensagem"
          ref={editor}
          rows={2}
          submitOnEnter={false}
          className="w-full resize-none outline-none focus:outline-none focus-visible:outline-none px-2 py-2 text-[14px] bg-transparent text-foreground placeholder:text-muted"
          placeholder="Escreva, mencione @agentes ou use /skills…"
          onChange={(e) => {
            onChange(e.target.value);
            choose(0);
            close(false);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (list.length && !e.metaKey && !e.ctrlKey) {
              if (e.key === 'Escape') {
                close(true);
                e.stopPropagation();
                return;
              }
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                choose((index + (e.key === 'ArrowUp' ? -1 : 1) + list.length) % list.length);
                return;
              }
              if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                e.preventDefault();
                complete((list[index] ?? list[0]!).name);
                return;
              }
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (!busy && value.trim()) {
                aui.composer().send();
              }
            }
          }}
        />
      </div>
      <div className="flex flex-wrap gap-1 items-center border-t border-line-soft pt-1.5">
        <Menu
          disabled={busy}
          label="Agentes e funções"
          trigger={
            <>
              <Users size={14} />
              {agents.join(room.mode === 'parallel' ? ' + ' : ' → ')}
              <ChevronDown size={12} />
            </>
          }
        >
          {mentioned ? (
            <p className="text-[12px] text-ink-quiet">As menções @ definem esta rodada na ordem escrita.</p>
          ) : (
            <div className="space-y-1">
              {harnesses.map((h) => (
                <div key={h} className="flex items-center gap-1">
                  <Pop.Close
                    className={cx(control, 'flex-1', room.participants.includes(h) && 'bg-moss-wash')}
                    onClick={() => onPatch({ participants: [h] })}
                  >
                    {h}
                    <span className="ml-auto text-muted truncate max-w-[140px]">
                      {current[h]}
                    </span>
                  </Pop.Close>
                  <button
                    type="button"
                    className={control}
                    aria-label={'Alternar ' + h}
                    onClick={() => toggle(h)}
                  >
                    {room.participants.includes(h) ? '−' : '+'}
                  </button>
                </div>
              ))}
            </div>
          )}
          {agents.length > 1 &&
            agents.map((h) => (
              <label key={h} className="block text-[12px] text-ink-quiet mt-2">
                {h}
                <input
                  className={field}
                  placeholder="Responsabilidade na equipe"
                  value={room.roles?.[h] ?? ''}
                  onChange={(e) => onPatch({ roles: { ...room.roles, [h]: e.target.value } })}
                />
              </label>
            ))}
        </Menu>
        <Menu
          label="Modelos e esforço" disabled={busy || sharedCodex}
          trigger={
            <>
              <SlidersHorizontal size={14} />
              <span className="truncate max-w-[155px]">
                {sharedCodex ? 'Modelo do Codex' : agents.length === 1 ? current[agents[0]!] : 'Modelos'}
              </span>
            </>
          }
        >
          <ModelSettings {...models} initial={agents[0]} room={room} select={(h,id) => {
            const modelOverrides = {...room.modelOverrides};
            if (id) modelOverrides[h] = id;
            else delete modelOverrides[h];
            const switchAgent = !mentioned && agents.length === 1 && !agents.includes(h);
            onPatch({modelOverrides, ...(switchAgent ? {participants:[h]} : {})});
          }} />
        </Menu>
        {agents.length > 1 && (
          <select
            className={control}
            disabled={busy}
            aria-label="Modo da rodada"
            value={room.mode}
            onChange={(e) => onPatch({ mode: e.target.value as ChatRoom['mode'] })}
          >
            <option value="sequential">Sequencial</option>
            <option value="parallel">Paralelo</option>
          </select>
        )}
        <button
          type="button"
          title="Mencionar agente"
          className={control}
          onClick={() => change((value.trimEnd() + ' @').trimStart())}
        >
          <AtSign size={14} />
        </button>
        <button
          type="button"
          title="Inserir skill"
          className={control}
          onClick={() => change((value.trimEnd() + ' /').trimStart())}
        >
          <Slash size={13} />
        </button>
        <div className="ml-auto">
          {busy ? (
            <ComposerPrimitive.Cancel asChild>
              <Button size="sm" variant="danger" onClick={onCancel}>
                <Square size={12} /> Parar
              </Button>
            </ComposerPrimitive.Cancel>
          ) : (
            <ComposerPrimitive.Send asChild>
              <Button
                size="sm"
                variant="primary"
                disabled={!value.trim()}
                title="Enviar · ⌘ ↵"
                onClick={(e) => {
                  // Deixa o ComposerPrimitive.Send disparar onNew; fallback se não submeteu
                  if (!aui.composer().getState().text.trim() && value.trim()) {
                    e.preventDefault();
                    onSend();
                  }
                }}
              >
                {sharedCodex ? 'Enviar pelo Codex' : 'Enviar'} <ArrowUp size={13} />
              </Button>
            </ComposerPrimitive.Send>
          )}
        </div>
      </div>
      {!sharedCodex && (agents.length > 1 || agents.includes('Codex')) && (
        <div className="text-[11px] text-ink-quiet pt-1 px-2 break-words">
          {agents
            .map(
              (h) =>
                h +
                ' · ' +
                current[h] +
                (h === 'Codex'
                  ? ' · ' + { low: 'baixo', medium: 'médio', high: 'alto' }[models.preferences.effort[h]]
                  : ''),
            )
            .join('   /   ')}
        </div>
      )}
    </ComposerPrimitive.Root>
  );
}
