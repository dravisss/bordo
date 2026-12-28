/** Rotas de `/api/v1` (contrato: doc 09). Validação estrutural aqui; regras de domínio no core. */

import type { FastifyInstance, FastifyReply } from 'fastify';

import { BordoError } from '@bordo/core';
import type { BordoCore, CaptureInput, Project, Task } from '@bordo/core';
import type { HermesAdapter } from '@bordo/hermes';

import { AttemptLimiter, clearedSessionCookie, sessionCookie } from './auth';
import type { TokenRegistry } from './auth';
import { errorEnvelope } from './errors';
import {
  originFromRequest,
  parseDateParam,
  parseId,
  parseLimit,
  parseOptionalId,
  parseTypes,
} from './http';
import {
  activitySchema,
  captureBody,
  constellationBody,
  constellationSchema,
  captureResultSchema,
  contextSchema,
  eventBody,
  eventSchema,
  graphSchema,
  idParams,
  journalQuery,
  lanesSchema,
  nowSchema,
  projectContextSchema,
  projectCreateBody,
  projectPatchBody,
  projectSchema,
  projectsQuery,
  ref,
  relationCreateBody,
  relationPatchBody,
  relationSchema,
  relationsQuery,
  searchQuery,
  searchResultSchema,
  taskCreateBody,
  taskPatchBody,
  taskSchema,
  tasksQuery,
} from './schemas';
import type { Schema } from './schemas';

export interface RouteOptions {
  core: BordoCore;
  hermes?: HermesAdapter;
  registry: TokenRegistry;
}

interface CaptureBody {
  text: string;
  kind?: string;
  project_id?: string | null;
  project_hint?: string | null;
  description?: string | null;
}

interface ProjectBody {
  name?: string;
  subtitle?: string | null;
  description?: string | null;
  status?: string;
  category?: string | null;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

interface TaskBody {
  title?: string;
  description?: string | null;
  project_id?: string | null;
  status?: string;
  due_date?: string | null;
  metadata?: Record<string, unknown>;
}

interface EventBody {
  text: string;
  type?: string;
  project_id?: string | null;
  task_id?: string | null;
  metadata?: Record<string, unknown>;
}

type Query = Record<string, unknown>;

const arrayOf = (items: Schema): Schema => ({ type: 'array', items });
const ok = (schema: Schema) => ({ 200: schema });
const looseObject: Schema = { type: 'object', additionalProperties: true };

const nonEmpty = (v: unknown): string | undefined =>
  typeof v === 'string' && v !== '' ? v : undefined;
const flag = (v: unknown): boolean => v === 'true';
const optionalId = (v: unknown, field: string): string | undefined =>
  nonEmpty(v) !== undefined ? parseId(v, field) : undefined;

/** Publica o cursor da próxima página no header `X-Next-Cursor` (corpo segue sendo um array). */
function withCursor<T>(reply: FastifyReply, page: { items: T[]; next_cursor: string | null }): T[] {
  if (page.next_cursor) void reply.header('x-next-cursor', page.next_cursor);
  return page.items;
}

export async function registerApiRoutes(app: FastifyInstance, opts: RouteOptions): Promise<void> {
  const { core, hermes, registry } = opts;
  const limiter = new AttemptLimiter();

  // ---- /session (cookie HttpOnly em vez de token em localStorage/URL) ----
  app.post(
    '/session',
    {
      schema: {
        summary: 'Troca um token válido por um cookie de sessão HttpOnly',
        tags: ['session'],
        body: {
          type: 'object',
          required: ['token'],
          properties: { token: { type: 'string' } },
        },
        response: ok({
          type: 'object',
          properties: {
            authenticated: { type: 'boolean' },
            client: { type: 'string' },
            scope: { type: 'string' },
          },
        }),
      },
    },
    async (request, reply) => {
      limiter.hit(request.ip);
      const spec = registry.match((request.body as { token: string }).token);
      if (!spec) throw new BordoError('unauthorized', 'Missing or invalid token');
      void reply.header('set-cookie', sessionCookie(spec.token, request.protocol === 'https'));
      return { authenticated: true, client: spec.name, scope: spec.scope };
    },
  );

  app.delete(
    '/session',
    {
      schema: {
        summary: 'Encerra a sessão (limpa o cookie)',
        tags: ['session'],
        response: ok({ type: 'object', properties: { authenticated: { type: 'boolean' } } }),
      },
    },
    async (request, reply) => {
      void reply.header('set-cookie', clearedSessionCookie(request.protocol === 'https'));
      return { authenticated: false };
    },
  );

  app.get(
    '/session',
    {
      schema: {
        summary: 'Identifica o cliente autenticado',
        tags: ['session'],
        response: ok({
          type: 'object',
          properties: {
            authenticated: { type: 'boolean' },
            client: { type: 'string' },
            scope: { type: 'string' },
          },
        }),
      },
    },
    async (request) => ({
      authenticated: true,
      client: request.authClient ?? 'unknown',
      scope: request.authScope ?? 'rw',
    }),
  );

  // ---- /hermes ----
  app.post(
    '/hermes/refine',
    {
      schema: {
        summary: 'Refina um texto com o Hermes (opcional; 503 se indisponível)',
        tags: ['hermes'],
        body: {
          type: 'object',
          required: ['text'],
          properties: {
            text: { type: 'string', maxLength: 10_000 },
            project: looseObject,
            relatedTasks: { type: 'array', maxItems: 50, items: looseObject },
            recentEvents: { type: 'array', maxItems: 50, items: looseObject },
          },
        },
      },
    },
    async (request, reply) => {
      // Erros seguem o envelope padrão `{ error: {...} }`; `code`/`message` no topo são
      // mantidos por retrocompatibilidade com clientes que liam o formato antigo.
      const fail = (status: number, code: string, message: string) =>
        reply.code(status).send({ ...errorEnvelope(code, message), code, message });
      if (!hermes || !(await hermes.isAvailable())) {
        return fail(503, 'hermes_unavailable', 'Hermes indisponível.');
      }
      const body = request.body as {
        text: string;
        project?: Record<string, unknown>;
        relatedTasks?: Record<string, unknown>[];
        recentEvents?: Record<string, unknown>[];
      };
      const text = body.text.trim();
      if (!text) throw new BordoError('validation_error', 'text é obrigatório');
      try {
        return await hermes.refine({
          text,
          project: body.project,
          relatedTasks: body.relatedTasks ?? [],
          recentEvents: body.recentEvents ?? [],
        });
      } catch {
        return fail(502, 'hermes_error', 'Hermes não respondeu.');
      }
    },
  );

  // ---- /capture ----
  app.post(
    '/capture',
    {
      schema: {
        summary: 'Captura rápida (tarefa, log ou projeto) com resolução de projeto',
        tags: ['capture'],
        body: captureBody,
        response: ok(captureResultSchema),
      },
    },
    async (request) => {
      const body = request.body as CaptureBody;
      if (body.project_id != null) parseId(body.project_id, 'project_id');
      const result = await core.capture(body as CaptureInput, originFromRequest(request));
      return {
        status: result.status,
        resolution: result.resolution,
        task: result.task,
        project: result.project,
        candidates: result.candidates,
      };
    },
  );

  // ---- /projects (doc 09 §6) ----
  app.get(
    '/projects',
    {
      schema: {
        summary: 'Lista projetos (paginado por cursor)',
        tags: ['projects'],
        querystring: projectsQuery,
        response: ok(arrayOf(ref(projectSchema))),
        'x-paginated': true,
      },
    },
    async (request, reply) => {
      const q = request.query as Query;
      const status = nonEmpty(q.status);
      return withCursor(
        reply,
        await core.listProjectsPage({
          status: status as Project['status'] | undefined,
          q: nonEmpty(q.q),
          category: nonEmpty(q.category),
          tag: nonEmpty(q.tag),
          limit: parseLimit(q.limit, 50, 100),
          cursor: nonEmpty(q.cursor),
          include_archived: flag(q.include_archived),
        }),
      );
    },
  );

  app.post(
    '/projects',
    {
      schema: {
        summary: 'Cria um projeto',
        tags: ['projects'],
        body: projectCreateBody,
        response: ok(ref(projectSchema)),
      },
    },
    async (request) => {
      const body = request.body as ProjectBody;
      return core.createProject(
        {
          name: body.name ?? '',
          subtitle: body.subtitle,
          description: body.description,
          status: body.status as Project['status'] | undefined,
          category: body.category,
          tags: body.tags,
          metadata: body.metadata,
        },
        originFromRequest(request),
      );
    },
  );

  app.get(
    '/projects/:id',
    {
      schema: {
        summary: 'Recupera um projeto',
        tags: ['projects'],
        params: idParams,
        response: ok(ref(projectSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const project = await core.getProject(parseId(id));
      if (!project) throw new BordoError('not_found', `Project ${id} not found`);
      return project;
    },
  );

  app.patch(
    '/projects/:id',
    {
      schema: {
        summary: 'Atualiza campos de um projeto',
        tags: ['projects'],
        params: idParams,
        body: projectPatchBody,
        response: ok(ref(projectSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = request.body as ProjectBody;
      return core.updateProject(
        parseId(id),
        {
          name: body.name,
          subtitle: body.subtitle,
          description: body.description,
          status: body.status as Project['status'] | undefined,
          category: body.category,
          tags: body.tags,
          metadata: body.metadata,
        },
        originFromRequest(request),
      );
    },
  );

  app.post(
    '/projects/:id/archive',
    {
      schema: {
        summary: 'Arquiva um projeto (idempotente)',
        tags: ['projects'],
        params: idParams,
        response: ok(ref(projectSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      return core.archiveProject(parseId(id), originFromRequest(request));
    },
  );

  app.post(
    '/projects/:id/unarchive',
    {
      schema: {
        summary: 'Desarquiva um projeto (idempotente)',
        tags: ['projects'],
        params: idParams,
        response: ok(ref(projectSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      return core.unarchiveProject(parseId(id), originFromRequest(request));
    },
  );

  app.delete(
    '/projects/:id',
    {
      schema: {
        summary: 'Remove um projeto (tarefas ficam soltas; histórico preservado)',
        tags: ['projects'],
        params: idParams,
        response: ok(ref(projectSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      return core.deleteProject(parseId(id), originFromRequest(request));
    },
  );

  app.get(
    '/projects/:id/context',
    {
      schema: {
        summary: 'Contexto compacto de um projeto',
        tags: ['projects'],
        params: idParams,
        querystring: { type: 'object', properties: { max_items: { type: 'string' } } },
        response: ok(ref(projectContextSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const q = request.query as Query;
      return core.getProjectContext(parseId(id), {
        max_items: parseLimit(q.max_items, 20, 100),
      });
    },
  );

  // ---- /tasks (doc 09 §7) ----
  app.get(
    '/tasks',
    {
      schema: {
        summary: 'Lista tarefas (paginado por cursor)',
        tags: ['tasks'],
        querystring: tasksQuery,
        response: ok(arrayOf(ref(taskSchema))),
        'x-paginated': true,
      },
    },
    async (request, reply) => {
      const q = request.query as Query;
      const unassigned = flag(q.unassigned);
      return withCursor(
        reply,
        await core.listTasksPage({
          status: nonEmpty(q.status) as Task['status'] | undefined,
          project_id: unassigned ? undefined : optionalId(q.project_id, 'project_id'),
          unassigned: unassigned || undefined,
          q: nonEmpty(q.q),
          limit: parseLimit(q.limit, 50, 100),
          cursor: nonEmpty(q.cursor),
          include_archived: flag(q.include_archived),
        }),
      );
    },
  );

  app.post(
    '/tasks',
    {
      schema: {
        summary: 'Cria uma tarefa',
        tags: ['tasks'],
        body: taskCreateBody,
        response: ok(ref(taskSchema)),
      },
    },
    async (request) => {
      const body = request.body as TaskBody;
      if (body.project_id != null) parseId(body.project_id, 'project_id');
      return core.createTask(
        {
          title: body.title ?? '',
          description: body.description,
          project_id: body.project_id,
          status: body.status as Task['status'] | undefined,
          due_date: body.due_date,
          metadata: body.metadata,
        },
        originFromRequest(request),
      );
    },
  );

  app.get(
    '/tasks/:id',
    {
      schema: {
        summary: 'Recupera uma tarefa',
        tags: ['tasks'],
        params: idParams,
        response: ok(ref(taskSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const task = await core.getTask(parseId(id));
      if (!task) throw new BordoError('not_found', `Task ${id} not found`);
      return task;
    },
  );

  app.patch(
    '/tasks/:id',
    {
      schema: {
        summary: 'Atualiza campos de uma tarefa (`project_id: null` solta a tarefa)',
        tags: ['tasks'],
        params: idParams,
        body: taskPatchBody,
        response: ok(ref(taskSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = request.body as TaskBody;
      const projectId = parseOptionalId(body.project_id, 'project_id');
      return core.updateTask(
        parseId(id),
        {
          title: body.title,
          description: body.description,
          project_id: projectId,
          status: body.status as Task['status'] | undefined,
          due_date: body.due_date,
          metadata: body.metadata,
        },
        originFromRequest(request),
      );
    },
  );

  app.post(
    '/tasks/:id/complete',
    {
      schema: {
        summary: 'Conclui uma tarefa (idempotente)',
        tags: ['tasks'],
        params: idParams,
        response: ok(ref(taskSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      return core.completeTask(parseId(id), originFromRequest(request));
    },
  );

  app.post(
    '/tasks/:id/archive',
    {
      schema: {
        summary: 'Arquiva uma tarefa (idempotente)',
        tags: ['tasks'],
        params: idParams,
        response: ok(ref(taskSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      return core.archiveTask(parseId(id), originFromRequest(request));
    },
  );

  app.post(
    '/tasks/:id/unarchive',
    {
      schema: {
        summary: 'Desarquiva uma tarefa (idempotente)',
        tags: ['tasks'],
        params: idParams,
        response: ok(ref(taskSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      return core.unarchiveTask(parseId(id), originFromRequest(request));
    },
  );

  app.delete(
    '/tasks/:id',
    {
      schema: {
        summary: 'Remove uma tarefa (histórico preservado)',
        tags: ['tasks'],
        params: idParams,
        response: ok(ref(taskSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      return core.deleteTask(parseId(id), originFromRequest(request));
    },
  );

  // ---- /events e /journal (doc 09 §8) ----
  app.post(
    '/events',
    {
      schema: {
        summary: 'Registra um evento no diário',
        tags: ['journal'],
        body: eventBody,
        response: ok(ref(eventSchema)),
      },
    },
    async (request) => {
      const body = request.body as EventBody;
      if (body.project_id != null) parseId(body.project_id, 'project_id');
      if (body.task_id != null) parseId(body.task_id, 'task_id');
      return core.logEvent(
        {
          text: body.text,
          type: body.type,
          project_id: body.project_id,
          task_id: body.task_id,
          metadata: body.metadata,
        },
        originFromRequest(request),
      );
    },
  );

  app.get(
    '/journal',
    {
      schema: {
        summary: 'Diário de eventos, do mais recente ao mais antigo (paginado por cursor)',
        tags: ['journal'],
        querystring: journalQuery,
        response: ok(arrayOf(ref(eventSchema))),
        'x-paginated': true,
      },
    },
    async (request, reply) => {
      const q = request.query as Query;
      return withCursor(
        reply,
        await core.journalPage({
          time_basis: q.time_basis === 'observed' ? 'observed' : 'recorded',
          from: parseDateParam(q.from, 'from'),
          to: parseDateParam(q.to, 'to'),
          project_id: optionalId(q.project_id, 'project_id'),
          task_id: optionalId(q.task_id, 'task_id'),
          limit: parseLimit(q.limit, 100, 500),
          cursor: nonEmpty(q.cursor),
        }),
      );
    },
  );

  // ---- /search (doc 09 §9) ----
  app.get(
    '/search',
    {
      schema: {
        summary: 'Busca projetos, tarefas e eventos',
        tags: ['search'],
        querystring: searchQuery,
        response: ok(ref(searchResultSchema)),
      },
    },
    async (request) => {
      const q = request.query as Query;
      const query = typeof q.q === 'string' ? q.q.trim() : '';
      return core.search(query, {
        types: parseTypes(q.types),
        limit: parseLimit(q.limit, 20, 100),
        include_archived: flag(q.include_archived),
      });
    },
  );

  // ---- /now (doc 09 §10) ----
  app.get(
    '/now',
    {
      schema: {
        summary: 'Estado atual: em andamento, com prazo, abertas, soltas, projetos ativos, eventos',
        tags: ['queries'],
        response: ok(ref(nowSchema)),
      },
    },
    async () => core.now(),
  );

  // ---- /graph (Atlas): projeção do trabalho; o banco continua sendo a fonte de verdade ----
  app.get(
    '/graph',
    {
      schema: {
        summary: 'Atlas: nós (projetos e tarefas), arestas declaradas/derivadas e constelações',
        tags: ['queries'],
        querystring: {
          type: 'object',
          properties: {
            tasks: { type: 'string', enum: ['none', 'open', 'all'] },
            root: { type: 'string' },
            depth: { type: 'string' },
            at: { type: 'string' },
          },
        },
        response: ok(ref(graphSchema)),
      },
    },
    async (request) => {
      const q = request.query as Query;
      const root = optionalId(q.root, 'root');
      const depth = nonEmpty(q.depth) === undefined ? undefined : Number(q.depth);
      if (depth !== undefined && (!Number.isInteger(depth) || depth < 0 || depth > 6)) {
        throw new BordoError('validation_error', 'depth must be an integer between 0 and 6');
      }
      return core.graph({
        tasks: nonEmpty(q.tasks) as 'none' | 'open' | 'all' | undefined,
        root,
        depth,
        at: nonEmpty(q.at),
      });
    },
  );

  app.delete(
    '/graph/positions',
    {
      schema: {
        summary: 'Atlas: esquece as posições do mapa (a próxima leitura as recalcula)',
        tags: ['atlas'],
        response: ok({
          type: 'object',
          required: ['deleted'],
          properties: { deleted: { type: 'integer' } },
        }),
      },
    },
    async () => core.resetPositions(),
  );

  app.get(
    '/graph/activity',
    {
      schema: {
        summary:
          'Atlas: eventos por semana (timeline) e eixo de tempo; `entity_id` destaca uma entidade',
        tags: ['queries'],
        querystring: {
          type: 'object',
          properties: {
            entity_id: { type: 'string' },
            from: { type: 'string' },
            to: { type: 'string' },
          },
        },
        response: ok(ref(activitySchema)),
      },
    },
    async (request) => {
      const q = request.query as Query;
      return core.activity({
        entity_id: optionalId(q.entity_id, 'entity_id'),
        from: parseDateParam(q.from, 'from')?.toISOString(),
        to: parseDateParam(q.to, 'to')?.toISOString(),
      });
    },
  );

  app.get(
    '/graph/lanes',
    {
      schema: {
        summary: 'Atlas: marcas no tempo por projeto (visão Linhas)',
        tags: ['queries'],
        querystring: {
          type: 'object',
          properties: { from: { type: 'string' }, to: { type: 'string' } },
        },
        response: ok(ref(lanesSchema)),
      },
    },
    async (request) => {
      const q = request.query as Query;
      return core.lanes({
        from: parseDateParam(q.from, 'from')?.toISOString(),
        to: parseDateParam(q.to, 'to')?.toISOString(),
      });
    },
  );

  // ---- /relations e /constellations (Atlas): só o que alguém declara ou rejeita é gravado ----
  app.get(
    '/relations',
    {
      schema: {
        summary: 'Lista relações declaradas/rejeitadas (filtros: entidade, tipo, estado)',
        tags: ['atlas'],
        querystring: relationsQuery,
        response: ok(arrayOf(ref(relationSchema))),
      },
    },
    async (request) => {
      const q = request.query as Query;
      return core.listRelations({
        entity_id: optionalId(q.entity_id, 'entity_id'),
        relation_type: nonEmpty(q.relation_type),
        state: nonEmpty(q.state) as 'declared' | 'rejected' | undefined,
      });
    },
  );

  app.post(
    '/relations',
    {
      schema: {
        summary: 'Declara (ou rejeita) uma relação entre dois projetos/tarefas; idempotente',
        tags: ['atlas'],
        body: relationCreateBody,
        response: ok(ref(relationSchema)),
      },
    },
    async (request) => {
      const body = request.body as {
        source_id: string;
        target_id: string;
        relation_type: string;
        state?: 'declared' | 'rejected';
        metadata?: Record<string, unknown>;
      };
      return core.createRelation(
        {
          source_id: parseId(body.source_id, 'source_id'),
          target_id: parseId(body.target_id, 'target_id'),
          relation_type: body.relation_type,
          state: body.state,
          metadata: body.metadata,
        },
        originFromRequest(request),
      );
    },
  );

  app.patch(
    '/relations/:id',
    {
      schema: {
        summary: 'Atualiza o estado ou o metadata de uma relação',
        tags: ['atlas'],
        params: idParams,
        body: relationPatchBody,
        response: ok(ref(relationSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      const body = request.body as {
        state?: 'declared' | 'rejected';
        metadata?: Record<string, unknown>;
      };
      return core.updateRelation(
        parseId(id),
        { state: body.state, metadata: body.metadata },
        originFromRequest(request),
      );
    },
  );

  app.delete(
    '/relations/:id',
    {
      schema: {
        summary: 'Remove uma relação (o histórico de eventos permanece)',
        tags: ['atlas'],
        params: idParams,
        response: ok(ref(relationSchema)),
      },
    },
    async (request) => {
      const { id } = request.params as { id: string };
      return core.deleteRelation(parseId(id), originFromRequest(request));
    },
  );

  app.get(
    '/constellations',
    {
      schema: {
        summary: 'Lista constelações declaradas ou rejeitadas (as sugeridas vêm em /graph)',
        tags: ['atlas'],
        response: ok(arrayOf(ref(constellationSchema))),
      },
    },
    async () => core.listConstellations(),
  );

  app.post(
    '/constellations',
    {
      schema: {
        summary: 'Declara (nomeia) ou rejeita a constelação formada por uma tag; idempotente',
        tags: ['atlas'],
        body: constellationBody,
        response: ok(ref(constellationSchema)),
      },
    },
    async (request) => {
      const body = request.body as { tag: string; name?: string; state?: 'declared' | 'rejected' };
      return core.setConstellation(body, originFromRequest(request));
    },
  );

  app.delete(
    '/constellations/:tag',
    {
      schema: {
        summary: 'Remove a declaração de uma constelação (volta a ser só sugestão)',
        tags: ['atlas'],
        params: { type: 'object', properties: { tag: { type: 'string' } } },
        response: ok({ anyOf: [ref(constellationSchema), { type: 'null' }] }),
      },
    },
    async (request) => {
      const { tag } = request.params as { tag: string };
      return core.deleteConstellation(decodeURIComponent(tag), originFromRequest(request));
    },
  );

  // ---- /context (doc 09 §11) ----
  app.get(
    '/context',
    {
      schema: {
        summary: 'Contexto compacto (texto + dados) para agentes',
        tags: ['queries'],
        querystring: {
          type: 'object',
          properties: { q: { type: 'string' }, max_items: { type: 'string' } },
        },
        response: ok(ref(contextSchema)),
      },
    },
    async (request) => {
      const q = request.query as Query;
      return core.context(nonEmpty(q.q) ?? null, { max_items: parseLimit(q.max_items, 30, 100) });
    },
  );
}
