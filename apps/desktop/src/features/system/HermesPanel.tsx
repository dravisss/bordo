import React, { useEffect, useState, useSyncExternalStore } from 'react';
import type { BordoDataset, Project } from '@bordo/domain';
import { Badge, Button, Frame } from '@bordo/ui';
import { invokeNative, isNativeHost } from '../../bridge/client';
import { useBordoStore } from '../../store/useBordoStore';

type Report = {
  routineId?: string;
  fingerprint?: string;
  checkedAt?: number;
  lateSeconds?: number;
  notice?: { source: string; action: string };
  history?: Array<{
    at: number;
    status: string;
    error?: string;
    cost?: number;
    tokensIn?: number;
    tokensOut?: number;
  }>;
  used?: number;
  limit?: number;
  at?: number;
  nextAt?: number;
  fresh?: boolean;
  failure?: string;
  error?: string;
  model?: string;
  rows?: Array<{ uid: string; title: string; tool: string }>;
  result?: {
    sinal: string;
    passo: string;
    medida: string;
    sources: string[];
    recs: Array<{ verbo: string; acao: string; tipo: string; motivo: string; fonte: number }>;
  };
};
type Daily = { dailyAt: string; since: number };
type Config = {
  daily: Record<string, Daily>;
  paused: Record<string, boolean>;
  allowed: Record<string, string>;
  hidden: Record<string, number>;
};
const key = 'bordo:analysis:v1';
function load(): Config {
  try {
    const cfg = JSON.parse(localStorage.getItem(key) || '{}');
    return {
      daily: cfg.daily ?? {},
      paused: cfg.paused ?? {},
      allowed: cfg.allowed ?? {},
      hidden: cfg.hidden ?? {},
    };
  } catch {
    return { daily: {}, paused: {}, allowed: {}, hidden: {} };
  }
}
let config = load();
const reports = new Map<string, Report>();
const pending = new Map<string, string>();
let revision = 0;
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function publish() {
  revision++;
  listeners.forEach((fn) => fn());
}
function save(next: Config) {
  try {
    localStorage.setItem(key, JSON.stringify(next));
    if (localStorage.getItem(key) !== JSON.stringify(next)) throw new Error();
    config = next;
  } catch {
    useBordoStore.getState().notify('Não foi possível salvar a preferência de análise.');
    return false;
  }
  publish();
  return true;
}
function roots(p: Project) {
  const paths = (p as Project & { roots?: string[] }).roots ?? [p.root];
  return [...new Set(paths.filter((path) => path.startsWith('/')))].sort();
}
function permitted(p: Project) {
  const { dataset } = useBordoStore.getState();
  const blocked = (dataset as { privateProjects?: Record<string, boolean> }).privateProjects;
  return roots(p).length > 0 && !p.private && !blocked?.[p.name] && !blocked?.[p.id];
}
function enabled(p: Project) {
  return permitted(p) && config.allowed[p.id] === JSON.stringify([p.name, ...roots(p)]);
}
function allow(p: Project, yes: boolean, pause = false, clock?: string) {
  const daily = { ...config.daily };
  if (!yes || !enabled(p)) {
    delete daily[p.id];
    if (yes && clock) daily[p.id] = { dailyAt: clock, since: Math.floor(Date.now() / 1000) };
  }
  const allowed = { ...config.allowed };
  if (yes && permitted(p)) allowed[p.id] = JSON.stringify([p.name, ...roots(p)]);
  else delete allowed[p.id];
  const paused = { ...config.paused };
  if (yes && pause) paused[p.id] = true;
  else delete paused[p.id];
  const saved = save({ ...config, allowed, paused, daily });
  if (saved && reports.get(p.id)) reports.set(p.id, { ...reports.get(p.id), nextAt: undefined });
  return saved;
}
function executing() {
  return [...pending.values()].some((v) => v !== 'check');
}
async function request(p: Project, action: 'check' | 'manual' | 'run') {
  const { preferences } = useBordoStore.getState();
  if (!isNativeHost() || !permitted(p) || pending.has(p.id)) return;
  if (action !== 'check' && executing()) return;
  if (action === 'run' && (!enabled(p) || config.paused[p.id] || preferences.hermesAuto.paused)) return;
  pending.set(p.id, action);
  publish();
  try {
    const res = await invokeNative<Report>(
      'automatico',
      {
        project: p.name,
        roots: roots(p),
        action,
        saved: JSON.stringify({
          mode: 'real',
          automatico: {
            ...(enabled(p) ? config.daily[p.id] : {}),
            paused: preferences.hermesAuto.paused || !!config.paused[p.id],
            allowed: enabled(p) ? { [p.name]: roots(p) } : {},
          },
        }),
      },
      action === 'check' ? 20000 : 140000,
    );
    const latest = useBordoStore.getState().dataset.projects.find((x) => x.id === p.id);
    if (
      !latest ||
      !permitted(latest) ||
      latest.name !== p.name ||
      JSON.stringify(roots(latest)) !== JSON.stringify(roots(p))
    ) {
      reports.delete(p.id);
      return;
    }
    reports.set(p.id, res ?? { error: 'Não foi possível consultar o Hermes neste Mac.' });
    if (
      action === 'run' &&
      res?.notice &&
      enabled(p) &&
      !config.paused[p.id] &&
      !useBordoStore.getState().preferences.hermesAuto.paused
    ) {
      useBordoStore.getState().notify(p.name + ' · ' + res.notice.action);
    }
    if (typeof res?.used === 'number') {
      const state = useBordoStore.getState();
      if (res.used !== state.preferences.hermesAuto.usedLast24h)
        state.updatePreferences({
          hermesAuto: { ...state.preferences.hermesAuto, usedLast24h: res.used },
        });
    }
    return res;
  } catch {
    reports.set(p.id, { error: 'Conexão interrompida.' });
  } finally {
    pending.delete(p.id);
    publish();
  }
}

const previews = new Map<string, { signature: string; until: number }>();
const signature = (p: Project, r: Report) =>
  JSON.stringify([p.id, p.name, roots(p), r.routineId, r.fingerprint]);
const when = (at: number) => new Date(at * 1000).toLocaleString('pt-BR');
function statusOf(p: Project) {
  if (!enabled(p)) return 'Sob demanda';
  if (config.paused[p.id]) return 'Pausada neste projeto';
  return useBordoStore.getState().preferences.hermesAuto.paused ? 'Pausa global ativa' : 'Ativa';
}
function terms(clock?: string) {
  return (
    'Até 3 títulos elegíveis vão ao Hermes via OpenCode Go com DeepSeek Flash. ' +
    'Aviso local em Sugestões do Hermes. Com o Bordo aberto, ' +
    (clock
      ? 'verificação diária às ' + clock + ' com aviso apenas para novos riscos. '
      : 'intervalo de 6h por projeto. ') +
    'No máximo ' +
    '6 chamadas automáticas em 24h no total. Sem teto monetário garantido. Fuso ' +
    Intl.DateTimeFormat().resolvedOptions().timeZone +
    '. Após repouso, uma verificação do estado mais recente, sem repetir horários perdidos.'
  );
}
function recent(r: Report) {
  const row = r.history?.[0];
  const parts = [
    r.failure,
    r.nextAt && r.nextAt > Date.now() / 1000 ? 'Próxima janela em ' + when(r.nextAt) : '',
    r.lateSeconds ? 'Janela vencida há ' + Math.floor(r.lateSeconds / 60) + ' min' : '',
  ];
  if (row)
    parts.push(
      'Última tentativa ' +
        when(row.at) +
        ' · ' +
        row.status +
        (row.cost != null ? ' · US$ ' + row.cost : ' · custo não informado'),
    );
  return parts.filter(Boolean).join(' · ');
}

// Invoke only from the reviewed action handler. The model cannot supply paths,
// schedule a shell command, change the global pause or authorize another project.
export async function executeRoutineAction(
  { op, args }: { op: string; args: Record<string, unknown> },
  data: BordoDataset,
): Promise<string> {
  const target = data.projects.find((x) => x.id === args.projectId);
  const current = () => useBordoStore.getState().dataset.projects.find((x) => x.id === args.projectId);
  const p = current();
  if (
    !p ||
    !target ||
    !permitted(p) ||
    target.private ||
    target.name !== p.name ||
    JSON.stringify(roots(target)) !== JSON.stringify(roots(p))
  )
    throw new Error('Confira o projeto e a privacidade antes de continuar.');
  if (!isNativeHost()) throw new Error('Abra o Bordo no Mac para consultar a rotina.');
  if (op === 'routine_pause' || op === 'routine_disable') {
    if (!enabled(p)) throw new Error('Este projeto não tem uma rotina ativa.');
    if (!allow(p, op === 'routine_pause', true)) throw new Error('Não foi possível persistir a mudança.');
    previews.delete(p.id);
    return (
      p.name +
      ' · ' +
      (reports.get(p.id)?.routineId ?? p.id) +
      ' · ' +
      statusOf(p) +
      (pending.get(p.id) === 'run' ? '. A execução que já começou pode terminar.' : '')
    );
  }
  if (!['routine_status', 'routine_test', 'routine_preview', 'routine_enable', 'routine_resume'].includes(op))
    throw new Error('Operação de rotina desconhecida.');
  if (pending.has(p.id)) throw new Error('Aguarde o fim da consulta deste projeto.');
  const clock = enabled(p) ? config.daily[p.id]?.dailyAt : args.dailyAt;
  if (clock !== undefined && (typeof clock !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)))
    throw new Error('Informe um horário local válido em HH:MM.');
  if (enabled(p) && args.dailyAt !== undefined && args.dailyAt !== clock)
    throw new Error('Desative a rotina antes de escolher outro horário.');
  const r = await request(p, 'check');
  if (!r || r.error || !r.routineId || !r.fingerprint)
    throw new Error(r?.error || 'Não foi possível verificar a rotina no Mac.');
  const live = current();
  if (!live || !permitted(live) || signature(live, r) !== signature(p, r))
    throw new Error('O projeto mudou. Refaça a prévia.');
  const id = p.name + ' · ' + r.routineId;
  const reviewed = JSON.stringify([signature(p, r), clock, Intl.DateTimeFormat().resolvedOptions().timeZone]);
  if (op === 'routine_status')
    return [id, statusOf(p), recent(r), terms(clock), (r.used ?? 0) + ' de 6 chamadas em 24h']
      .filter(Boolean)
      .join(' · ');
  if (op === 'routine_test' || op === 'routine_preview') {
    const first = r.rows?.[0];
    if (op === 'routine_preview' && first)
      previews.set(p.id, { signature: reviewed, until: Date.now() + 600000 });
    return [
      id,
      statusOf(p),
      terms(clock),
      'Apenas simulação local. Nenhuma chamada ao modelo ou alteração na agenda.',
      first
        ? 'Exemplo de aviso · Revisar “' + first.title + '” em ' + first.tool + '.'
        : 'Sem títulos elegíveis.',
      r.fresh ? 'Sem mudança nas fontes. Nenhum aviso seria emitido.' : recent(r),
    ]
      .filter(Boolean)
      .join(' ');
  }
  const preview = previews.get(p.id);
  if (!r.rows?.length || !preview || preview.until < Date.now() || preview.signature !== reviewed)
    throw new Error('Solicite uma nova prévia dos títulos e limites antes de autorizar.');
  if (op === 'routine_resume' && (!enabled(p) || !config.paused[p.id]))
    throw new Error('Não há pausa deste projeto para retomar. Confira a pausa global.');
  if (op === 'routine_enable' && enabled(p))
    throw new Error('Rotina já cadastrada. Consulte o estado ou peça para retomar.');
  if (!allow(p, true, false, clock)) throw new Error('Não foi possível salvar a rotina.');
  previews.delete(p.id);
  return id + ' · ' + statusOf(p) + ' · ' + terms(clock);
}

export function HermesScheduler() {
  useEffect(() => {
    if (!isNativeHost()) return;
    let cursor = 0;
    const tick = () => {
      const s = useBordoStore.getState();
      if (executing() || s.preferences.hermesAuto.paused || s.assistantBusy || s.busyRoomId || s.refreshing)
        return;
      const pool = s.dataset.projects.filter((p) => enabled(p) && !config.paused[p.id]);
      if (!pool.length) return;
      for (let n = 0; n < pool.length; n++) {
        const project = pool[cursor++ % pool.length]!;
        if (pending.has(project.id) || (reports.get(project.id)?.nextAt ?? 0) * 1000 > Date.now()) continue;
        void request(project, 'run');
        break;
      }
    };
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) {
        config = load();
        reports.forEach((report) => { delete report.nextAt; });
        previews.clear();
        publish();
      }
    };
    window.addEventListener('storage', sync);
    const timer = window.setInterval(tick, 60000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return null;
}

export function HermesSettings() {
  useSyncExternalStore(subscribe, () => revision);
  const projects = useBordoStore((s) => s.dataset.projects);
  return (
    <div className="space-y-2">
      <p>
        Com o Bordo aberto, o Hermes analisa títulos alterados. Até 6 tentativas automáticas em 24 horas no
        total.
      </p>
      {Object.entries(config.allowed).map(([id]) => {
        const p = projects.find((x) => x.id === id);
        return (
          <div key={id} className="flex justify-between items-center gap-2">
            <span>
              {p?.name ?? 'Projeto ausente'} ·{' '}
              {p && enabled(p)
                ? statusOf(p) +
                  ' · ' +
                  (config.daily[id]?.dailyAt ? 'Diariamente às ' + config.daily[id]?.dailyAt : 'A cada 6h')
                : 'bloqueado'}
            </span>
            <Button
              size="sm"
              onClick={() => {
                const allowed = { ...config.allowed };
                delete allowed[id];
                const daily = { ...config.daily };
                delete daily[id];
                save({ ...config, allowed, daily });
              }}
            >
              Desativar
            </Button>
          </div>
        );
      })}
      {!Object.keys(config.allowed).length && (
        <p>Nenhum projeto autorizado. Confira os títulos na visão geral de um projeto para ativar.</p>
      )}
    </div>
  );
}

type LocalSource = {
  kind: 'project' | 'task' | 'session' | 'fact' | 'edge' | 'process';
  id: string;
  projectId: string;
  at: string;
};
type LocalSignal = {
  id: string;
  rule: string;
  title: string;
  reason: string;
  action: string;
  sources: LocalSource[];
};
type SignalReport = {
  projectId: string;
  asOf: string;
  signals: LocalSignal[];
  evaluated: string[];
  missing: string[];
  error?: string;
};

function sourceAction(data: BordoDataset, s: LocalSource) {
  const owner = data.projects.find((x) => x.id === s.projectId);
  if (!owner || owner.private || owner.status !== 'active' ||
    config.paused[owner.id] || config.hidden['signals-off:' + owner.id]) return;
  const open = (tab: 'overview' | 'environment' | 'memory') =>
    useBordoStore.getState().navigate('project', { projectId: owner.id, tab });
  switch (s.kind) {
    case 'project':
      if (s.id === owner.id) return { name: owner.name, go: () => open('overview') };
      break;
    case 'session': {
      const rows = data.sessions.filter((x) => x.uid === s.id);
      const row = rows[0];
      if (rows.length === 1 && row && !row.archived && row.projectId === owner.id && row.updatedAt === s.at)
        return { name: row.tool + ' · ' + row.title, go: () => {
          const state = useBordoStore.getState();
          state.navigate('sessions', { projectId: owner.id });
          void state.selectSessionDetail(row.uid, false, false, true);
        }};
      break;
    }
    case 'task': {
      const task = data.tasks.find((t) => t.id === s.id && t.projectId === owner.id && t.updatedAt === s.at);
      if (task && ['open', 'doing'].includes(task.status))
        return { name: task.title, go: () => window.dispatchEvent(new CustomEvent('bordo:task', { detail: task.id })) };
      break;
    }
    case 'fact': {
      const fact = data.memoryFacts.find((f) => f.id === s.id && f.projectId === owner.id && f.validFrom === s.at);
      if (fact && !fact.supersededBy)
        return { name: owner.name + ' · ' + fact.title, go: () => open('memory') };
      break;
    }
    case 'edge': {
      const edge = data.memoryEdges.find((e) => e.id === s.id && e.origin === 'declared' &&
        (owner.id === e.source || owner.id === e.target) && e.createdAt === s.at);
      if (edge) return { name: 'Relação · ' + edge.label, go: () =>
        useBordoStore.getState().navigate('atlas', { projectId: owner.id }) };
      break;
    }
    case 'process': {
      const proc = data.environment.processes.find((x) => String(x.pid) === s.id &&
        x.projectId === owner.id && x.observedAt === s.at && x.attribution === 'exact' && x.state === 'idle');
      if (proc) return { name: proc.name + ' · PID ' + proc.pid + ' · portas ' + proc.ports.join(', '),
        go: () => open('environment') };
    }
  }
}

const signalCriteria: Record<string, string> = {
  forgotten: 'Compromisso vencido e pelo menos 14 dias sem atividade conhecida. Projetos pausados ficam de fora.',
  possible_done: 'Teste sem simulação vinculado ao critério da tarefa e posterior à última edição. A tarefa continua aberta até revisão.',
  regression: 'Último sucesso e primeira falha posterior sem recuperação, no mesmo teste e ambiente. A mudança de resultado não estabelece a causa.',
  overlap: 'Referências ao mesmo caminho na mesma árvore. Uma menção ao arquivo não prova que os dois agentes o editaram.',
  reuse: 'Solução marcada como aprovada em outro projeto acessível. A restrição tem de coincidir exatamente.',
  skill: 'Sequência de ações marcada como aprovada em três sessões distintas. A criação da skill continua manual.',
  architecture: 'Registro de dependência após uma decisão vigente com restrição idêntica. Verifique possíveis exceções.',
  idle: 'Pasta atribuída ao projeto, porta aberta, ao menos 64 MiB de RAM e CPU abaixo de 0,5% nos 15 minutos anteriores ao índice. Uma medição isolada não comprova desperdício.',
  dependency: 'Relação de consumo declarada antes da mudança, com referência ao contrato. Confira a versão realmente usada.',
  priority: 'Bloqueio declarado entre projetos e tarefa com prazo nos próximos sete dias. Confirme se a tarefa afeta o bloqueio.',
};

function LocalSignals({ project: p }: { project: Project }) {
  const data = useBordoStore(s => s.dataset);
  const prefs = useBordoStore(s => s.preferences.hermesAuto);
  const [report, setReport] = useState<SignalReport>();
  const [error, setError] = useState(false);
  const [reload, requestRead] = useState(0);
  const offKey = 'signals-off:' + p.id;
  const optedOut = !!config.hidden[offKey];
  const paused = !prefs.enabled || prefs.paused || config.paused[p.id] || p.status !== 'active';
  const active = !paused && !optedOut && permitted(p) && isNativeHost() && (enabled(p) || reload > 0);
  useEffect(() => {
    let disposed = false;
    setReport(undefined);
    setError(false);
    if (!active) return;
    const read = async () => {
      const result = await invokeNative<SignalReport>('queryMemory', {
        action: 'knowledge.signals', projectId: p.id,
      }, 15000).catch(() => null);
      if (disposed) return;
      if (!result || result.error || result.projectId !== p.id ||
          !Array.isArray(result.signals) || !Array.isArray(result.evaluated)) setError(true);
      else setReport(result);
    };
    const timer = window.setTimeout(read, 0);
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [p.id, active, data.generatedAt, reload]);

  if (!isNativeHost() || paused) return null;
  const rows = active && report ? report.signals.map(signal => ({
    signal, refs: signal.sources.map(source => sourceAction(data, source)),
  })).filter(row => row.refs.length && row.refs.every(Boolean)) : [];
  const visible = rows.filter(({ signal }) => !(config.hidden[signal.id]! > Date.now()));
  const dismissed = rows.filter(({ signal }) => config.hidden[signal.id]! > Date.now());
  const hide = (id: string, until: number) => save({ ...config, hidden: { ...config.hidden, [id]: until } });
  return (
    <section className="space-y-2 border-y border-line-soft py-2" aria-label="Sinais locais">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <strong>Sinais locais</strong>
        {optedOut
          ? <Button variant="ghost" size="sm" onClick={() => hide(offKey, 0)}>Reativar sinais</Button>
          : <Button size="sm" variant="ghost" disabled={active && !report && !error}
              onClick={() => requestRead(n => n + 1)}>{active ? 'Reavaliar' : 'Verificar neste Mac'}</Button>}
      </div>
      {!optedOut && <>
        {!active && <p className="text-xs text-ink-quiet">Verifica o índice local sem enviar dados ou ativar a rotina.</p>}
        {active && !report && <p role="status">{error ? 'Leitura indisponível. Atualize o índice.' : 'Conferindo fontes…'}</p>}
        {active && report && <>
          <p className="text-xs text-ink-quiet">
            {report.evaluated.length} de 10 regras com dados · {new Date(report.asOf).toLocaleString('pt-BR')}
          </p>
          {!visible.length && <p className="text-ink-quiet">{rows.length < report.signals.length
            ? 'O acesso ou as fontes mudaram. Atualize o índice.' : 'Nenhum sinal pendente com os dados disponíveis.'}</p>}
          {visible.map(({ signal, refs }) => (
            <article key={signal.id} className="space-y-1.5 rounded-md border border-line-soft p-2.5">
              <div className="font-medium">{signal.title}</div>
              <p className="text-ink-quiet">{signal.reason}</p>
              <p>{signal.action}</p>
              <details className="space-y-1 text-xs">
                <summary className="cursor-pointer text-moss">Por que apareceu? · {refs.length} {refs.length === 1 ? 'fonte' : 'fontes'}</summary>
                <p className="text-ink-quiet">{signalCriteria[signal.rule]}</p>
                {refs.map((ref, index) => ref && (
                  <button type="button" key={index} className="block text-left text-moss hover:underline cursor-pointer text-xs [overflow-wrap:anywhere]"
                    onClick={ref.go}>{ref.name}</button>
                ))}
              </details>
              <div className="flex gap-1 flex-wrap">
                <Button size="sm" variant="ghost" onClick={() => hide(signal.id, Date.now() + 86400000)}>Adiar 24h</Button>
                <Button size="sm" variant="ghost" onClick={() => hide(signal.id, Number.MAX_SAFE_INTEGER)}>Não se aplica</Button>
              </div>
            </article>
          ))}
          {dismissed.map(({ signal }) => <Button key={signal.id} variant="ghost" size="sm"
            onClick={() => hide(signal.id, 0)}>Desfazer · {signal.title}</Button>)}
          <button type="button" className="text-xs text-ink-quiet hover:underline cursor-pointer"
            onClick={() => hide(offKey, 1)}>Desativar sinais deste projeto</button>
        </>}
      </>}
    </section>
  );
}

export function HermesPanel({ project }: { project?: Project }) {
  useSyncExternalStore(subscribe, () => revision);
  const { dataset, navigate, updateProjectField, createRoom, setDraft } = useBordoStore();
  const [draftTime, setDraftTime] = useState<Record<string, string>>({});
  const [chosen, choose] = useState('');
  const [simulation, setSimulation] = useState<{ id: string; text: string }>();
  const [undo, setUndo] = useState<{
    id: string;
    previous?: string;
    added?: string;
    project: string;
  } | null>(null);
  const choices = project ? [] : dataset.projects.filter(permitted);
  const p = project ?? choices.find((x) => x.id === chosen) ?? choices.find(enabled) ?? choices[0];
  const allowed = p && permitted(p);
  const paths = p ? roots(p).join(' · ') : '';
  useEffect(() => {
    if (p && allowed) void request(p, 'check');
  }, [p?.id, paths, allowed, dataset.generatedAt]);
  if (!p || !allowed)
    return (
      <Frame title="Sugestões do Hermes">
        <p className="text-[13px]">Análise disponível para projetos locais autorizados.</p>
      </Frame>
    );
  const r = reports.get(p.id),
    busy = pending.get(p.id),
    data = r?.result;
  const status =
    busy === 'check'
      ? 'Consultando o índice local…'
      : busy
        ? 'Analisando títulos com DeepSeek…'
        : r?.error ||
          r?.failure ||
          (!isNativeHost()
            ? 'Abra o aplicativo no Mac para analisar.'
            : !r?.rows?.length
              ? 'Sem títulos elegíveis neste projeto.'
              : data
                ? (r.fresh ? 'Análise atual' : 'Análise anterior') +
                  ' · ' +
                  new Date((r.at ?? 0) * 1000).toLocaleString('pt-BR')
                : 'Ainda não analisado.');
  const on = enabled(p);
  const clock = on ? config.daily[p.id]?.dailyAt : draftTime[p.id] || undefined;
  const hide = (id: string, until: number, added?: string) => {
    const previous = p.nextStep ?? '';
    const next =
      added && !previous.split('\n').includes(added) ? [previous, added].filter(Boolean).join('\n') : previous;
    if (next !== previous) updateProjectField(p.id, 'nextStep', next);
    setUndo({ id, project: p.id, previous, added: next !== previous ? next : undefined });
    save({ ...config, hidden: { ...config.hidden, [id]: until } });
  };
  const visible = (data?.recs ?? [])
    .map((rec, i) => ({ rec, id: [p.id, r?.at, i].join(':') }))
    .filter(({ id }) => (config.hidden[id] ?? 0) <= Date.now());
  return (
    <Frame
      title="Sugestões do Hermes"
      subtitle="Índice do Mac e análise opcional com DeepSeek Flash"
      action={<Badge tone={on ? 'moss' : 'neutral'}>{statusOf(p)}</Badge>}
    >
      <div className="text-[13px] space-y-3">
        {!project && (
          <select
            aria-label="Projeto para sugestões"
            className="w-full text-[13px] rounded-[5px] bg-paper border border-line p-2"
            value={p.id}
            onChange={(e) => choose(e.target.value)}
          >
            {choices.map((x) => (
              <option value={x.id} key={x.id}>
                {x.name}
                {enabled(x) ? ' · automático' : ''}
              </option>
            ))}
          </select>
        )}
        <LocalSignals key={JSON.stringify([p.id, paths, on])} project={p} />
        <p role="status" className={r?.failure || r?.error ? 'text-danger' : 'text-ink-quiet'}>
          {status}
        </p>
        {data && (
          <>
            <p>{data.sinal}</p>
            {visible.map(({ rec, id }) => {
              const source = data.sources?.[rec.fonte - 1];
              const s =
                source && dataset.sessions.find((x) => x.projectId === p.id && x.tool + x.id === source);
              return (
                <div key={id} className="space-y-1.5 border-t border-line-soft pt-2">
                  <Badge tone="moss">{rec.tipo}</Badge>
                  <div className="font-medium [overflow-wrap:anywhere]">
                    {rec.acao.length > 220 ? (
                      <details>
                        <summary className="cursor-pointer text-moss">{rec.verbo} · Ver ação completa</summary>
                        <p className="mt-1 text-ink">{rec.acao}</p>
                      </details>
                    ) : rec.acao}
                  </div>
                  <div className="text-ink-quiet [overflow-wrap:anywhere]">{rec.motivo}</div>
                  {s && (
                    <button
                      type="button"
                      className="max-w-full truncate text-moss underline cursor-pointer"
                      onClick={() => {
                        useBordoStore.setState({ activeSessionUid: s.uid });
                        navigate('sessions', { projectId: p.id });
                      }}
                    >
                      {s.tool} · {s.title}
                    </button>
                  )}
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" onClick={() => hide(id, Number.MAX_SAFE_INTEGER, rec.acao)}>
                      Adicionar ao próximo passo
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        const id = createRoom({
                          projectId: p.id,
                          participants: ['Hermes'],
                          title: rec.verbo,
                        });
                        setDraft(id, rec.acao);
                        navigate('chat');
                      }}
                    >
                      Preparar no Chat
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => hide(id, Date.now() + 86400000)}>
                      Adiar 24h
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => hide(id, Number.MAX_SAFE_INTEGER)}>
                      Dispensar
                    </Button>
                  </div>
                </div>
              );
            })}
            {!visible.length && <p>Nenhuma sugestão pendente desta análise.</p>}
            {undo && undo.project === p.id && (
              <Button
                size="sm"
                onClick={() => {
                  if (undo.added && p.nextStep === undo.added)
                    updateProjectField(p.id, 'nextStep', undo.previous ?? '');
                  hide(undo.id, 0);
                  setUndo(null);
                }}
              >
                Desfazer última ação
              </Button>
            )}
            <details>
              <summary className="cursor-pointer">Hipótese de desempenho</summary>
              <p>{data.medida}</p>
            </details>
          </>
        )}
        <details>
          <summary className="cursor-pointer text-moss">Conferir títulos e configurar análise</summary>
          {!on && (
            <div className="flex flex-wrap items-center gap-2 my-3">
              <label>
                Frequência{' '}
                <select
                  className="bg-paper border border-line rounded px-2 py-1"
                  value={draftTime[p.id] === undefined ? 'interval' : 'daily'}
                  onChange={(e) => {
                    const next = { ...draftTime };
                    if (e.target.value === 'daily') next[p.id] = '17:00';
                    else delete next[p.id];
                    setDraftTime(next);
                    setSimulation(undefined);
                  }}
                >
                  <option value="interval">A cada 6 horas</option>
                  <option value="daily">Diária · só novos riscos</option>
                </select>
              </label>
              {draftTime[p.id] !== undefined && (
                <label>
                  Horário local{' '}
                  <input
                    type="time"
                    required
                    className="bg-paper border border-line rounded px-2 py-1"
                    value={draftTime[p.id]}
                    onChange={(e) => {
                      setDraftTime({ ...draftTime, [p.id]: e.target.value });
                      setSimulation(undefined);
                    }}
                  />
                </label>
              )}
            </div>
          )}
          <p className="mt-2">{terms(clock)}</p>
          <div className="text-[12px] break-all text-ink-quiet mt-1">{paths}</div>
          <ol className="list-decimal pl-5 my-2">
            {r?.rows?.map((x) => (
              <li key={x.uid}>
                {x.tool} · {x.title}
              </li>
            ))}
          </ol>
          {r?.rows?.[0] && (
            <p className="my-2 text-ink-quiet">
              Exemplo de aviso · Revisar “{r.rows[0].title}” em {r.rows[0].tool}.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={!!busy || (!on && draftTime[p.id] === '')}
              onClick={() => {
                void executeRoutineAction(
                  { op: 'routine_test', args: { projectId: p.id, dailyAt: clock } },
                  dataset,
                )
                  .then((text) => setSimulation({ id: p.id, text }))
                  .catch((err: Error) => setSimulation({ id: p.id, text: err.message }));
              }}
            >
              Simular sem agendar
            </Button>
            {on && (
              <Button size="sm" disabled={!!busy} onClick={() => allow(p, true, !config.paused[p.id])}>
                {config.paused[p.id] ? 'Retomar rotina' : 'Pausar rotina'}
              </Button>
            )}
            <Button
              size="sm"
              variant="primary"
              disabled={!!busy || executing() || !r?.rows?.length}
              onClick={() => void request(p, 'manual')}
            >
              Analisar agora
            </Button>
            <Button
              size="sm"
              disabled={!!busy || (!on && (!r?.rows?.length || draftTime[p.id] === ''))}
              onClick={() => {
                if (allow(p, !on, false, clock)) {
                  previews.delete(p.id);
                  setSimulation(undefined);
                }
              }}
            >
              {on ? 'Desativar automático' : 'Ativar automático neste projeto'}
            </Button>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void request(p, 'check')}>
              Atualizar prévia
            </Button>
          </div>
          <div className="text-ink-quiet mt-2">
            {r?.routineId} · {r?.used ?? '—'} de 6 em 24h · {r && recent(r)}
            {simulation?.id === p.id && (
              <p role="status" className="mt-2 text-ink">
                {simulation.text}
              </p>
            )}
            {!!r?.history?.length && (
              <ol className="mt-2 space-y-1">
                {r.history.map((h, i) => (
                  <li key={i}>
                    {when(h.at)} · {h.status} ·{' '}
                    {h.error || (h.cost != null ? 'US$ ' + h.cost : 'Custo não informado')}
                    {h.tokensIn != null && ' · ' + h.tokensIn + ' tokens de entrada'}
                    {h.tokensOut != null && ' · ' + h.tokensOut + ' de saída'}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </details>
      </div>
    </Frame>
  );
}
