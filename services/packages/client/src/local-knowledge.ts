/** Local-only entry point. Keep subprocess imports out of the browser HTTP client. */
import { execFile } from 'node:child_process';
import { userInfo } from 'node:os';

import { BordoClientError } from './index.js';

type Json = Record<string, unknown>;
export const operations = [
  ['search', 'search_knowledge', 'Buscar fatos e suas fontes'],
  ['history', 'get_project_history', 'Consultar eventos e lacunas de cobertura'],
  ['state', 'get_project_state', 'Consultar o último estado conhecido'],
  ['related', 'find_related_projects', 'Encontrar relações entre os projetos indicados'],
  ['decision', 'trace_decision', 'Rastrear uma decisão e suas versões'],
  ['contradictions', 'find_contradictions', 'Localizar afirmações conflitantes'],
  ['unfinished', 'find_unfinished_work', 'Procurar compromissos em aberto'],
  ['reuse', 'find_reusable_solutions', 'Localizar soluções reutilizáveis'],
  ['activity', 'get_agent_activity', 'Consultar atividade dos agentes'],
  ['evidence', 'get_evidence', 'Conferir evidência de uma afirmação'],
  ['compare', 'compare_project_snapshots', 'Comparar versões do projeto'],
  ['next', 'suggest_next_steps', 'Consultar até três sugestões sem executar ações'],
  ['resolve', 'resolve_project', 'Identificar o projeto pelo caminho ou nome'],
  ['briefing', 'get_briefing', 'Preparar a retomada de um projeto'],
  ['semantic', 'semantic_search', 'Procurar trechos pelo significado da consulta'],
  ['thread', 'get_thread', 'Consultar a conversa indicada por session_id'],
  ['summary', 'get_thread_summary', 'Resumir a conversa indicada por session_id'],
  ['connections', 'get_connections', 'Consultar conexões do Atlas e suas evidências'],
  ['similar', 'find_similar_work', 'Localizar trabalhos parecidos com a consulta'],
  ['attempts', 'find_previous_attempts', 'Investigar tentativas anteriores'],
  ['handoff', 'get_handoff', 'Retomar decisões e resultados recentes'],
  ['impact', 'get_impact', 'Investigar vínculos e possíveis impactos'],
  ['record_decision', 'record_decision', 'Registrar uma decisão no projeto'],
  ['record_outcome', 'record_outcome', 'Registrar um resultado para o próximo agente'],
  ['confirm_connection', 'confirm_connection', 'Confirmar ou rejeitar uma conexão do Atlas'],
  ['health', 'memory_health', 'Conferir cobertura e atualização da memória'],
] as const;

export type Operation = (typeof operations)[number][1];
export const isWrite = (op: Operation) =>
  ['record_decision', 'record_outcome', 'confirm_connection'].includes(op);
export const discovery = (op: Operation) => ['resolve_project', 'memory_health'].includes(op);
export const operationFor = (name: string) =>
  operations.find(
    ([a, o]) => a === name.replaceAll('-', '_') || o === name.replaceAll('-', '_'),
  )?.[1];
const fields = [
  'key',
  'session_id',
  'agent',
  'topic',
  'entity',
  'predicate',
  'path',
  'task',
  'evidence_id',
  'test',
  'environment',
  'worktree',
  'feature',
  'revision',
  'problem',
  'format',
  'platform',
  'relation',
  'mode',
  'method',
  'root',
];
const limits = { limit: 50, depth: 2, minutes: 525600, token_budget: 8000 };
const flags = ['include_inferred', 'encrypted'];
const times = ['valid_at', 'known_at', 'from'];
const id = /^[\p{L}\p{N}][\p{L}\p{N}._:-]{0,255}$/u;
const isId = (v: unknown): v is string => typeof v === 'string' && id.test(v);
const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength });
const names = (maxItems: number) => ({
  type: 'array',
  minItems: 1,
  maxItems,
  uniqueItems: true,
  items: text(256),
});

export const knowledgeSchema = {
  type: 'object',
  required: ['projects'],
  additionalProperties: false,
  properties: {
    projects: { ...names(50), description: 'IDs locais explícitos, autorizados neste servidor.' },
    query: text(650),
    text: text(650),
    decision: { type: 'string', enum: ['confirm', 'reject'] },
    agents: names(32),
    cursor: text(2048),
    ...Object.fromEntries(fields.map((k) => [k, text(256)])),
    ...Object.fromEntries(times.map((k) => [k, { type: 'string', format: 'date-time' }])),
    ...Object.fromEntries(flags.map((k) => [k, { type: 'boolean' }])),
    ...Object.fromEntries(
      Object.entries(limits).map(([k, maximum]) => [k, { type: 'integer', minimum: 1, maximum }]),
    ),
  },
};

const sharedFields: Partial<Record<Operation, string[]>> = {
  resolve_project: ['query', 'path', 'limit'],
  memory_health: [],
  get_briefing: ['query', 'limit', 'key'],
  get_handoff: ['query', 'limit', 'key'],
  semantic_search: ['query', 'limit'],
  find_previous_attempts: ['query', 'limit'],
  find_similar_work: ['query', 'limit', 'session_id'],
  get_thread: ['session_id', 'limit'],
  get_thread_summary: ['session_id', 'limit'],
  get_connections: ['query', 'limit', 'session_id', 'include_inferred'],
  get_impact: ['query', 'limit', 'session_id', 'include_inferred'],
  record_decision: ['key', 'agent', 'text', 'topic', 'session_id'],
  record_outcome: ['key', 'agent', 'text', 'topic', 'session_id'],
  confirm_connection: ['key', 'agent', 'decision', 'evidence_id'],
};
export function schemaFor(op: Operation) {
  const properties = {
    ...Object.fromEntries(
      Object.entries(knowledgeSchema.properties).filter(
        ([k]) =>
          sharedFields[op]?.includes(k) ??
          !['key', 'agent', 'session_id', 'decision', 'text'].includes(k),
      ),
    ),
    ...(isWrite(op) ? { agent: text(64), key: text(128) } : {}),
    projects: {
      ...knowledgeSchema.properties.projects,
      maxItems: discovery(op) ? 200 : isWrite(op) ? (op === 'confirm_connection' ? 2 : 1) : 50,
    },
  };
  const required = discovery(op) ? [] : ['projects'];
  if (isWrite(op))
    required.push(
      'agent',
      'key',
      ...(op === 'confirm_connection' ? ['decision', 'evidence_id'] : ['text']),
    );
  if (['semantic_search', 'find_previous_attempts', 'find_similar_work'].includes(op))
    required.push('query');
  if (op === 'get_thread' || op === 'get_thread_summary') required.push('session_id');
  return { ...knowledgeSchema, properties, required };
}

export function parseAllowlist(raw: string | undefined): Set<string> {
  const ids = raw?.split(',').map((s) => s.trim());
  return new Set(ids?.every(isId) ? ids : []);
}

function invalid(message = 'Confira os parâmetros de knowledge.'): never {
  throw new BordoClientError(0, 'validation_error', message);
}
function unavailable(): never {
  throw new BordoClientError(0, 'not_found', 'Consulta local indisponível neste escopo.');
}
function checkArgs(operation: Operation, args: Json, allowed?: ReadonlySet<string>) {
  const schema = schemaFor(operation);
  if (schema.required.some((k) => !Object.hasOwn(args, k)))
    invalid('Campos obrigatórios: ' + schema.required.join(', '));
  if (args.decision !== undefined && !['confirm', 'reject'].includes(String(args.decision)))
    invalid();
  if (args.agent !== undefined && !isId(args.agent)) invalid();
  if (isWrite(operation) && !isId(args.key)) invalid('Informe uma chave de idempotência em key.');
  if (isWrite(operation) && (String(args.agent).length > 64 || String(args.key).length > 128))
    invalid();
  const { projects } = args;
  if (
    !Array.isArray(projects) ||
    (!projects.length && (!discovery(operation) || allowed !== undefined)) ||
    projects.length > schema.properties.projects.maxItems ||
    !projects.every(isId) ||
    new Set(projects).size !== projects.length
  )
    invalid('Informe IDs locais únicos em projects.');
  if (allowed && projects.some((p) => !allowed.has(p))) unavailable();
  for (const [key, value] of Object.entries(args)) {
    if (key === 'projects') continue;
    if (key === 'agents') {
      if (
        !Array.isArray(value) ||
        !value.length ||
        value.length > 32 ||
        !value.every(isId) ||
        new Set(value).size !== value.length
      )
        invalid();
    } else if (Object.hasOwn(limits, key)) {
      if (
        typeof value !== 'number' ||
        !Number.isInteger(value) ||
        value < 1 ||
        value > limits[key as keyof typeof limits]
      )
        invalid();
    } else if (flags.includes(key)) {
      if (typeof value !== 'boolean') invalid();
    } else if (times.includes(key)) {
      if (
        typeof value !== 'string' ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) ||
        !Number.isFinite(Date.parse(value))
      )
        invalid('Use data e hora ISO com fuso.');
    } else {
      const max =
        key === 'query'
          ? 650
          : key === 'text'
            ? 650
            : key === 'decision'
              ? 7
              : key === 'cursor'
                ? 2048
                : fields.includes(key)
                  ? 256
                  : 0;
      if (
        !max ||
        typeof value !== 'string' ||
        !value.trim() ||
        value.length > max ||
        value.includes('\0')
      )
        invalid();
    }
  }
  if (args.root !== undefined && (!isId(args.root) || !projects.includes(args.root))) unavailable();
  return new Set<string>(projects);
}

const runtime = '/Applications/Bordo.app/Contents/Resources/runtime/bordo_runtime.py';
export const localRunner = (input: Json): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const fail = () =>
      reject(
        new BordoClientError(
          0,
          'generic_error',
          'Não foi possível consultar o Bordo instalado neste Mac.',
        ),
      );
    const child = execFile(
      '/usr/bin/python3',
      ['-B', runtime],
      {
        env: {
          HOME: userInfo().homedir,
          PATH: '/opt/homebrew/bin:/usr/bin:/bin',
          LANG: 'en_US.UTF-8',
          GRAPHITI_TELEMETRY_ENABLED: 'false',
        },
        timeout: 90000,
        maxBuffer: 2 * 1024 * 1024,
        encoding: 'utf8',
      },
      (err, stdout) => {
        if (err) return fail();
        try {
          resolve(JSON.parse(stdout));
        } catch {
          fail();
        }
      },
    );
    child.stdin?.on('error', fail);
    child.stdin?.end(JSON.stringify(input));
  });

function assertScope(value: unknown, projects: ReadonlySet<string>, depth = 0): void {
  if (depth > 12) unavailable();
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    if (item == null || (key === 'preview' && typeof item === 'boolean')) continue;
    if (
      key === 'paths' &&
      (!Array.isArray(item) ||
        item.some((path) => !Array.isArray(path) || path.some((id) => !projects.has(id))))
    )
      unavailable();
    if (
      [
        'project',
        'project_id',
        'projectId',
        'targetProjectId',
        'sourceProjectId',
        'target_project_id',
        'source_project_id',
        'pid',
      ].includes(key) &&
      (typeof item !== 'string' || !projects.has(item))
    )
      unavailable();
    if (
      ['projects', 'project_ids', 'projectIds', 'consumers', 'path'].includes(key) &&
      (!Array.isArray(item) || item.some((id) => !projects.has(id)))
    )
      unavailable();
    if (
      (key === 'private' && item !== false) ||
      /^(?:transcript|messages|preview|excerpt|raw|raw_text|prompt|system_prompt|cwd|token|api_key|password|secret)$/i.test(
        key,
      )
    )
      unavailable();
    assertScope(item, projects, depth + 1);
  }
}

export async function readKnowledge(
  operation: Operation,
  args: Json,
  allowed?: ReadonlySet<string>,
  run = localRunner,
): Promise<Json> {
  if (!operations.some(([, op]) => op === operation)) invalid();
  if (
    discovery(operation) &&
    (args.projects === undefined || (Array.isArray(args.projects) && !args.projects.length))
  ) {
    args = { ...args, projects: allowed ? [...allowed] : [] };
  }
  const projects = checkArgs(operation, args, allowed);
  const raw = await run({ ...args, op: 'queryMemory', action: 'knowledge.v1', operation });
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || 'error' in raw) unavailable();
  const data = raw as Json;
  if (data.schema !== undefined && data.schema !== 'result.v1') unavailable();
  if (
    typeof data.answer !== 'string' ||
    !Array.isArray(data.evidence) ||
    !data.evidence.every(isId)
  )
    unavailable();
  if (data.records !== undefined) {
    if (!Array.isArray(data.records)) unavailable();
    data.records = data.records.map((record: unknown) => {
      if (!record || typeof record !== 'object' || Array.isArray(record)) unavailable();
      const { excerpt, ...safe } = record as Json;
      if (excerpt !== undefined) {
        if (typeof excerpt !== 'string' || excerpt.length > 6500) unavailable();
        safe.snippet = excerpt;
      }
      return safe;
    });
  }
  if (!allowed && !projects.size && discovery(operation)) {
    // Mac owner only. Discovery is the sole operation capable of introducing local IDs.
    for (const row of (data.records ?? []) as Json[]) {
      const project = row.projectId ?? row.project_id ?? row.id;
      if (isId(project)) projects.add(project);
    }
  }
  assertScope(data, projects);
  return Object.fromEntries(
    [
      'answer',
      'facts',
      'records',
      'evidence',
      'items',
      'revision',
      'coverage',
      'gaps',
      'next_cursor',
      'schema',
      'as_of',
    ]
      .filter((k) => Object.hasOwn(data, k))
      .map((k) => [k, data[k]]),
  );
}
