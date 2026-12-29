import {TaskArchive,openTask} from '../vertical/TaskDetail';
export { OperationalPanelView as NowView } from './OperationalPanelView';
import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Check, Cpu, Activity, Undo2 } from 'lucide-react';
import { StatusDot } from '@/components/agent/status-dot';
import { MiniChart } from '@/components/surfaces/mini-chart';
import { AgentFleetRow } from '@/components/control-plane/agent-fleet-row';
import { StuckNeedsInputCard } from '@/components/control-plane/stuck-needs-input-card';
import {
  ActivityStrip14d,
  AgentBadge,
  Badge,
  Button,
  EmptyState,
  EntityRow,
  Frame,
  MetricStrip,
} from '@bordo/ui';
import { useBordoStore } from '../../store/useBordoStore';
import { HermesPanel } from '../system/HermesPanel';
import { active, informational, type Notice } from './triageModel';
import { executeTriageAction } from './triageActions';
import { openOriginThread,desktopRestriction,openQuickLook } from '../../bridge/client';
import type { SessionRecord, TaskItem } from '@bordo/domain';

const today = () => new Date().toLocaleDateString('sv-SE');
const when = (iso: string) =>
  !iso ? "Sem data" : new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
function useQueue() {
  const { rooms, busyRoomId, dataset } = useBordoStore();
  const [read, mark] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('bordo:review') || '{}');
    } catch {
      return {};
    }
  });
  const answers = rooms
    .flatMap((room) => {
      const m = room.messages.at(-1);
      if (room.id === busyRoomId || m?.role !== 'assistant' || m.streaming) return [];
      const lastUser = room.messages.findLastIndex((x) => x.role === 'user');
      const failure = room.messages.slice(lastUser + 1).find((x) => x.error);
      return [{ room, m, seen: read[room.id] === m.id, failure }];
    })
    .sort((a, b) => b.m.createdAt.localeCompare(a.m.createdAt));
  const pending = answers.filter((x) => !x.seen);
  const [clock, setClock] = useState(() => Date.now());
  React.useEffect(() => {
    const timer = window.setInterval(()=>setClock(Date.now()),30000);
    return ()=>window.clearInterval(timer);
  },[]);
  const risks = dataset.attention.filter((a) => active(a,Math.max(clock,Date.now())));
  const tasks = dataset.tasks.filter(
    (t) =>
      t.status !== 'completed' &&
      ((t.dueDate && t.dueDate.slice(0, 10) <= today()) ||
        (!t.id.startsWith('api-task-') && t.status === 'open')),
  );
  function setSeen(room: string, msg: string) {
    const next = { ...read, [room]: msg };
    mark(next);
    try {
      localStorage.setItem('bordo:review', JSON.stringify(next));
    } catch {
      useBordoStore.getState().notify('A leitura só foi marcada nesta janela.');
    }
  }
  return {
    answers,
    pending,
    risks,
    tasks,
    setSeen,
    count: pending.length + risks.length + tasks.length,
  };
}
function Replies({ queue, all = false }: { queue: ReturnType<typeof useQueue>; all?: boolean }) {
  const { navigate, selectRoom } = useBordoStore();
  return (
    <>
      {(all ? queue.pending : queue.pending.slice(0, 3)).map(({ room, m, failure }) => (
        <EntityRow
          key={room.id}
          title={room.title}
          meta={
            (failure ? 'Falha no envio · ' + failure.error : 'Resposta de ' + m.agent) +
            ' · ' +
            when(m.createdAt)
          }
          onClick={() => {
            selectRoom(room.id);
            navigate('chat');
          }}
          right={
            <Button
              size="sm"
              title="Move para o histórico de leitura sem aprovar entregas"
              onClick={(e) => {
                e.stopPropagation();
                queue.setSeen(room.id, m.id);
              }}
            >
              Marcar vista
            </Button>
          }
        />
      ))}
    </>
  );
}
function Tasks({ items }: { items: TaskItem[] }) {
  const { navigate, dataset, toggleTaskStatus } = useBordoStore();
  const [cap, setCap] = useState(6);
  const names = useMemo(() => new Map(dataset.projects.map((p) => [p.id, p.name])), [dataset.projects]);
  return (
    <>
      {items.slice(0, cap).map((t) => (
        <EntityRow
          key={t.id}
          title={t.title}
          meta={[
            t.projectId ? names.get(t.projectId) : 'Nota solta',
            t.dueDate ? 'Prazo ' + t.dueDate.slice(0, 10) : t.source,
          ]
            .filter(Boolean)
            .join(' · ')}
          onClick={() =>
            t.id.startsWith('api-task-') ? openTask(t.id) : t.projectId ? navigate('project', { projectId: t.projectId }) : navigate('notes')
          }
          right={
            <Button
              title="Marcar a tarefa como concluída"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                toggleTaskStatus(t.id);
              }}
            >
              <Check className="w-3.5 h-3.5" />
              Concluir
            </Button>
          }
        />
      ))}
      {items.length > cap && (
        <Button size="sm" variant="ghost" onClick={() => setCap(cap + 24)}>
          Mostrar mais · {items.length - cap}
        </Button>
      )}
    </>
  );
}
function Capture() {
  const [text, setText] = useState('');
  const capture = useBordoStore((s) => s.captureNote);
  return (
    <form
      className="flex items-center gap-2 bg-card border border-line-input rounded-[6px] px-3.5 py-2"
      onSubmit={(e) => {
        e.preventDefault();
        capture(text, null);
        setText('');
      }}
    >
      <input
        className="flex-1 min-w-0 bg-transparent border-0 text-[14px] text-ink placeholder:text-muted"
        aria-label="Captura rápida"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Registrar uma nota ou tarefa solta…"
      />
      <Button size="sm" type="submit" disabled={!text.trim()} variant="primary">
        Registrar
      </Button>
    </form>
  );
}
function _LegacyNowView() {
  const { dataset, navigate, busyRoomId, rooms, preferences, selectRoom, createRoom } = useBordoStore();
  const queue = useQueue();
  const procs = dataset.environment.processes.filter((p) => p.state === 'active');
  const projects = dataset.projects
    .filter((p) => (p.status === 'active' && !p.portfolioHidden))
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
  const recent = dataset.sessions.filter(
    (s) => (!s.memoryKind || s.memoryKind === 'work') && !s.archived && Date.parse(s.updatedAt) > Date.now() - 86400000,
  );
  const doing = dataset.tasks.filter((t) => t.status === 'doing' && !queue.tasks.includes(t));
  const upcoming = dataset.tasks
    .filter(
      (t) =>
        t.status === 'open' && t.dueDate && t.dueDate.slice(0, 10) > today() && !queue.tasks.includes(t),
    )
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
  const open = dataset.tasks
    .filter((t) => t.status === 'open' && !t.dueDate && !queue.tasks.includes(t))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const busy = rooms.find((r) => r.id === busyRoomId);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-terracotta">
            Caderno de bordo ·{' '}
            {new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </div>
          <h1 className="font-editorial text-[32px] leading-tight text-ink m-0">Agora</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {dataset.projects.length > 0 && (
            <div
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1"
              title="Atividade agregada dos projetos nos últimos 14 dias"
            >
              <span className="text-[11px] text-ink-quiet">Ritmo 14d</span>
              <MiniChart
                values={Array.from({ length: 14 }, (_, i) =>
                  dataset.projects.reduce((sum, p) => sum + (p.activity14d?.[i] ?? 0), 0),
                )}
                variant="area"
                tone="success"
                width={88}
                height={22}
                ariaLabel="Ritmo de atividade nos últimos 14 dias"
              />
            </div>
          )}
          <Button size="sm" onClick={() => navigate('settings')}>
            Preferências do Hermes
          </Button>
        </div>
      </div>
      <Capture />
      <MetricStrip
        items={[
          {
            label: 'Pede decisão',
            value: queue.count,
            hint: 'Respostas, pendências e riscos',
            onClick: () => navigate('attention'),
          },
          {
            label: 'Processos ativos',
            value: procs.length,
            hint: procs.reduce((n, p) => n + p.rssMiB, 0).toFixed(1) + ' MiB RSS',
            onClick: () => navigate('environment'),
          },
          {
            label: 'Conversas em 24h',
            value: recent.length,
            hint: dataset.sessions.length + ' no índice',
            onClick: () => navigate('sessions'),
          },
          {
            label: 'Projetos ativos',
            value: projects.length,
            hint: 'Explorar no Atlas',
            onClick: () => navigate('atlas'),
          },
        ]}
      />
      <Frame
        title="Pede decisão"
        count={queue.count}
        action={
          <Button size="sm" variant="ghost" onClick={() => navigate('attention')}>
            Abrir fila <ArrowUpRight className="w-3.5 h-3.5" />
          </Button>
        }
      >
        <Replies queue={queue} />
        {queue.risks.slice(0, 3).map((a) => (
          <EntityRow
            key={a.id}
            title={a.title}
            meta={a.reason}
            right={<Badge tone="warn">{a.destination}</Badge>}
            onClick={() => navigate('attention')}
          />
        ))}
        <Tasks items={queue.tasks.slice(0, 3)} />
        {!queue.count && <p className="text-[13px] text-ink-quiet">Sem pendências na fila.</p>}
      </Frame>
      {dataset.environment.processes.filter((p) => p.state === 'active').length > 0 && (
        <Frame
          title="Em execução agora"
          count={dataset.environment.processes.filter((p) => p.state === 'active').length}
          variant="sunk"
          action={
            <Button size="sm" variant="ghost" onClick={() => navigate('environment')}>
              Abrir Ambiente <ArrowUpRight className="w-3.5 h-3.5" />
            </Button>
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {dataset.environment.processes
              .filter((p) => p.state === 'active')
              .slice(0, 4)
              .map((pr) => (
                <button
                  key={pr.pid}
                  type="button"
                  onClick={() =>
                    pr.projectId
                      ? navigate('project', { projectId: pr.projectId, tab: 'environment' })
                      : navigate('environment')
                  }
                  className="flex items-center justify-between gap-3 rounded-[6px] border border-border bg-card px-3 py-2 text-left text-[12.5px] hover:bg-paper-hover cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <StatusDot status="success" />
                    <div className="min-w-0">
                      <div className="font-medium text-foreground truncate">
                        {pr.name} · PID {pr.pid}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {pr.projectName ?? 'Sistema'}
                        {pr.ports.length ? ` · :${pr.ports.join(', :')}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 tabular-nums text-[12px] text-ink-soft">
                    <span className="inline-flex items-center gap-1">
                      <Cpu className="w-3 h-3 text-muted" /> {pr.cpuPercent}%
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Activity className="w-3 h-3 text-moss" /> {pr.rssMiB} MiB
                    </span>
                  </div>
                </button>
              ))}
          </div>
        </Frame>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Frame
          title="Onde retomar"
          variant="sunk"
          className="min-w-0"
          action={
            <Button size="sm" variant="ghost" onClick={() => navigate('resume')}>
              Ver histórico
            </Button>
          }
        >
          {projects.slice(0, 6).map((p) => (
            <EntityRow
              key={p.id}
              title={p.name}
              meta={
                p.nextStep ||
                dataset.sessions.find((s) => s.projectId === p.id && (!s.memoryKind || s.memoryKind==='work'))?.title ||
                when(p.lastActivityAt)
              }
              right={<ActivityStrip14d values={p.activity14d} />}
              onClick={() => navigate('project', { projectId: p.id })}
            />
          ))}
        </Frame>
        <div className="min-w-0">
          <HermesPanel />
        </div>
      </div>
      {(() => {
        const harnessesList = ['Hermes', 'Codex', 'Claude', 'Antigravity', 'Pi'] as const;
        const fleet = harnessesList.map((name) => {
          const sessions = dataset.sessions.filter((s) => s.tool === name && !s.archived && (!s.memoryKind || s.memoryKind==='work'));
          const latest = sessions[0];
          const isRunning = name!=='Pi' && Boolean(busy?.participants.includes(name));
          const recent24h = sessions.some(
            (s) => s.updatedAt && Date.parse(s.updatedAt) > Date.now() - 86400000,
          );
          const projName = latest
            ? dataset.projects.find((p) => p.id === latest.projectId)?.name
            : undefined;
          return {
            id: name.toLowerCase(),
            name,
            model:
              name==='Pi' ? latest?.model || 'Roam e CLI' : preferences.models[name] ||
              (name === 'Hermes' ? 'deepseek-v4.1-flash' : 'padrão'),
            role: `${sessions.length} sessões`,
            status: (isRunning ? 'running' : recent24h ? 'success' : 'pending') as
              | 'running'
              | 'success'
              | 'pending',
            mission: latest
              ? { id: projName ?? latest.projectId, label: latest.title }
              : undefined,
          };
        });
        return (
          <Frame
            title="Frota de agentes"
            count={fleet.length}
            variant="sunk"
            action={
              <Button size="sm" variant="ghost" onClick={() => navigate('chat')}>
                Abrir Chat <ArrowUpRight className="w-3.5 h-3.5" />
              </Button>
            }
          >
            <div className="-mx-2">
              {fleet.map((agent) => (
                <AgentFleetRow
                  key={agent.id}
                  agent={agent}
                  onClick={() => {
                    if (agent.name==='Pi') {
                      navigate('sessions');
                      useBordoStore.setState({sessionFilter:{tool:'Pi',project:'',origin:'',period:''},sessionSearch:''});
                      return;
                    }
                    const harness = agent.name as 'Hermes' | 'Codex' | 'Claude' | 'Antigravity';
                    const existing = rooms.find((r) => r.participants.includes(harness));
                    if (existing) {
                      selectRoom(existing.id);
                    } else {
                      createRoom({ projectId: null, participants: [harness], title: `Conversa com ${harness}` });
                    }
                    navigate('chat');
                  }}
                />
              ))}
            </div>
          </Frame>
        );
      })()}
      <Frame
        title="Em execução"
        count={procs.length + (busy ? 1 : 0)}
        subtitle={'Processos com CPU ≥ 0,5% na leitura de ' + when(dataset.environment.sampledAt)}
        action={
          <Button size="sm" variant="ghost" onClick={() => navigate('environment')}>
            Ver Ambiente
          </Button>
        }
      >
        {busy && (
          <EntityRow
            title={busy.title}
            meta="Turno do Chat em andamento"
            onClick={() => {
              useBordoStore.getState().selectRoom(busy.id);
              navigate('chat');
            }}
          />
        )}
        {procs.slice(0, 4).map((p) => (
          <EntityRow
            key={p.pid}
            title={p.projectName || p.name}
            meta={p.name + ' · PID ' + p.pid + ' · ' + p.ports.map((x) => ':' + x).join(', ')}
            right={p.rssMiB + ' MiB · ' + p.cpuPercent + '% CPU'}
            onClick={() =>
              p.projectId
                ? navigate('project', { projectId: p.projectId, tab: 'environment' })
                : navigate('environment')
            }
          />
        ))}
        {!busy && !procs.length && (
          <p className="text-[13px] text-muted">Nenhum processo ativo na última leitura.</p>
        )}
      </Frame>
      {(
        [
          ['Em andamento', doing],
          ['Próximos prazos', upcoming],
          ['Tarefas recentes', open],
        ] as const
      ).map(
        ([title, items]) =>
          items.length > 0 && (
            <details
              key={title}
              className="bg-card border border-line rounded-[8px] px-5 py-4"
              open={title === 'Em andamento'}
            >
              <summary className="cursor-pointer font-editorial text-[19px]">
                {title} · {items.length}
              </summary>
              <Tasks items={items} />
            </details>
          ),
      )}
    </div>
  );
}

export function AttentionView() {
  const { dataset, resolveAttention, undoAttention, navigate, selectRoom } = useBordoStore();
  const queue = useQueue();
  const history = dataset.attention.filter((a) => !active(a));
  const [review,setReview]=useState<{ids:string[];text:string}>();
  const [working,setWorking]=useState(false);
  const eligible=queue.risks.filter(informational);
  async function defer(ids:string[],confirm=false) {
    setWorking(true);
    try {
      const text=await executeTriageAction({op:confirm?'attention_snooze':'attention_preview',args:{attentionIds:ids}},[]);
      if (confirm) {setReview(undefined);useBordoStore.getState().notify(text);}
      else setReview({ids,text});
    } catch (e) {
      setReview(undefined);
      useBordoStore.getState().notify(e instanceof Error?e.message:'Não foi possível adiar.');
    } finally {setWorking(false);}
  }
  const seen = queue.answers.filter((a) => a.seen);
  const recent = new Map<string, Set<string>>();
  for (const s of dataset.sessions) {
    if (!s.updatedAt || s.archived || (s.memoryKind && s.memoryKind!=='work') || Date.parse(s.updatedAt) <= Date.now() - 86400000) continue;
    if (!recent.has(s.projectId)) recent.set(s.projectId, new Set());
    recent.get(s.projectId)!.add(s.tool);
  }
  const overlap = dataset.projects.filter((p) => (recent.get(p.id)?.size ?? 0) > 1);
  const segs = [
    { label: 'Respostas', count: queue.pending.length, color: '#558f79' },
    { label: 'Tarefas', count: queue.tasks.length, color: '#c56744' },
    { label: 'Alertas', count: queue.risks.length, color: '#c78b2a' },
    { label: 'Sobreposições', count: overlap.length, color: '#4f84a8' },
  ];
  const segTotal = Math.max(1, segs.reduce((s, x) => s + x.count, 0));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-editorial text-[30px] text-ink m-0">Atenção</h1>
        <span className="font-mono text-[12px] text-ink-quiet">
          {queue.pending.length + queue.tasks.length + queue.risks.length + overlap.length} itens na fila
        </span>
      </div>
      <section className="rounded-[10px] border border-line bg-card p-3.5 space-y-2">
        <div className="h-[8px] rounded-full bg-paper-sunk overflow-hidden flex gap-0.5">
          {segs.map((seg) =>
            seg.count > 0 ? (
              <div
                key={seg.label}
                style={{ width: `${((seg.count / segTotal) * 100).toFixed(1)}%`, backgroundColor: seg.color }}
                className="h-full rounded-full"
                title={`${seg.label}: ${seg.count}`}
              />
            ) : null,
          )}
        </div>
        <div className="flex flex-wrap gap-3 text-[11.5px]">
          {segs.map((seg) => (
            <span key={seg.label} className="inline-flex items-center gap-1.5 text-ink-soft">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: seg.color }} />
              <span>{seg.label}</span>
              <span className="font-mono font-semibold text-foreground">{seg.count}</span>
            </span>
          ))}
        </div>
      </section>
      <Frame
        title="Respostas para revisar"
        count={queue.pending.length}
        subtitle="Marcar como vista registra sua leitura e preserva o conteúdo da conversa."
      >
        {queue.pending
          .filter((item) => Boolean(item.failure))
          .map(({ room, m, failure }) => (
            <div key={`stuck-${room.id}`} className="mb-2">
              <StuckNeedsInputCard
                id={room.id.slice(0, 8)}
                reason="tool-failure"
                question={failure?.error ?? 'Falha na execução da última rodada.'}
                agent={{ name: m.agent ?? 'Agente', model: m.model }}
                mission={{ id: 'chat', label: room.title }}
                onOpenThread={() => {
                  selectRoom(room.id);
                  navigate('chat');
                }}
              />
            </div>
          ))}
        <Replies queue={queue} all />
        {!queue.pending.length && <p className="text-[13px] text-muted">Nenhuma resposta nova.</p>}
      </Frame>
      {!!queue.tasks.length && (
        <Frame title="Tarefas em aberto e prazos até hoje" count={queue.tasks.length} subtitle="Inclui capturas locais e tarefas com prazo até hoje. Clique no título para consultar os detalhes.">
          <Tasks items={queue.tasks} />
        </Frame>
      )}
      {!!queue.risks.length && (
        <Frame title="Alertas" count={queue.risks.length} subtitle="Riscos permanecem à vista. Você pode adiar os avisos informativos até amanhã às 9h.">
          {!!eligible.length && <div className="flex items-center gap-2 flex-wrap text-[13px]">
            {!review ? <Button size="sm" disabled={working} onClick={()=>void defer(eligible.slice(0,100).map(a=>a.id))}>
              Rever {Math.min(eligible.length,100)} aviso(s) para adiar
            </Button> : <>
              <p className="w-full whitespace-pre-wrap break-words">{review.text}</p>
              <Button size="sm" disabled={working} onClick={()=>void defer(review.ids,true)}>Confirmar adiamento</Button>
              <Button size="sm" disabled={working} variant="ghost" onClick={()=>setReview(undefined)}>Cancelar</Button>
            </>}
          </div>}
          {queue.risks.map((a) => (
            <div
              key={a.id}
              className="py-3 border-b border-line-soft last:border-0 text-[13px] space-y-2"
            >
              <div className="font-medium text-[14px]">{a.title}</div>
              <p className="text-xs text-ink-quiet">{informational(a) ? 'Informativo' : a.kind==='risk'?'Risco':'Decisão'} · {a.projectName} · {when(a.createdAt)}</p>
              <p>{a.reason}</p>
              <p>{a.consequence}</p>
              <p className="text-ink-quiet break-all">{a.evidence}</p>
              <div className="flex gap-2 flex-wrap">
                <Button
                  size="sm"
                  variant="primary"
                  title={a.consequence}
                  onClick={() =>
                    a.kind==='deliverable' && (a as Notice).deliveryId
                      ? openQuickLook(a.evidence)
                      : a.destination.startsWith('Ambiente')
                      ? navigate('environment')
                      : navigate('project', { projectId: a.projectId })
                  }
                >
                  Abrir {a.destination}
                </Button>
                <Button
                  size="sm"
                  title="Remove apenas o alerta da fila. Nenhum arquivo ou serviço será alterado."
                  variant="ghost"
                  onClick={() => resolveAttention(a.id, 'dismissed')}
                >
                  Arquivar aviso
                </Button>
              </div>
            </div>
          ))}
        </Frame>
      )}
      {!!overlap.length && (
        <Frame
          title="Mais de um agente em 24h"
          subtitle="Confira se as conversas mexeram nos mesmos arquivos. A proximidade por si só não indica conflito."
          count={overlap.length}
        >
          {overlap.map((p) => (
            <EntityRow
              key={p.id}
              title={p.name}
              meta={[...recent.get(p.id)!].join(' · ')}
              onClick={() => navigate('project', { projectId: p.id, tab: 'sessions' })}
            />
          ))}
        </Frame>
      )}
      {!!(history.length + seen.length) && (
        <Frame title="Histórico de leitura" count={history.length + seen.length} variant="sunk">
          {seen.map(({ room, m }) => (
            <EntityRow
              key={room.id}
              title={room.title}
              meta={when(m.createdAt)}
              onClick={() => {
                selectRoom(room.id);
                navigate('chat');
              }}
              right={
                <Button
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    queue.setSeen(room.id, '');
                  }}
                >
                  Marcar pendente
                </Button>
              }
            />
          ))}
          {history.map((a) => (
            <EntityRow
              key={a.id}
              title={a.title}
              meta={(a as Notice).snoozedUntil ? 'Retorna em '+when((a as Notice).snoozedUntil!) : 'Arquivado'}
              right={
                <Button size="sm" onClick={() => undoAttention(a.id)}>
                  <Undo2 className="w-3.5 h-3.5" />
                  Desfazer
                </Button>
              }
            />
          ))}
        </Frame>
      )}
    </div>
  );
}

export function ResumeView() {
  const { rooms, drafts, dataset, selectRoom, navigate } = useBordoStore();
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(24);
  const withDraft = rooms.filter((r) => drafts[r.id]?.trim());
  const sessions = dataset.sessions
    .filter(
      (s) =>
        !s.archived && (!s.memoryKind || s.memoryKind==='work') &&
        [s.projectName, s.tool, s.title, s.preview]
          .join(' ')
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const select = (s: SessionRecord) => {
    useBordoStore.setState({ activeSessionUid: s.uid });
    navigate('sessions', { projectId: s.projectId });
  };
  return (
    <div className="space-y-4">
      <h1 className="font-editorial text-[30px] text-ink m-0">Retomar</h1>
      <Frame title="Rascunhos do Chat" count={withDraft.length}>
        {withDraft.map((r) => (
          <EntityRow
            key={r.id}
            title={r.title}
            meta={drafts[r.id]}
            right={<Badge tone="terracotta">Continuar</Badge>}
            onClick={() => {
              selectRoom(r.id);
              navigate('chat');
            }}
          />
        ))}
        {!withDraft.length && <p className="text-[13px] text-muted">Sem rascunhos pendentes.</p>}
      </Frame>
      <Frame
        title="Conversas recentes"
        count={sessions.length}
        variant="sunk"
        action={
          <input
            type="search"
            aria-label="Buscar conversas recentes"
            value={query}
            placeholder="Projeto, agente ou assunto…"
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(24);
            }}
            className="bg-card rounded-[5px] text-[13px] border border-line px-3 py-1.5"
          />
        }
      >
        {sessions.slice(0, limit).map((s) => (
          <EntityRow
            key={s.uid}
            title={s.title}
            meta={[s.projectName, when(s.updatedAt), s.preview].filter(Boolean).join(' · ')}
            right={<AgentBadge agent={s.tool} />}
            actions={desktopRestriction(s) ? <Button size="sm" title={desktopRestriction(s)} onClick={()=>select(s)}>Ler no Bordo</Button> :
              <Button
                size="sm"
                onClick={() =>
                  openOriginThread(s.tool, s.id, (s as SessionRecord & { desktopId?: string }).desktopId)
                }
              >
                Abrir na origem
              </Button>
            }
            onClick={() => select(s)}
          />
        ))}
        {limit < sessions.length && (
          <Button size="sm" className="mt-3" onClick={() => setLimit(limit + 48)}>
            Mostrar mais
          </Button>
        )}
      </Frame>
    </div>
  );
}

export function NotesView() {
  const { dataset, toggleTaskStatus, relinkTask } = useBordoStore();
  const [closed, setClosed] = useState(false);
  const [layout, setLayout] = useState<'board' | 'list'>('board');
  const openCount = dataset.tasks.filter((t) => t.projectId === null && t.status !== 'completed').length;
  const closedCount = dataset.tasks.filter((t) => t.projectId === null && t.status === 'completed').length;
  const loose = dataset.tasks.filter(
    (t) => t.projectId === null && (t.status === 'completed') === closed,
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-editorial text-[30px] text-ink m-0">Notas e Soltas</h1>
          <p className="text-[12.5px] text-ink-quiet mt-1 mb-0">
            {openCount} abertas · {closedCount} concluídas
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant={layout === 'board' ? 'primary' : 'ghost'}
            onClick={() => setLayout('board')}
          >
            Mural
          </Button>
          <Button
            size="sm"
            variant={layout === 'list' ? 'primary' : 'ghost'}
            onClick={() => setLayout('list')}
          >
            Lista
          </Button>
        </div>
      </div>
      <Capture />
      <Frame
        title={closed ? 'Concluídas' : 'Sem projeto'}
        count={loose.length}
        subtitle="Vincule cada captura a um projeto quando souber onde ela pertence."
        action={
          <Button size="sm" onClick={() => setClosed(!closed)}>
            {closed ? 'Ver abertas' : 'Ver concluídas'}
          </Button>
        }
      >
        {layout === 'board' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {loose.map((t) => (
              <article
                key={t.id}
                className="rounded-[9px] border border-line bg-paper p-3.5 flex flex-col gap-2.5"
              >
                <div className="text-[13.5px] text-foreground leading-snug break-words">
                  {t.id.startsWith('api-task-') ? (
                    <button
                      type="button"
                      className="cursor-pointer text-left hover:underline font-medium"
                      onClick={() => openTask(t.id)}
                      title="Abrir ficha da tarefa"
                    >
                      {t.title}
                    </button>
                  ) : (
                    <span>{t.title}</span>
                  )}
                </div>
                <div className="font-mono text-[10.5px] text-ink-quiet">
                  {when(t.createdAt)} · {t.source}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 mt-auto pt-2 border-t border-line-soft">
                  <select
                    aria-label={'Vincular ' + t.title + ' a um projeto'}
                    defaultValue=""
                    className="flex-1 min-w-[130px] rounded-[5px] border border-line-input bg-card px-2 py-1 text-[11.5px]"
                    onChange={(e) => {
                      if (e.target.value) relinkTask(t.id, e.target.value);
                      e.target.value = '';
                    }}
                  >
                    <option value="">Vincular a projeto…</option>
                    {dataset.projects
                      .filter(
                        (p) =>
                          !t.id.startsWith('api-task-') ||
                          p.source !== 'mac' ||
                          !!(p as { apiId?: string }).apiId,
                      )
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                  <Button size="sm" variant="ghost" onClick={() => toggleTaskStatus(t.id)}>
                    {closed ? 'Reabrir' : 'Concluir'}
                  </Button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          loose.map((t) => (
            <div
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3 border-b border-line-soft text-[13px]"
            >
              <div className="min-w-0 flex-1">
                {t.id.startsWith('api-task-') ? (
                  <button
                    className="cursor-pointer break-words text-left hover:underline"
                    onClick={() => openTask(t.id)}
                    title="Abrir ficha da tarefa"
                  >
                    {t.title}
                  </button>
                ) : (
                  <div className="break-words">{t.title}</div>
                )}
                <div className="text-[12px] text-muted">
                  {when(t.createdAt)} · {t.source}
                </div>
              </div>
              <Button size="sm" variant="ghost" onClick={() => toggleTaskStatus(t.id)}>
                {closed ? 'Reabrir' : 'Concluir'}
              </Button>
              <select
                aria-label={'Vincular ' + t.title + ' a um projeto'}
                defaultValue=""
                className="max-w-[220px] rounded-[5px] border border-line-input bg-paper px-2 py-1"
                onChange={(e) => {
                  if (e.target.value) relinkTask(t.id, e.target.value);
                  e.target.value = '';
                }}
              >
                <option value="">Vincular a projeto…</option>
                {dataset.projects
                  .filter(
                    (p) =>
                      !t.id.startsWith('api-task-') ||
                      p.source !== 'mac' ||
                      !!(p as { apiId?: string }).apiId,
                  )
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>
          ))
        )}
        {!loose.length && (
          <EmptyState
            title="Nenhuma nota nesta lista"
            description="Capturas sem projeto ficam aqui até você organizá-las."
          />
        )}
      </Frame>
      <TaskArchive />
    </div>
  );
}
