import type { BordoDataset, Project, TaskItem } from '@bordo/domain';
import { invokeNative } from '../../bridge/client';

// Only the reviewed action reaches this module. The dataset must already be
// restricted to the conversation's scope. No free-form method or path dispatch.
type Args = Record<string, unknown>;
type Action = { op: string; args: Args; onCreatedTask?: (localId: string) => void };
type Row = {
  id: string;
  updated_at: string;
  archived_at?: string | null;
  name?: string;
  title?: string;
  project_id?: string | null;
  status?: string;
  metadata?: Args;
  source_id?: string;
  target_id?: string;
  relation_type?: string;
  tag?: string;
  state?: string;
  description?: string | null;
  due_date?: string | null;
} & Args;
type Lookup = { id?: string; similar?: boolean };
type Snapshot = BordoDataset & { sessionAssignments?: Record<string, string> };
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const conflict =
  'O registro mudou desde a consulta. Reabra a ficha e confira o campo antes de tentar novamente.';
const unknown = 'Não foi possível confirmar na API. Consulte a ficha antes de repetir.';
function check(condition: unknown, reason = unknown): asserts condition {
  if (!condition) throw new Error(reason);
}
function field(v: unknown, name: string, max = 500) {
  check(typeof v === 'string' && !!v.trim() && v.length <= max && !v.includes('\0'), 'Confira ' + name + '.');
  return v.trim();
}
function choice(v: unknown, allowed: string[]) {
  check(typeof v === 'string' && allowed.includes(v), 'Escolha entre ' + allowed.join(', ') + '.');
  return v;
}
function date(value: unknown) {
  if (value === null) return null;
  const d = field(value, 'o prazo');
  check(
    /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d,
    'Prazo inválido. Use AAAA-MM-DD.',
  );
  return d;
}
function project(data: BordoDataset, ref: unknown): Project {
  const p = data.projects.filter((x) => x.id === ref || (!!x.apiId && x.apiId === ref));
  check(p.length === 1 && !p[0]?.private, 'Escolha um projeto autorizado pelo ID.');
  return p[0]!;
}
function apiId(p: Project): string {
  check(p.apiId && uuid.test(p.apiId), 'Esse projeto ainda não está vinculado à API do Bordo.');
  return p.apiId;
}
function task(data: BordoDataset, ref: unknown) {
  const t = data.tasks.find((x) => x.id === ref || x.id === 'api-task-' + ref);
  check(
    t && t.projectId && t.id.startsWith('api-task-') && uuid.test(t.id.slice(9)),
    'Escolha uma tarefa da API dentro do escopo autorizado.',
  );
  return { item: t, id: t.id.slice(9), projectId: apiId(project(data, t.projectId)) };
}
function entity(data: BordoDataset, ref: unknown) {
  return data.projects.some((p) => p.id === ref || (!!p.apiId && p.apiId === ref))
    ? apiId(project(data, ref))
    : task(data, ref).id;
}
async function api<T = Row>(action: string, id?: string, input: Args = {}): Promise<T> {
  const result = await invokeNative<{ ok: boolean; result: T; error?: string }>(
    'bordoApi',
    { action, id, input },
    25000,
  );
  check(result?.ok && 'result' in result, result?.error || unknown);
  return result.result;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function assertPatch(row: Row, patch: Args) {
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'metadata') {
      for (const [k, v] of Object.entries(value as Args)) check(same(row.metadata?.[k], v));
    } else check(same(row[key], value));
  }
}
function receipt(message: string, id: string, row?: Row) {
  return message + ' · ' + id + (row?.updated_at ? ' · ' + row.updated_at : '');
}
async function create(op: string, a: Args, data: BordoDataset, onCreatedTask?: Action['onCreatedTask']) {
  const input: Args = {},
    metadata: Args = {};
  if (op === 'createProject') {
    input.name = field(a.name, 'o nome', 200).replace(/\s+/g, ' ');
    input.subtitle = field(a.subtitle, 'o subtítulo', 200);
    const selected = a.projectId === undefined ? undefined : project(data, a.projectId);
    const root = selected?.root ?? a.root;
    const namesakes = data.projects.filter((p) => p.name.toLowerCase() === String(input.name).toLowerCase());
    check(!namesakes.some((p) => p.private), 'Escolha outro nome de projeto.');
    if (root !== undefined) {
      const local = data.projects.filter((p) => !p.private && p.root === root && p.root.startsWith('/'));
      check(
        local.length === 1 && local[0]?.name === input.name && (a.root === undefined || a.root === root),
        'Escolha uma única pasta local e use o nome do projeto correspondente.',
      );
      metadata.root = root;
    } else {
      check(!namesakes.some((p) => !p.apiId), 'Indique a pasta local pelo ID antes de vincular o projeto.');
    }
  } else {
    const p = project(data, a.projectId);
    input.project_id = apiId(p);
    const current = await api('getProject', p.apiId);
    check(current?.id === p.apiId && !current.archived_at, 'O projeto está indisponível ou arquivado.');
    if (op === 'createTask') {
      input.title = field(a.title, 'o título', 500);
      metadata.criteria = field(a.criteria, 'o critério de conclusão', 4000);
      if (a.dueDate !== undefined) input.due_date = date(a.dueDate);
      if (a.owner !== undefined) metadata.owner = field(a.owner, 'o responsável', 200);
      if (a.decisionId !== undefined) {
        const decision = data.memoryFacts.find(
          (f) => f.projectId === p.id && f.id === a.decisionId && f.kind === 'decision',
        );
        check(
          decision && !decision.validTo && !decision.supersededBy,
          'A decisão mudou ou pertence a outro projeto.',
        );
        metadata.decisionId = decision.id;
        metadata.decisionSource = decision.source;
      }
      if (a.sessionUid !== undefined) {
        const origin = data.sessions.find((s) => s.uid === a.sessionUid && s.projectId === p.id);
        check(origin, 'A sessão de origem precisa pertencer ao projeto selecionado.');
        metadata.sessionUid = origin.uid;
      }
    } else {
      input.text = field(a.text, 'o registro', 10000);
      if (a.taskId !== undefined) {
        const t = task(data, a.taskId);
        check(t.projectId === p.apiId && (await api('getTask', t.id))?.project_id === t.projectId, conflict);
        input.task_id = t.id;
      }
    }
  }
  if (a.description !== undefined && op !== 'logEvent')
    input.description = field(a.description, 'a descrição', 12000);
  // The host supplies a stable operation ID across retries. Do not infer intent
  // from a title: two users can legitimately want different tasks with one name.
  const operation =
    a.operationId === undefined ? crypto.randomUUID() : field(a.operationId, 'o identificador da ação', 256);
  metadata.bordo_operation = operation;
  input.metadata = metadata;
  const find = () =>
    api<Lookup>('assistantLookup', undefined, {
      kind: op,
      operation,
      project_id: input.project_id,
      title: input.title ?? input.name,
      text: input.text,
      task_id: input.task_id,
    });
  let match = await find();
  let recovered = !!match.id;
  if (!match.id) {
    if (op === 'createProject' && metadata.root)
      check(
        !data.projects.some((p) => p.root === metadata.root && p.apiId),
        'Esta pasta já tem vínculo com a API.',
      );
    check(!match.similar, 'Já existe um registro com esse título. Confira o ID ou diferencie o novo título.');
    let attempted: Row | undefined;
    try {
      attempted = await api(op, undefined, input);
    } catch (error) {
      match = await find();
      if (!match.id) throw error;
      recovered = true;
    }
    if (attempted?.id) match = { id: attempted.id };
  }
  const id = match.id;
  check(id && uuid.test(id));
  if (op === 'logEvent') {
    check((await find()).id === id);
    return receipt(recovered ? 'Registro já existente no diário' : 'Registro conferido no diário', id);
  }
  const row = await api(op === 'createTask' ? 'getTask' : 'getProject', id);
  check(row?.id === id && row.metadata?.bordo_operation === operation);
  assertPatch(row, input);
  if (op === 'createTask') onCreatedTask?.('api-task-' + id);
  return receipt(
    (op === 'createTask' ? 'Tarefa' : 'Projeto') +
      (recovered ? ' já existente, sem duplicação' : ' com criação confirmada') +
      ' · ' +
      (row.title || row.name),
    id,
    row,
  );
}

function checkVersion(row: Row, expected: unknown, patch: Args, base: Args) {
  if (expected && expected !== row.updated_at) {
    // Rebase disjoint edits, but never guess old values missing from the index.
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'metadata') {
        for (const [k, v] of Object.entries(value as Args)) {
          check(
            same(row.metadata?.[k], v) || (Object.hasOwn(base, k) && same(row.metadata?.[k], base[k])),
            conflict,
          );
        }
        continue;
      }
      if (same(row[key], value)) continue;
      check(Object.hasOwn(base, key) && same(row[key], base[key]), conflict);
    }
  }
}
function taskBase(t: TaskItem): Args {
  const fields = (t as TaskItem & { apiFields?: Args }).apiFields;
  return { ...fields, title: t.title, status: t.status, due_date: t.dueDate ?? null };
}
async function changeTask(op: string, a: Args, data: BordoDataset) {
  const restore = op === 'unarchiveTask';
  let id: string, projectId: string, item: TaskItem | undefined;
  if (restore && !data.tasks.some((t) => t.id === a.taskId || t.id === 'api-task-' + a.taskId)) {
    projectId = apiId(project(data, a.projectId));
    id = field(a.taskId, 'a tarefa').replace(/^api-task-/, '');
    check(uuid.test(id));
  } else ({ id, projectId, item } = task(data, a.taskId));
  const row = await api('getTask', id);
  check(row?.id === id && row.project_id === projectId, conflict);
  const version = a.expectedUpdatedAt ?? item?.updatedAt;
  const patch: Args = {};
  let action = op;
  if (op === 'updateTask') {
    if (a.title !== undefined) patch.title = field(a.title, 'o título', 500);
    if (a.description !== undefined)
      patch.description = a.description === null ? null : field(a.description, 'a descrição', 12000);
    if (a.status !== undefined) patch.status = choice(a.status, ['open', 'doing', 'completed']);
    if (a.dueDate !== undefined) patch.due_date = date(a.dueDate);
    if (a.owner !== undefined)
      patch.metadata = { owner: a.owner === null ? null : field(a.owner, 'o responsável', 200) };
    if (a.projectId !== undefined) patch.project_id = apiId(project(data, a.projectId));
    check(Object.keys(patch).length, 'Indique o que deve mudar na tarefa.');
  } else if (op === 'reopenTask') {
    action = 'updateTask';
    patch.status = 'open';
  } else if (op === 'completeTask') patch.status = 'completed';
  const archive = op === 'archiveTask' || restore;
  if (!restore) check(!row.archived_at, 'A tarefa está arquivada.');
  if (archive || op === 'reopenTask') check(!version || version === row.updated_at, conflict);
  else checkVersion(row, version, patch, item ? taskBase(item) : {});
  if (!archive || Boolean(row.archived_at) === restore) {
    await api(action, id, action === 'updateTask' ? patch : {});
  }
  const result = await api('getTask', id);
  check(result?.id === id && result.project_id === (patch.project_id ?? projectId));
  assertPatch(result, patch);
  check(!!result.archived_at === (op === 'archiveTask'));
  return receipt(
    'Tarefa conferida · ' + result.title + ' · ' + (result.archived_at ? 'arquivada' : result.status),
    id,
    result,
  );
}

async function changeProject(op: string, a: Args, data: BordoDataset) {
  const p = project(data, a.projectId),
    id = apiId(p);
  const row = await api('getProject', id);
  check(row?.id === id, conflict);
  const patch: Args = {};
  const base = (p as Project & { apiFields?: Args }).apiFields ?? {};
  const expected = a.expectedUpdatedAt ?? base.updated_at ?? (p.source === 'api' ? p.updatedAt : undefined);
  if (op === 'updateProject') {
    if (a.name !== undefined) patch.name = field(a.name, 'o nome', 200).replace(/\s+/g, ' ');
    if (a.subtitle !== undefined) patch.subtitle = field(a.subtitle, 'o subtítulo', 200);
    if (a.description !== undefined)
      patch.description = a.description === null ? null : field(a.description, 'a descrição', 12000);
    if (a.status !== undefined) patch.status = choice(a.status, ['active', 'paused', 'completed']);
    check(Object.keys(patch).length, 'Indique o que deve mudar no projeto.');
    checkVersion(row, expected ?? 'index', patch, base);
    check(!row.archived_at, 'O projeto está arquivado.');
  } else check(!expected || expected === row.updated_at, conflict);
  await api(op, id, patch);
  const result = await api('getProject', id);
  check(result?.id === id && !!result.archived_at === (op === 'archiveProject'));
  assertPatch(result, patch);
  return receipt(
    'Projeto conferido · ' + result.name + ' · ' + (result.archived_at ? 'arquivado' : result.status),
    id,
    result,
  );
}

function typeOfRelation(value: unknown) {
  const type = field(value, 'o tipo de vínculo', 40)
    .replace(/[\s-]+/g, '_')
    .toLowerCase();
  check(/^[a-z][a-z_]{1,39}$/.test(type), 'Tipo de vínculo inválido.');
  return type;
}
async function relation(op: string, a: Args, data: BordoDataset) {
  check(!a.at, 'O Atlas histórico é somente leitura. Volte a Hoje.');
  const list = (source?: string) => api<Row[]>('listRelations', undefined, source ? { entity_id: source } : {});
  const current = await list();
  let existing: Row | undefined;
  if (op !== 'createRelation') {
    existing = current.find((r) => r.id === a.relationId);
    check(existing && uuid.test(existing.id), 'Vínculo não encontrado.');
    check(!a.expectedUpdatedAt || existing.updated_at === a.expectedUpdatedAt, conflict);
  }
  const source = entity(data, existing?.source_id ?? a.sourceId);
  const target = entity(data, existing?.target_id ?? a.targetId);
  check(source !== target, 'Escolha dois registros diferentes.');
  if (existing) {
    if (a.sourceId !== undefined) check(entity(data, a.sourceId) === source, conflict);
    if (a.targetId !== undefined) check(entity(data, a.targetId) === target, conflict);
    if (op === 'deleteRelation') {
      await api(op, existing.id);
      check(!(await list(source)).some((r) => r.id === existing.id));
      return receipt('Vínculo removido · ' + source + ' → ' + target, existing.id);
    }
  }
  const type = typeOfRelation(a.type ?? existing?.relation_type);
  const state = choice(a.state ?? existing?.state ?? 'declared', ['declared', 'rejected']);
  const evidence =
    a.evidence === undefined && existing ? undefined : field(a.evidence, 'a justificativa', 4000);
  const patch: Args = { state };
  if (evidence) patch.metadata = { evidence: [evidence] };
  const replace = existing && type !== existing.relation_type;
  const sameEdge = (r: Row) => r.source_id === source && r.target_id === target && r.relation_type === type;
  let id: string;
  if (!existing || replace) {
    const duplicate = current.find(sameEdge);
    if (duplicate) {
      check(
        !replace && duplicate.state === state && same(duplicate.metadata?.evidence, [evidence]),
        'O vínculo já existe com outra justificativa ou estado. Confira e edite o vínculo existente.',
      );
      return receipt('Vínculo já existente', duplicate.id, duplicate);
    }
    const created = await api('createRelation', undefined, {
      source_id: source,
      target_id: target,
      relation_type: type,
      state,
      metadata: { ...existing?.metadata, ...(patch.metadata as Args | undefined) },
    });
    id = created.id;
  } else {
    await api('updateRelation', existing.id, patch);
    id = existing.id;
  }
  const rels = await list(source);
  const result = rels.find((r) => r.id === id);
  check(result && sameEdge(result));
  assertPatch(result, patch);
  if (existing && replace) {
    // The original API has no atomic type change. Never discard the old edge
    // until the replacement is visible, and report any partially completed work.
    try {
      check(rels.find((r) => r.id === existing.id)?.updated_at === existing.updated_at, conflict);
      await api('deleteRelation', existing.id);
      const final = await list(source);
      check(!final.some((r) => r.id === existing.id) && final.some((r) => r.id === id && sameEdge(r)));
    } catch {
      throw new Error(
        'Troca parcial. Novo vínculo ' +
          id +
          ' gravado. Confira o original ' +
          existing.id +
          ' antes de prosseguir.',
      );
    }
  }
  return receipt(
    'Vínculo conferido · ' + source + ' → ' + type + ' → ' + target + ' · ' + result.state,
    id,
    result,
  );
}

async function constellation(op: string, a: Args, data: BordoDataset) {
  check(!a.at, 'O Atlas histórico é somente leitura. Volte a Hoje.');
  const tag = field(a.tag, 'a tag', 256).toLowerCase();
  check(!/[\/\x00-\x1f]/.test(tag) && !/^\.{1,2}$/.test(tag), 'Tag inválida.');
  const group = data.projects.filter((p) => p.tags.some((t) => t.toLowerCase() === tag));
  check(
    group.length >= 2 && group.every((p) => !p.private),
    'Escolha uma tag de dois ou mais projetos autorizados.',
  );
  const read = async () => (await api<Row[]>('listConstellations')).find((r) => r.tag === tag);
  const before = await read();
  check(!a.expectedUpdatedAt || before?.updated_at === a.expectedUpdatedAt, conflict);
  if (op === 'deleteConstellation') {
    check(before, 'Constelação não encontrada.');
    await api(op, tag);
    check(!(await read()));
    return receipt('Constelação removida', tag);
  }
  const name = field(a.name ?? before?.name ?? tag, 'o nome', 300).replace(/\s+/g, ' ');
  const state = choice(a.state ?? 'declared', ['declared', 'rejected']);
  await api(op, undefined, { tag, name, state });
  const result = await read();
  check(result && result.name === name && result.state === state);
  return receipt('Constelação conferida · ' + name, tag, result);
}

async function relink(op: string, a: Args, data: Snapshot) {
  const s = data.sessions.find((session) => session.uid === a.sessionUid);
  check(s, 'Sessão não encontrada no escopo autorizado.');
  const origin = project(data, s.projectId);
  const next = op === 'assignSession' ? project(data, a.projectId) : undefined;
  if (next) check(next.root.startsWith('/'), 'O vínculo exige um projeto local com pasta.');
  const load = async () => {
    const r = await invokeNative<{ ok: boolean; data: Snapshot }>('loadDataset');
    check(r?.ok && r.data, 'O índice não está disponível. Nenhuma confirmação obtida.');
    return r.data;
  };
  const latest = await load();
  const map = { ...latest.sessionAssignments };
  const live = latest.sessions.find((x) => x.uid === s.uid);
  check(
    live &&
      live.projectId === s.projectId &&
      live.id === s.id &&
      map[s.uid] === data.sessionAssignments?.[s.uid],
    conflict,
  );
  project(latest, s.projectId);
  if (next) {
    check(project(latest, next.id).root === next.root, conflict);
    map[s.uid] = next.id;
  } else {
    check(map[s.uid], 'Não há vínculo manual para remover.');
    delete map[s.uid];
  }
  const save = await invokeNative<{ ok: boolean }>('saveState', { patch: { sessionAssignments: map } });
  check(save?.ok, 'O vínculo não foi salvo no Mac.');
  const after = await load();
  const item = after.sessions.find((x) => x.uid === s.uid);
  check(
    item &&
      item.id === s.id &&
      item.cwd === s.cwd &&
      after.sessionAssignments?.[s.uid] === next?.id &&
      (!next || item.projectId === next.id),
    'O vínculo não pôde ser confirmado no índice. Atualize a lista.',
  );
  return receipt('Vínculo conferido · ' + origin.name + ' → ' + project(after, item.projectId).name, s.uid);
}

async function execute({ op, args, onCreatedTask }: Action, data: BordoDataset) {
  check(args && typeof args === 'object' && !Array.isArray(args), 'Dados da ação inválidos.');
  switch (op) {
    case 'createTask':
    case 'createProject':
    case 'logEvent':
      return create(op, args, data, onCreatedTask);
    case 'updateTask':
    case 'completeTask':
    case 'reopenTask':
    case 'archiveTask':
    case 'unarchiveTask':
      return changeTask(op, args, data);
    case 'updateProject':
    case 'archiveProject':
    case 'unarchiveProject':
      return changeProject(op, args, data);
    case 'createRelation':
    case 'updateRelation':
    case 'deleteRelation':
      return relation(op, args, data);
    case 'setConstellation':
    case 'deleteConstellation':
      return constellation(op, args, data);
    case 'assignSession':
    case 'unassignSession':
      return relink(op, args, data);
    default:
      throw new Error('Ação de domínio não disponível.');
  }
}

// A single queue for both composers also protects sessionAssignments against
// overlapping read-modify-write operations from two assistant rooms.
let queue = Promise.resolve();
export function executeDomainAction(action: Action, data: BordoDataset): Promise<string> {
  const result = queue.then(() => execute(action, data));
  queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}
