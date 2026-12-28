import { isWorkConversation } from '@bordo/domain';
import { openTask } from './TaskDetail';
import React, { useEffect, useState } from 'react';
import { Button, EmptyState, Frame, EntityRow } from '@bordo/ui';
import { FolderOpen, FileText } from 'lucide-react';
import { renderSafeMarkdown } from '@bordo/agent-ui';
import {
  invokeNative,
  loadRealDataset,
  openQuickLook,
  revealInFinder,
  readSkillContent,
} from '../../bridge/client';
import { useBordoStore } from '../../store/useBordoStore';
import { type ApiProject, writeApi } from '../core/ProjectsSessionsDeliverablesDiary';
import { field, fold, Filter, labelSize } from '../core/LibraryTools';
import type { SkillItem } from '@bordo/domain';
type Props = { project: ApiProject };
type Entry = { name: string; path: string; isDirectory: boolean; size: number };

export function ProjectPrivacy({ project: p }: Props) {
  const [busy, wait] = useState(false);
  const change = async () => {
    const { dataset, notify, applyNativeDataset } = useBordoStore.getState();
    const map = (dataset as { privateProjects?: Record<string, boolean> }).privateProjects;
    wait(true);
    const res = await invokeNative<{ ok: boolean }>('saveState', {
      patch: { privateProjects: { ...map, [p.name]: !p.private } },
    });
    const loaded = res?.ok ? await loadRealDataset() : null;
    wait(false);
    if (loaded) applyNativeDataset(loaded);
    else notify('Não foi possível confirmar a privacidade. Atualize o índice.');
  };
  return (
    <Button size="sm" disabled={busy} onClick={() => void change()}>
      {busy ? 'Salvando…' : p.private ? 'Privado · permitir envios' : 'Bloquear envios à IA'}
    </Button>
  );
}

export function ProjectFiles({ project: p }: Props) {
  const roots = p.roots ?? (p.root.startsWith('api:') ? [] : [p.root]);
  const [stack, set] = useState<string[]>(roots.slice(0, 1));
  const [q, filter] = useState('');
  const [rows, show] = useState<Entry[]>();
  const [error, report] = useState('');
  const [cap, more] = useState(50);
  const path = stack.at(-1);
  useEffect(() => {
    let live = true;
    show(undefined);
    filter('');
    report('');
    more(50);
    if (path)
      void invokeNative<{ rows?: Entry[]; error?: string }>('listFolder', { path }).then((r) => {
        if (!live) return;
        show(r?.rows ?? []);
        if (!r?.rows) report(r?.error || 'Pasta indisponível. Verifique o acesso pelo Finder.');
      });
    return () => {
      live = false;
    };
  }, [path]);
  if (!path)
    return (
      <EmptyState
        title="Sem pasta local vinculada"
        description="Este registro pertence ao acervo da API."
      />
    );
  const shown = rows?.filter((r) => fold(r.name).includes(fold(q))) ?? [];
  return (
    <Frame title="Arquivos" count={shown.length} subtitle={path} className="break-all">
      <div className="flex gap-2 flex-wrap mb-3">
        {roots.length > 1 && (
          <Filter
            label="Pasta local"
            value={stack[0]!}
            set={(v) => set([v])}
            options={roots.map((r) => [r, r.split('/').at(-1) || r])}
          />
        )}
        <Button size="sm" disabled={stack.length <= 1} onClick={() => set(stack.slice(0, -1))}>
          ↑ Voltar
        </Button>
        <input
          className={field}
          type="search"
          value={q}
          onChange={(e) => filter(e.target.value)}
          placeholder="Filtrar esta pasta…"
          aria-label="Filtrar esta pasta"
        />
        <Button size="sm" variant="ghost" onClick={() => revealInFinder(path)}>
          Mostrar no Finder
        </Button>
      </div>
      {!rows ? 'Carregando…' : error || (!shown.length ? 'Nenhum arquivo neste recorte.' : null)}
      {shown.slice(0, cap).map((r) => (
        <EntityRow
          key={r.path}
          title={
            <span className="inline-flex gap-2 items-center">
              {r.isDirectory ? <FolderOpen size={14} /> : <FileText size={14} />}
              {r.name}
            </span>
          }
          right={r.isDirectory ? '›' : labelSize(r.size)}
          onClick={() => (r.isDirectory ? set([...stack, r.path]) : openQuickLook(r.path))}
          actions={
            <>
              {!r.isDirectory && (
                <Button size="sm" onClick={() => void invokeNative('openFile', { path: r.path })}>
                  Abrir
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => revealInFinder(r.path)}>
                Finder
              </Button>
            </>
          }
        />
      ))}
      {shown.length > cap && (
        <Button size="sm" onClick={() => more(cap + 50)}>
          Mostrar mais
        </Button>
      )}
    </Frame>
  );
}

type Idea = { name: string; when: string; steps: string[]; why: string; sources: string[] };
export function ProjectSkills({ project: p }: Props) {
  const { dataset, createRoom, setDraft, notify, navigate } = useBordoStore();
  const [ideas, set] = useState<Idea[]>();
  const [busy, wait] = useState(false);
  const [error, report] = useState('');
  const [detail, inspect] = useState<{ name: string; text: string }>();
  const roots = p.roots ?? [p.root];
  const skills = dataset.skills.filter(
    (sk: SkillItem & { projectId?: string }) =>
      !sk.aoExclusive && (sk.projectId === p.id || roots.some((r) => sk.path.startsWith(r + '/'))),
  );
  const eligible = dataset.sessions
    .filter((s) => s.projectId === p.id && !s.external && isWorkConversation(s))
    .slice(0, 12);
  const analyze = async () => {
    wait(true);
    report('');
    const out = await invokeNative<{ ideas?: Idea[]; error?: string }>(
      'automatico',
      {
        action: 'skillIdeas',
        project: p.name,
        uids: eligible.map((s) => s.tool + s.id),
        existing: skills.map((s) => s.name),
      },
      120000,
    );
    wait(false);
    if (out?.ideas) set(out.ideas);
    else report(out?.error || 'O Hermes não confirmou a análise.');
  };
  return (
    <div className="space-y-3">
      <Frame title="Skills do projeto" count={skills.length}>
        {!skills.length && (
          <p className="text-[13px] text-ink-quiet">
            Nenhuma skill criada ou associada às pastas deste projeto.
          </p>
        )}
        {skills.map((sk) => (
          <EntityRow
            key={sk.id}
            title={'/' + sk.name}
            meta={sk.description}
            right={sk.origin}
            onClick={async () => {
              const r = await readSkillContent(
                sk.path,
                undefined,
                roots.find((root) => sk.path.startsWith(root + '/')) ?? p.root,
              );
              if (!r?.content) return notify(r?.error || 'Instruções indisponíveis.');
              inspect({ name: sk.name, text: r.content });
            }}
            actions={
              <Button
                size="sm"
                onClick={() => {
                  const agent = sk.origin === 'Shared' ? sk.compatibleWith[0] : sk.origin;
                  if (!agent) return notify('Nenhum agente compatível foi identificado.');
                  const id = createRoom({ projectId: p.id, participants: [agent] });
                  setDraft(id, '/' + sk.name + ' ');
                }}
              >
                Usar no Chat
              </Button>
            }
          />
        ))}
        {detail && (
          <div className="mt-4">
            <Button size="sm" onClick={() => inspect(undefined)}>
              Fechar /{detail.name}
            </Button>
            <div
              className="bordo-md overflow-auto max-h-96"
              dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(detail.text) }}
            />
          </div>
        )}
      </Frame>
      <Frame
        title="Oportunidades de automação"
        subtitle={
          p.private
            ? 'Projeto privado. Envios bloqueados.'
            : eligible.length < 2
              ? 'São necessárias duas sessões elegíveis.'
              : 'Ao investigar, Hermes recebe títulos e até 450 caracteres de resposta de até ' +
                eligible.length +
                ' sessões deste projeto.'
        }
        action={
          <Button
            size="sm"
            disabled={busy || !!p.private || eligible.length < 2}
            onClick={() => void analyze()}
          >
            {busy ? 'Investigando…' : 'Investigar skills com Hermes'}
          </Button>
        }
      >
        {error && <p role="alert">{error}</p>}
        {ideas && !ideas.length && (
          <p>O Hermes não encontrou um procedimento repetido com evidência suficiente.</p>
        )}
        {ideas?.map((idea) => (
          <div key={idea.name} className="space-y-2 py-3 text-[13px] border-b border-line">
            <b>/{idea.name}</b>
            <p>{idea.why}</p>
            <p>{idea.when}</p>
            <ol className="list-decimal pl-5">
              {idea.steps.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ol>
            {idea.sources.map((uid) => {
              const s = eligible.find((x) => x.tool + x.id === uid);
              return (
                s && (
                  <button
                    key={uid}
                    type="button"
                    className="block truncate text-left w-full text-moss cursor-pointer"
                    onClick={() => {
                      useBordoStore.setState({ activeSessionUid: s.uid });
                      navigate('sessions');
                    }}
                  >
                    {s.tool} · {s.title}
                  </button>
                )
              );
            })}
            <Button
              size="sm"
              onClick={() =>
                setDraft(
                  createRoom({ projectId: p.id }),
                  'Proponha o conteúdo da skill /' +
                    idea.name +
                    ' para este projeto. ' +
                    idea.when +
                    '\n' +
                    idea.steps.join('\n'),
                )
              }
            >
              Preparar no Chat
            </Button>
          </div>
        ))}
      </Frame>
    </div>
  );
}

export function ProjectCapture({ project: p }: Props) {
  const [title, set] = useState('');
  const [date, due] = useState('');
  const [busy, wait] = useState(false);
  const [kind, choose] = useState('createTask');
  return (
    <form
      className="flex flex-wrap gap-1 items-center mb-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim() || busy) return;
        wait(true);
        const ok = p.apiId
          ? await writeApi(kind, undefined, {
              project_id: p.apiId,
              [kind === 'logEvent' ? 'text' : 'title']: title.trim(),
              ...(kind === 'createTask' && date ? { due_date: date } : {}),
            })
          : (useBordoStore.getState().captureNote(title, p.id), true);
        wait(false);
        if (ok) {
          set('');
          due('');
        }
      }}
    >
      {p.apiId && (
        <Filter
          label="Tipo de registro"
          value={kind}
          set={choose}
          options={[
            ['createTask', 'Tarefa'],
            ['logEvent', 'Registro'],
          ]}
        />
      )}
      <input
        className={field + ' flex-1'}
        value={title}
        onChange={(e) => set(e.target.value)}
        placeholder={kind === 'createTask' ? 'Adicionar tarefa…' : 'Registrar no diário…'}
        aria-label="Título do registro"
      />
      {p.apiId && kind === 'createTask' && (
        <input
          className={field}
          type="date"
          aria-label="Prazo"
          value={date}
          onChange={(e) => due(e.target.value)}
        />
      )}
      <Button size="sm" type="submit" disabled={busy || !title.trim()}>
        Adicionar
      </Button>
    </form>
  );
}

export function ProjectTask({ task: t }: { task: import('@bordo/domain').TaskItem }) {
  const toggle = useBordoStore((state) => state.toggleTaskStatus);
  const done = t.status === 'completed';
  const api = t.id.startsWith('api-task-');
  const text = (
    <>
      <span className={done ? 'line-through text-muted' : 'text-ink'}>{t.title}</span>
      <small className="block text-ink-quiet">
        {[
          api ? 'Tarefa' : t.source,
          t.status === 'doing' ? 'Em andamento' : '',
          t.dueDate
            ? 'Prazo ' + new Date(t.dueDate.slice(0, 10) + 'T12:00:00').toLocaleDateString('pt-BR')
            : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </small>
    </>
  );
  return (
    <div className="flex items-center gap-2 border-b border-line-soft py-2 text-[13px] [overflow-wrap:anywhere]">
      <input
        type="checkbox"
        checked={done}
        aria-label={(done ? 'Reabrir ' : 'Concluir ') + t.title}
        onChange={() => void toggle(t.id)}
      />
      {api ? (
        <button
          type="button"
          title="Abrir ficha da tarefa"
          className="min-w-0 flex-1 text-left cursor-pointer hover:underline"
          onClick={() => openTask(t.id)}
        >
          {text}
        </button>
      ) : (
        <div className="min-w-0 flex-1">{text}</div>
      )}
    </div>
  );
}
