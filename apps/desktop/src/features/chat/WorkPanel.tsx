import { relationsChanged } from '@bordo/atlas';
import { executeLocalSkill, skillDestination } from './localSkills';
import { executeIsolatedChange } from './isolatedChange';
import { executeDeliveryAction } from './deliveries';
import { planLayout, section } from './layout';
import { preference } from './preferences';
import { Amostra, nomeDoTema, ultimoMapa, achaTema, achaTerritorio } from '@bordo/atlas';
import { executeAtlasAction, executeAtlasTheme, isAtlasHistorical } from './atlasActions';
import { executeTriageAction } from '../core/triageActions';
import React from 'react';
import {
  harnesses,
  type ChatMessage,
  type ChatRoom,
  type WorkProposal,
  type WorkReference,
  type ViewId,
  type ProjectTabId,
} from '@bordo/domain';
import { Button } from '@bordo/ui';
import { useBordoStore } from '../../store/useBordoStore';
import {
  invokeNative,
  runEnvironmentAction,
  desktopRestriction,
  openOriginThread,
  openQuickLook,
  revealInFinder,
} from '../../bridge/client';
import { openTask } from '../vertical/TaskDetail';
import { executeDomainAction } from './domainActions';
import { executeDelegation, reviewDelegation } from './delegation';

const fields: Record<string, string> = {
  projectId: 'Projeto',
  taskId: 'Tarefa',
  view: 'Tela',
  tab: 'Aba',
  title: 'Título',
  sessionUid: 'Sessão',
  deliveryId: 'Entrega',
  value: 'Novo valor',
  description: 'Descrição',
  source: 'Fonte',
  sourceId: 'Origem',
  targetId: 'Destino',
  prompt: 'Pedido',
  agents: 'Agentes',
  access: 'Acesso',
  agentsMode: 'Ordem',
  dailyAt: 'Horário local diário',
  criteria: 'Critério',
  at: 'Data do mapa',
  compareAt: 'Comparar com',
  dueDate: 'Prazo',
  owner: 'Responsável',
  detail: 'Detalhe',
  desktop: 'Abrir na origem',
  text: 'Texto',
  path: 'Arquivo',
  worktree: 'Worktree temporária',
  check: 'Teste',
  baseHash: 'Versão da reprodução',
  input: 'Entrada',
  before: 'Antes',
  after: 'Depois',
  agent: 'Agente',
  model: 'Modelo',
  effort: 'Esforço',
  key: 'Tecla com ⌃⌥',
  branch: 'Branch',
  roomId: 'Sala',
  mode: 'Modo',
  roles: 'Papéis',
  groupId: 'Seção',
  territory: 'Território',
  theme: 'Tema',
  projectIds: 'Projetos',
  direction: 'Posição',
  name: 'Nome',
  status: 'Estado',
  evidence: 'Evidência',
  resolution: 'Ação',
  type: 'Tipo',
};
const words: Record<string, string> = {
  true: 'Sim',
  false: 'Não',
  project: 'Projeto',
  projects: 'Projetos',
  sessions: 'Sessões',
  deliverables: 'Entregas',
  settings: 'Preferências',
  environment: 'Ambiente',
  overview: 'Visão geral',
  memory: 'Memória',
  now: 'Agora',
  parallel: 'Em paralelo',
  sequential: 'Em sequência',
  context: 'Somente contexto',
  inspect: 'Somente leitura',
};
const labels: Record<string, string> = {
  deleteProject: 'Excluir projeto e relações permanentemente',
  deleteTask: 'Excluir tarefa e relações permanentemente',
  resetPositions: 'Recalcular o mapa inteiro',
  focusAtlas: 'Mostrar no Atlas',
  atlasTheme: 'Trocar o tema do território',
  atlasImpact: 'Investigar dependências',
  filterSessions: 'Filtrar sessões',
  goBack: 'Voltar',
  remember: 'Substituir preferência local',
  forget: 'Esquecer preferência local',
  defaultAgent: 'Definir agente padrão',
  sidebarRestore: 'Restaurar navegação',
  diagnose: 'Diagnosticar cliente',
  inspectDelivery: 'Conferir aprovação',
  compareDeliveries: 'Comparar versões',
  groupDeliveries: 'Agrupar entregas',
  attention_preview: 'Revisar alertas',
  attention_snooze: 'Adiar até amanhã',
  linkCapture: 'Vincular captura',
  promoteCapture: 'Transformar em tarefa',
  routine_preview: 'Revisar rotina',
  routine_test: 'Ensaiar sem ativar',
  routine_status: 'Ver rotina',
  routine_enable: 'Ativar rotina',
  routine_pause: 'Pausar rotina',
  routine_resume: 'Retomar rotina',
  routine_disable: 'Desativar rotina',
  checkServer: 'Verificar servidor',
  checkTree: 'Verificar worktree',
  skillPatterns: 'Investigar rotinas',
  createLocalSkill: 'Criar skill local',
  reproduce: 'Verificar original sem editar',
  verifyChange: 'Testar alteração isolada',
  navigate: 'Ir para a tela',
  openTask: 'Abrir ficha',
  openSession: 'Abrir conversa',
  openDelivery: 'Abrir entrega',
  pin: 'Alterar fixação',
  note: 'Registrar nota',
  decision: 'Registrar decisão',
  nextStep: 'Atualizar próximo passo',
  favorite: 'Alterar favorito',
  approve: 'Alterar aprovação',
  attention: 'Organizar alerta',
  skillFavorite: 'Alterar skill favorita',
  createTask: 'Criar tarefa',
  updateTask: 'Editar tarefa',
  archiveTask: 'Arquivar tarefa',
  unarchiveTask: 'Restaurar tarefa',
  completeTask: 'Concluir tarefa',
  reopenTask: 'Reabrir tarefa',
  createProject: 'Criar projeto',
  updateProject: 'Editar projeto',
  archiveProject: 'Arquivar projeto',
  unarchiveProject: 'Restaurar projeto',
  createRelation: 'Ligar itens',
  updateRelation: 'Editar relação',
  deleteRelation: 'Excluir relação',
  setConstellation: 'Salvar constelação',
  deleteConstellation: 'Excluir constelação',
  logEvent: 'Registrar no diário',
  assignSession: 'Vincular sessão',
  unassignSession: 'Desvincular sessão',
  delegate: 'Enviar aos agentes',
  delegation_retry: 'Repetir falha',
  delegation_status: 'Consultar execução',
  delegation_open: 'Abrir sala',
  delegation_compare: 'Comparar resultados',
  delegation_cancel: 'Cancelar execução',
  model: 'Trocar modelo',
  sidebar: 'Organizar navegação',
  density: 'Densidade das linhas',
  shortcut: 'Atalho da barra do Mac',
};
const get = useBordoStore.getState;
const views =
  'now attention resume notes projects project sessions deliverables diary atlas memory chat environment skills settings catalog'.split(
    ' ',
  );
const tabs = 'overview sessions deliverables files environment skills memory'.split(' ');
const text = (v: unknown) => {
  if (typeof v !== 'string' || !v.trim()) throw Error('Proposta incompleta. Peça uma nova consulta.');
  return v;
};
function same(a: string[], b: string[]) {
  return a.length === b.length && a.every((id) => b.includes(id));
}
function current(room: ChatRoom) {
  const s = get();
  return room.id === s.assistantRoom.id ? s.assistantRoom : s.rooms.find((r) => r.id === room.id);
}
export async function perform(
  p: WorkProposal,
  room: ChatRoom,
  nonce?: string,
  onCreatedTask?: (id: string) => void,
  reviewed?: ReturnType<typeof reviewDelegation>,
  onUndo?: (args: Record<string, unknown>) => void,
) {
  const s = get(),
    d = s.dataset,
    { op, args: a } = p;
  const active = current(room);
  if (!active || !same(active.projectIds, p.scope) || !Object.hasOwn(labels, op))
    throw Error('Escopo ou ação mudou. Consulte de novo.');
  const allowed = d.projects.filter((x) => !x.private && (!p.scope.length || p.scope.includes(x.id)));
  const check = (id: unknown) => {
    if (!allowed.some((x) => x.id === id)) throw Error('Item indisponível neste escopo.');
    return text(id);
  };
  p.scope.forEach(check);
  const task = d.tasks.find((x) => x.id === a.taskId),
    sess = d.sessions.find((x) => x.uid === (a.sessionUid ?? a.originUid)),
    file = d.deliverables.find((x) => x.id === (a.deliveryId ?? a.deliverableId));
  if (a.projectId != null) check(a.projectId);
  if (a.taskId != null) check(task?.projectId);
  if (p.id.endsWith('-undo') && task && a.expectedUpdatedAt !== task.updatedAt)
    throw Error('A ficha mudou depois da ação. Confira a versão atual antes de desfazer.');
  if (op === 'completeTask' || (op === 'updateTask' && a.status === 'completed')) {
    const checks = active.messages
      .filter((m) => same(m.scopeIds ?? [], p.scope))
      .flatMap((m) => m.proposals ?? [])
      .filter((q) => q.args.taskId === a.taskId && ['reproduce', 'verifyChange'].includes(q.op));
    const latestByFile = new Map(checks.map((q) => [q.args.path, q]));
    for (const verification of latestByFile.values()) {
      if (
        verification.failed ||
        !verification.receipt ||
        verification.op === 'reproduce' ||
        verification.args.projectId !== task?.projectId
      )
        throw Error('O teste vinculado está pendente ou falhou. A tarefa permanece aberta.');
      const { before, after, baseHash, ...probe } = verification.args;
      // Re-read the original only. A click to close never authorizes creating a worktree.
      const fresh = await executeIsolatedChange({ op: 'reproduce', args: probe });
      if (
        typeof baseHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(baseHash) ||
        ![fresh, verification.receipt].every((text) => text.split('\n').includes('baseHash ' + baseHash))
      )
        throw Error('A versão testada mudou. Reproduza o caso novamente. A tarefa permanece aberta.');
      const latest = current(room);
      if (
        !latest ||
        !same(latest.projectIds, p.scope) ||
        get().dataset.tasks.find((x) => x.id === task?.id)?.updatedAt !== task?.updatedAt
      )
        throw Error('O escopo ou a tarefa mudou durante o teste. Confira a ficha.');
    }
  }
  if (a.sessionUid != null || a.originUid != null) check(sess?.projectId);
  if (a.deliveryId != null || a.deliverableId != null) check(file?.projectId);
  for (const id of [a.sourceId, a.targetId])
    if (id != null) check(d.tasks.find((t) => t.id === id || t.id === 'api-task-' + id)?.projectId ?? id);
  if (a.relationId != null) {
    const edge = d.memoryEdges.find((x) => x.id === a.relationId);
    for (const id of [edge?.source, edge?.target])
      check(d.tasks.find((t) => t.id === id || t.id === 'api-task-' + id)?.projectId ?? id);
  }
  if (a.roomId != null) {
    const r = s.rooms.find((x) => x.id === a.roomId);
    if (!r?.projectIds.length) throw Error('Sala indisponível.');
    r.projectIds.forEach(check);
  }
  const value = () => {
    if (typeof a.value !== 'boolean') throw Error('Informe o estado desejado.');
    return a.value;
  };
  const hide = () => {
    if (s.assistantRoom.id === room.id) s.setAssistantOpen(false);
  };
  if (task && task.id.startsWith('t-') && ['completeTask', 'reopenTask'].includes(op)) {
    if (a.expectedUpdatedAt && a.expectedUpdatedAt !== task.updatedAt)
      throw Error('A tarefa foi atualizada. Confira a ficha.');
    if ((task.status === 'completed') !== (op === 'completeTask')) await s.toggleTaskStatus(task.id);
    const actual = get().dataset.tasks.find((t) => t.id === task.id);
    if (!actual || (actual.status === 'completed') !== (op === 'completeTask'))
      throw Error('Estado local não confirmado.');
    return 'Tarefa local · ' + actual.title + ' · ' + (actual.status === 'completed' ? 'concluída' : 'aberta');
  }
  if (
    ['createRelation', 'updateRelation', 'deleteRelation', 'setConstellation', 'deleteConstellation'].includes(
      op,
    ) &&
    isAtlasHistorical()
  )
    throw Error('Volte a Hoje no Atlas para editar.');
  switch (op) {
    case 'deleteTask':
    case 'deleteProject':
    case 'resetPositions': {
      if (isAtlasHistorical() || (p.scope.length && op === 'resetPositions'))
        throw Error('Volte a Hoje e escolha o escopo adequado.');
      const project = allowed.find((x) => x.id === (task?.projectId ?? a.projectId));
      const id =
        op === 'deleteTask' && task?.id.startsWith('api-task-')
          ? task.id.slice(9)
          : op === 'deleteProject'
            ? project?.apiId
            : undefined;
      if (op !== 'resetPositions' && (!id || !project?.apiId)) throw Error('Selecione um registro da API.');
      const label =
        op === 'resetPositions' ? 'Atlas completo' : op === 'deleteTask' ? task?.title : project?.name;
      const version =
        op === 'deleteTask'
          ? task?.updatedAt
          : ((project as { apiFields?: { updated_at?: string } })?.apiFields?.updated_at ?? project?.updatedAt);
      const r = await invokeNative<{ ok: boolean; result?: { deleted: string | number }; error?: string }>(
        'bordoApi',
        { action: op, id, input: { label, version, parent: project?.apiId } },
        120000,
      );
      if (
        !r?.ok ||
        !r.result ||
        (op === 'resetPositions' ? typeof r.result.deleted !== 'number' : r.result.deleted !== id)
      )
        throw Error(r?.error || 'Sem confirmação. Confira o registro.');
      await get().triggerRefreshIndex();
      return op === 'resetPositions'
        ? 'Posições redefinidas · ' + r.result.deleted
        : 'Exclusão conferida · ' + id;
    }
    case 'goBack':
      if (!s.history.length) throw Error('Nenhuma tela anterior.');
      s.goBack();
      hide();
      return 'Navegação restaurada.';
    case 'filterSessions': {
      const h = harnesses.find((x) => x === a.agent);
      const days = Number(a.days ?? 7);
      if (!h || ![1, 7, 30].includes(days) || (!a.projectId && p.scope.length > 1))
        throw Error('Informe um cliente, um projeto ou Todos e um período de 1, 7 ou 30 dias.');
      const pid = a.projectId ? check(a.projectId) : (p.scope[0] ?? '');
      const list = d.sessions
        .filter(
          (x) =>
            allowed.some((y) => y.id === x.projectId) &&
            (!pid || x.projectId === pid) &&
            x.tool === h &&
            Date.parse(d.generatedAt) - Date.parse(x.updatedAt) < days * 86400000,
        )
        .sort((x, y) => y.updatedAt.localeCompare(x.updatedAt));
      const row = list[Number(a.position ?? 1) - 1];
      if (!row) throw Error('Posição indisponível entre ' + list.length + ' resultados.');
      s.navigate('sessions');
      useBordoStore.setState({
        sessionFilter: {
          tool: h,
          project: pid,
          period: days === 1 ? 'Últimas 24 horas' : 'Últimos ' + days + ' dias',
          origin: '',
          allowed: list.map((x) => x.uid),
        },
        activeSessionUid: row.uid,
      });
      hide();
      await get().selectSessionDetail(row.uid);
      return list.length + ' sessões · ' + row.title + ' · ' + row.uid;
    }
    case 'focusAtlas':
    case 'atlasImpact':
      return executeAtlasAction({ op, args: a }, d, p.scope);
    case 'atlasTheme':
      return executeAtlasTheme(a, d, p.scope, p.id.endsWith('-undo'), onUndo);
    case 'attention_preview':
    case 'attention_snooze':
    case 'linkCapture':
    case 'promoteCapture':
      return executeTriageAction({ op, args: a }, p.scope);
    case 'reproduce':
    case 'verifyChange':
      check(a.projectId);
      return executeIsolatedChange({ op, args: a });
    case 'skillPatterns':
    case 'createLocalSkill': {
      check(a.projectId);
      const report = await executeLocalSkill({ op, args: a }, d);
      if (op === 'createLocalSkill') {
        await get().triggerRefreshIndex();
        if (!get().dataset.skills.some((x) => x.path === skillDestination(d, a) && x.scope === 'project'))
          return report + ' · Ainda sem confirmação no índice.';
      }
      return report;
    }
    case 'checkTree':
    case 'checkServer': {
      const id = check(a.projectId),
        tree = op === 'checkTree',
        pid = Number(a.pid),
        port = Number(a.port);
      const ok = tree
        ? d.environment.worktrees.some((t) => t.projectId === id && t.path === a.path && !t.dirty)
        : d.environment.processes.some(
            (t) =>
              t.projectId === id &&
              t.pid === pid &&
              t.attribution === 'exact' &&
              t.ports.length === 1 &&
              t.ports.includes(port),
          );
      if (!ok) throw Error('Alvo ausente, compartilhado ou com mudanças locais.');
      const r = await runEnvironmentAction({
        ...(tree ? { op: 'tree', path: text(a.path) } : { op: 'port', pid: String(pid), port: String(port) }),
        phase: nonce ? 'apply' : 'check',
        nonce,
      });
      if (!r || r.error) throw Error(r?.error || 'Verificação indisponível.');
      if (!nonce && r.nonce && r.safe) throw new Preview(r.message ?? 'Confira o alvo.', r.nonce);
      if (!r.done) throw Error('Operação não confirmada.');
      await get().triggerRefreshIndex();
      return r.message ?? 'Solicitação enviada.';
    }
    case 'navigate': {
      const v = text(a.view);
      if (!views.includes(v) || (a.tab && !tabs.includes(text(a.tab)))) throw Error('Destino indisponível.');
      if (v === 'project') check(a.projectId);
      s.navigate(v as ViewId, {
        projectId: a.projectId as string | undefined,
        tab: a.tab as ProjectTabId | undefined,
      });
      hide();
      return 'Tela selecionada.';
    }
    case 'openTask':
      if (!task) throw Error('Tarefa indisponível.');
      hide();
      openTask(task.id);
      return 'Ficha solicitada.';
    case 'openSession':
      if (!sess) throw Error('Conversa indisponível.');
      if (a.desktop === true) {
        const error = desktopRestriction(sess);
        if (error) throw Error(error);
        const result = await openOriginThread(sess.tool, sess.id, sess.desktopId);
        if (!result.confirmed) throw Error(result.message);
        return result.message + ' · ' + sess.title;
      }
      hide();
      s.navigate('sessions', { projectId: sess.projectId });
      await s.selectSessionDetail(sess.uid, false, false, p.direct === true);
      if (get().activeSessionUid !== sess.uid) throw Error('A seleção mudou.');
      return 'Sessão selecionada.';
    case 'openDelivery': {
      if (!file) throw Error('Entrega indisponível.');
      const result = await executeDeliveryAction({ op: 'inspectDelivery', args: a }, d, p.scope);
      (a.finder === true ? revealInFinder : openQuickLook)(file.path);
      return result + ' · Abertura solicitada ao macOS.';
    }
    case 'favorite':
    case 'approve':
    case 'inspectDelivery':
    case 'compareDeliveries':
    case 'groupDeliveries':
      return executeDeliveryAction({ op, args: a }, d, p.scope);
    case 'skillFavorite': {
      const skill = d.skills.find((x) => x.id === a.skillId);
      if (
        !skill ||
        skill.aoExclusive ||
        skill.name.startsWith('ao-') ||
        !allowed.some((x) => x.root.startsWith('/') && skill.path.startsWith(x.root + '/'))
      )
        throw Error('Skill indisponível.');
      if (Boolean(skill.favorite) !== value()) s.toggleSkillFavorite(skill.id);
      break;
    }
    case 'pin':
      if (Boolean(allowed.find((x) => x.id === check(a.projectId))?.pinned) !== value())
        s.toggleProjectPin(check(a.projectId));
      break;
    case 'nextStep':
      if (!await s.updateProjectField(check(a.projectId), 'nextStep', text(a.text))) throw Error('Próximo passo não confirmado.');
      break;
    case 'note':
      s.captureNote(text(a.text), check(a.projectId));
      break;
    case 'decision':
      s.registerDecision({
        projectId: check(a.projectId),
        title: text(a.title),
        detail: text(a.detail),
        source: text(a.source),
      });
      break;
    case 'attention': {
      const x = d.attention.find((x) => x.id === a.attentionId);
      check(x?.projectId);
      const r = a.resolution;
      if (r === 'undo') s.undoAttention(text(a.attentionId));
      else if (r === 'snoozed')
        return executeTriageAction(
          { op: 'attention_preview', args: { attentionIds: [a.attentionId] } },
          p.scope,
        );
      else if (r === 'accepted' || r === 'dismissed') s.resolveAttention(text(a.attentionId), r);
      else throw Error('Resolução inválida.');
      break;
    }
    case 'remember':
    case 'forget':
      check(a.projectId);
      return preference(op, a);
    case 'model':
    case 'density':
    case 'shortcut':
    case 'sidebar':
    case 'sidebarRestore':
    case 'defaultAgent':
    case 'diagnose':
      if (p.scope.length && op === 'diagnose') throw Error('Use Todos para conferir o índice global.');
      return preference(op, a);
    default:
      if (op.startsWith('routine_')) {
        check(a.projectId);
        const { executeRoutineAction } = await import('../system/HermesPanel');
        return executeRoutineAction({ op, args: a }, { ...d, projects: allowed });
      }
      if (op === 'delegate' || op.startsWith('delegation_'))
        return executeDelegation({ op, args: { ...a, requestId: p.id } }, reviewed);
      if (p.scope.length && ['createProject', 'setConstellation', 'deleteConstellation'].includes(op))
        throw Error('Use Todos para alterar o catálogo.');
      let created: string | undefined;
      const receipt = await executeDomainAction(
        {
          op,
          args: { ...a, operationId: p.id },
          onCreatedTask: (id) => {
            created = id;
            onCreatedTask?.(id);
          },
        },
        d,
      );
      if(['createRelation','updateRelation','deleteRelation','setConstellation','deleteConstellation'].includes(op))relationsChanged();
      await get().triggerRefreshIndex();
      if (created && !get().dataset.tasks.some((t) => t.id === created && t.projectId === a.projectId))
        return (
          receipt + ' · Registro confirmado na API. A ficha e o Atlas ficam disponíveis após a sincronização.'
        );
      return receipt;
  }
  return 'Alteração enviada pelo Bordo. Confira na tela de origem.';
}
function source(r: WorkReference): Pick<WorkProposal, 'op' | 'args'> {
  switch (r.kind) {
    case 'sessions':
      return { op: 'openSession', args: { sessionUid: r.id } };
    case 'tasks':
      return { op: 'openTask', args: { taskId: r.id } };
    case 'deliverables':
      return { op: 'openDelivery', args: { deliveryId: r.id } };
    case 'rooms':
      return { op: 'delegation_open', args: { roomId: r.id } };
    default:
      return {
        op: 'navigate',
        args: {
          view: 'project',
          projectId: r.projectId ?? r.id,
          tab: r.kind === 'memoryFacts' ? 'memory' : 'overview',
        },
      };
  }
}
class Preview extends Error {
  constructor(
    message: string,
    readonly token: string,
  ) {
    super(message);
  }
}
function destination(args: Record<string, unknown>) {
  try {
    return skillDestination(get().dataset, args);
  } catch {
    return 'Destino indisponível';
  }
}
function reverse(p: WorkProposal) {
  if (!p.receipt || p.failed) return;
  if (p.op === 'atlasTheme')
    return p.undo && { op: p.op, args: p.undo, scope: p.scope, id: p.id + '-undo' };
  const inverse: Record<string, string> = { completeTask: 'reopenTask', reopenTask: 'completeTask' };
  const op = inverse[p.op];
  if (!op) return;
  return {
    op,
    args: { taskId: p.args.taskId, expectedUpdatedAt: p.afterVersion },
    scope: p.scope,
    id: p.id + '-undo',
  };
}
// Only local read-only destinations can follow a turn. Never launch a client,
// invoke a model, write data, or take over navigation on behalf of a background room.
export async function followLocalRequest(room: ChatRoom, message: ChatMessage) {
  const live = current(room);
  const p = message.proposals?.[0];
  if (
    !live ||
    live.messages.at(-1)?.id !== message.id ||
    message.error ||
    message.streaming ||
    message.proposals?.length !== 1 ||
    !p?.direct ||
    p.receipt ||
    p.failed
  )
    return;
  const session =
    p.op === 'openSession' && Object.keys(p.args).length === 1 && typeof p.args.sessionUid === 'string';
  const project = p.op === 'navigate' && p.args.view === 'project' && Object.keys(p.args).length === 2;
  const atlas = ['atlasImpact','focusAtlas'].includes(p.op) &&
    Object.keys(p.args).every(k=>['taskId','projectId','at','compareAt'].includes(k)) &&
    (typeof p.args.taskId==='string') !== (typeof p.args.projectId==='string');
  const keys = Object.keys(p.args).join();
  const many = p.op === 'focusAtlas' && (keys === 'projectIds' ? Array.isArray(p.args.projectIds) : keys === 'territory');
  if (many) return followMany(p, live, message);
  if (!session && !project && !atlas) return;
  const target = session ? p.args.sessionUid : atlas && p.args.taskId ? p.args.taskId : p.args.projectId;
  const ref = message.references?.find(
    (r) => r.kind === (session ? 'sessions' : atlas && p.args.taskId ? 'tasks' : 'projects') && r.id === target,
  );
  if (
    !ref?.projectId ||
    (atlas && p.args.taskId && !get().dataset.tasks.some(t=>t.id===target && t.projectId===ref.projectId)) ||
    (session && !get().dataset.sessions.some((x) => x.uid === target && x.projectId === ref.projectId))
  )
    return;
  let receipt = '',
    failed = false;
  try {
    receipt = await perform(p, live);
    const state = get();
    if (
      atlas ? state.view!=='atlas' : state.selectedProjectId !== ref.projectId ||
      (session ? state.view !== 'sessions' || state.activeSessionUid !== target : state.view !== 'project')
    )
      throw Error('A seleção mudou. Use Abrir para voltar à fonte.');
    receipt += ' ' + ref.label;
  } catch (error) {
    failed = true;
    receipt = error instanceof Error ? error.message : 'Não foi possível conferir a seleção.';
  }
  record(room, message, { ...p, receipt, failed });
}
function record(room: ChatRoom, message: ChatMessage, p: WorkProposal) {
  const latest = current(room);
  if (latest && same(latest.projectIds, p.scope))
    get().saveConversation({
      ...latest,
      messages: latest.messages.map((m) => (m.id !== message.id ? m : { ...m, proposals: [p] })),
    });
}
/** Vários projetos ou um território: quem valida nomes e escopo é a própria ação do Atlas. */
async function followMany(p: WorkProposal, room: ChatRoom, message: ChatMessage) {
  let receipt = '',
    failed = false;
  try {
    receipt = await perform(p, room);
  } catch (error) {
    failed = true;
    receipt = error instanceof Error ? error.message : 'Não foi possível abrir as vilas.';
  }
  record(room, message, { ...p, receipt, failed });
}
function AlertSource({ item, scope }: { item: WorkReference; scope: string[] }) {
  const alert = useBordoStore(({ dataset }) =>
    dataset.projects.some(
      (p) => p.id === item.projectId && !p.private && (!scope.length || scope.includes(p.id)),
    )
      ? dataset.attention.find((a) => a.id === item.id && a.projectId === item.projectId)
      : undefined,
  );
  if (!alert) return <p className="py-1 text-ink-quiet">Aviso indisponível neste escopo.</p>;
  return (
    <details className="my-1 rounded-lg bg-paper px-2 py-1.5">
      <summary className="cursor-pointer break-words hover:underline">
        {alert.projectName} · {alert.title}
      </summary>
      <div className="space-y-1 py-2 break-words">
        <p className="text-ink-quiet">
          {alert.resolved ? 'Tratado' : 'Em aberto'} · {new Date(alert.createdAt).toLocaleString('pt-BR')}
        </p>
        <p>{alert.reason}</p>
        {alert.consequence && <p>{alert.consequence}</p>}
        {alert.evidence && <p className="text-ink-quiet break-all">{alert.evidence}</p>}
      </div>
    </details>
  );
}

type Reviewed = ReturnType<typeof reviewDelegation>;

function DelegationCard({
  proposal,
  busy,
  send,
}: {
  proposal: WorkProposal;
  busy: boolean;
  send: (plan: Reviewed) => void;
}) {
  useBordoStore((s) => s.preferences);
  useBordoStore((s) => s.dataset);
  let plan: Reviewed;
  try {
    plan = reviewDelegation(proposal.args, proposal.scope);
  } catch (e) {
    return (
      <p role="status" className="text-danger">
        {e instanceof Error ? e.message : 'Plano indisponível.'}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <div className="space-y-1 border-y border-line py-2">
        {plan.workers.map((w) => (
          <div key={w.agent} className="break-words">
            <strong>{w.agent}</strong> · {w.model}
            {w.effort && ' · ' + w.effort}
            {plan.roles[w.agent] && <p className="text-ink-quiet">{plan.roles[w.agent]}</p>}
          </div>
        ))}
        <p className="break-all text-ink-quiet">{plan.root}</p>
        {plan.artifact && (
          <p className="break-all">
            Versão aprovada · {plan.artifact.version} · {plan.artifact.path}
          </p>
        )}
      </div>
      <p>
        {plan.access === 'context'
          ? 'Só o contexto enviado. Os agentes não poderão consultar os arquivos nem editá-los.'
          : 'Inspeção do projeto sem alterar arquivos.'}
      </p>
      <p className="text-ink-quiet">
        {plan.mode === 'parallel' ? 'Respostas independentes' : 'Respostas compartilhadas em sequência'} · Uma
        chamada por agente, sem teto garantido em dólares.
      </p>
      <Button size="sm" disabled={busy} onClick={() => send(plan)}>
        {busy ? 'Aguarde…' : plan.access === 'inspect' ? 'Enviar para inspeção' : 'Enviar para análise'}
      </Button>
    </div>
  );
}
function LayoutPreview({proposal:p}:{proposal:WorkProposal}) {
  const cfg=useBordoStore(s=>s.sidebarConfig);
  const prefs=useBordoStore(s=>s.preferences);
  if(p.op==='model'){
    const agent=harnesses.find(h=>h===p.args.agent);
    if(!agent)return null;
    return <p className="text-ink-quiet">Atual · {prefs.models[agent]} {agent==='Codex'&&' · '+prefs.effort.Codex}</p>;
  }
  if(p.op!=='sidebar')return null;
  try {
    const plan=planLayout(cfg,p.args);
    return <div className="space-y-1">
      <p className="text-ink-quiet">Atual · {cfg.groupOrder.map(section).join(' → ')}</p>
      <p className="whitespace-pre-wrap break-words">{plan.summary}</p>
    </div>;
  } catch(e){return <p role="alert">{e instanceof Error?e.message:'Organização inválida.'}</p>}
}
/** O território e os dois temas, se o mapa já foi aberto nesta sessão. */
function themePlan(args: Record<string, unknown>) {
  const map = ultimoMapa();
  if (!map) return;
  try {
    const g = args.projectId
      ? map.territorios.find((t) => t.projetos.includes(args.projectId as string))
      : achaTerritorio(map, args.territory);
    return g && { g, theme: achaTema(args.theme) };
  } catch {
    return;
  }
}
function ThemePreview({ args }: { args: Record<string, unknown> }) {
  const plan = themePlan(args);
  if (!plan) return null;
  return (
    <div className="space-y-1.5">
      <p className="m-0">{plan.g.nome}</p>
      <p className="m-0 flex flex-wrap items-center gap-2">
        <Amostra tema={plan.g.tema} /> {nomeDoTema(plan.g.tema)}
        <span className="text-ink-quiet">para</span>
        {plan.theme && <Amostra tema={plan.theme} />} {nomeDoTema(plan.theme)}
      </p>
    </div>
  );
}
const pending = new Set<string>();
export function WorkPanel({ room, message: m }: { room: ChatRoom; message: ChatMessage }) {
  const indexedTasks = useBordoStore((s) => s.dataset.tasks);
  const [preview, review] = React.useState<{ id: string; token: string; info: string }>();
  const [busy, set] = React.useState(''),
    [err, error] = React.useState('');
  if (m.streaming || m.error || (!m.references?.length && !m.proposals?.length)) return null;
  const scope = m.scopeIds ?? room.projectIds;
  if (!same(scope, room.projectIds)) return <p className="text-xs text-ink-quiet">Fontes de outro escopo.</p>;
  async function run(p: WorkProposal, ref = false, undoOf?: WorkProposal, reviewed?: Reviewed) {
    if (pending.has(p.id) || busy) return;
    pending.add(p.id);
    set(p.id);
    error('');
    let createdTaskId: string | undefined;
    let undo: WorkProposal['undo'];
    let receipt = '',
      failed = false;
    try {
      const token = preview?.id === p.id ? preview.token : undefined;
      review(undefined);
      receipt = await perform(
        p,
        room,
        token,
        (id) => {
          createdTaskId = id;
        },
        reviewed,
        (args) => {
          undo = args;
        },
      );
    } catch (e) {
      if (e instanceof Preview) {
        review({ id: p.id, token: e.token, info: e.message });
        return;
      }
      failed = true;
      receipt = e instanceof Error ? e.message : 'Operação interrompida.';
      error(receipt);
    } finally {
      pending.delete(p.id);
      set('');
    }
    const latest = current(room);
    const afterVersion = get().dataset.tasks.find((t) => t.id === p.args.taskId)?.updatedAt;
    if (!ref && latest)
      get().saveConversation({
        ...latest,
        messages: latest.messages.map((x) =>
          x.id === m.id
            ? {
                ...x,
                proposals: x.proposals?.map((q) =>
                  q.id === p.id
                    ? { ...q, receipt, failed, afterVersion, createdTaskId, undo }
                    : undoOf?.id === q.id && !failed
                      ? { ...q, receipt: q.receipt + ' · Revertida. ' + receipt, reversed: true }
                      : q,
                ),
              }
            : x,
        ),
      });
  }
  return (
    <div className="mt-3 space-y-2 text-xs border-t border-line pt-2">
      {!!m.references?.length && (
        <details>
          <summary className="cursor-pointer text-ink-quiet">{m.references.length} itens consultados</summary>
          <div className="max-h-44 overflow-auto">
            {m.references.map((r) =>
              r.kind === 'attention' ? (
                <AlertSource key={r.id} item={r} scope={scope} />
              ) : (
                <button
                  className="block w-full truncate py-1 text-left hover:underline"
                  title={r.label}
                  key={r.id}
                  onClick={() => run({ ...source(r), scope, id: r.id }, true)}
                >
                  {r.label}
                </button>
              ),
            )}
          </div>
        </details>
      )}
      {m.proposals?.map((p) => (
        <section key={p.id} className="space-y-2 rounded-lg border border-line p-3">
          {p.op === 'createLocalSkill' && <p className="break-all">{destination(p.args)}</p>}
          <b>{labels[p.op] ?? 'Proposta'}</b>
          {!p.receipt && ['sidebar','model'].includes(p.op) && <LayoutPreview proposal={p}/>}
          {p.op === 'atlasTheme' && !p.receipt && <ThemePreview args={p.args} />}
          <div className="break-words whitespace-pre-wrap">
            {p.op!=='sidebar' && !(p.op==='atlasTheme' && !p.receipt && themePlan(p.args)) && Object.entries(p.args)
              .filter(
                ([key]) =>
                  p.op !== 'delegate' ||
                  (p.receipt && !p.failed) ||
                  !['access', 'agents', 'roles', 'mode'].includes(key),
              )
              .map(([k, v]) => (
                <div key={k}>
                  <span className="text-ink-quiet">{fields[k] ?? k} · </span>
                  {(['at','compareAt'].includes(k) && v==='today' ? 'Hoje' : k==='theme' && typeof v==='string' ? nomeDoTema(v==='automatico' ? null : v) : m.references?.find((r) => r.id === v)?.label) ??
                    (typeof v === 'string' && ['view', 'tab', 'mode', 'access'].includes(k)
                      ? (words[v] ?? v)
                      : typeof v === 'string'
                        ? v
                        : typeof v === 'boolean'
                          ? words[String(v)]
                          : Array.isArray(v)
                            ? v.map((x) => m.references?.find((r) => r.id === x)?.label ?? x).join(' · ')
                            : JSON.stringify(v))}
                </div>
              ))}
          </div>
          {p.op === 'verifyChange' && p.args.worktree === true && !p.receipt && (
            <p className="text-ink-quiet">
              O Git criará uma worktree temporária sem branch. O Bordo testará somente o arquivo acima e
              removerá a worktree ao terminar. O original fica intacto.
            </p>
          )}
          {preview?.id === p.id && (
            <div className="text-danger">
              {preview.info} A ação não pode ser desfeita.{' '}
              <button onClick={() => review(undefined)}>Cancelar</button>
            </div>
          )}
          {p.op === 'openSession' && p.args.desktop === true && p.failed && (
            <Button
              size="sm"
              variant="secondary"
              disabled={!!busy}
              onClick={() =>
                run(
                  {
                    op: 'openSession',
                    args: { sessionUid: p.args.sessionUid },
                    scope,
                    id: p.id + '-local',
                    direct: true,
                  },
                  true,
                )
              }
            >
              Ler no Bordo
            </Button>
          )}
          {reverse(p) && !p.reversed && (p.afterVersion || p.undo) && (
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run(reverse(p)!, false, p)}>
              Desfazer
            </Button>
          )}
          {p.receipt && (
            <p role="status" className={'whitespace-pre-wrap break-words ' + (p.failed ? 'text-danger' : '')}>
              {p.receipt}
            </p>
          )}
          {p.createdTaskId &&
            !p.failed &&
            indexedTasks.some((t) => t.id === p.createdTaskId && t.projectId === p.args.projectId) && (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!!busy}
                  onClick={() =>
                    run(
                      {
                        id: p.id + '-open',
                        op: 'openTask',
                        args: { taskId: p.createdTaskId, projectId: p.args.projectId },
                        scope,
                      },
                      true,
                    )
                  }
                >
                  Abrir ficha
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!!busy}
                  onClick={() =>
                    run(
                      {
                        id: p.id + '-atlas',
                        op: 'focusAtlas',
                        args: { taskId: p.createdTaskId, projectId: p.args.projectId },
                        scope,
                      },
                      true,
                    )
                  }
                >
                  Ver no Atlas
                </Button>
              </div>
            )}
          {p.op === 'delegate' && (!p.receipt || p.failed) && (
            <DelegationCard proposal={p} busy={!!busy} send={(plan) => void run(p, false, undefined, plan)} />
          )}
          {p.op !== 'delegate' &&
            (!p.receipt || p.failed || p.op.startsWith('open') || ['navigate','atlasImpact','focusAtlas'].includes(p.op)) && (
              <Button size="sm" disabled={!!busy} onClick={() => run(p)}>
                {busy === p.id
                  ? 'Em andamento…'
                  : preview?.id === p.id
                    ? 'Confirmar remoção ou encerramento'
                    : p.op.startsWith('check')
                      ? 'Verificar sem alterar'
                      : p.failed
                        ? 'Tentar novamente'
                        : ['atlasImpact','focusAtlas'].includes(p.op) ? 'Ver no Atlas'
                        : p.op==='diagnose' ? 'Consultar cliente'
                        : p.op.startsWith('open') || p.op === 'navigate'
                          ? 'Abrir'
                          : 'Confirmar e executar'}
              </Button>
            )}
        </section>
      ))}
      {err && !m.proposals?.some((x) => x.receipt === err) && <p role="alert">{err}</p>}
    </div>
  );
}
