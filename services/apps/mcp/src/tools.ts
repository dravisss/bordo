/**
 * As 12 tools do contrato (doc 09 §13). Definições puras sobre um `BordoClient`: nenhuma
 * dependência de transporte, então são testáveis com um client falso.
 * Atenção: este módulo roda direto no Node (sem bundler) — imports relativos levam `.js`.
 */

import { journalFrom } from '@bordo/client';
import type { BordoClient } from '@bordo/client';

export type Json = Record<string, unknown>;
export interface Tool {
  name: string;
  description: string;
  inputSchema: Json;
  run: (args: Json) => Promise<unknown>;
}

const schema = (properties: Json, required: string[] = []): Json => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const SUBTITLE_HELP =
  'Subtítulo: o propósito do projeto em uma frase (verbo + resultado, ~90 caracteres, sem estado como "ainda" ou "pendente")';

const string = (description: string, nullable = false): Json => ({
  type: nullable ? ['string', 'null'] : 'string',
  description,
});
/** Envelope de toda resposta: mensagem curta + dados estruturados. */
const result = (message: string, data: unknown): Json => ({ message, data });
const arg = (a: Json, key: string): unknown => a[key];
const metadata = (what: string): Json => ({
  type: 'object',
  additionalProperties: true,
  description: `Informações livres de ${what} (chave → valor). Na atualização mescla com o existente; valor null remove a chave.`,
});
const dueDate: Json = {
  type: ['string', 'null'],
  description: 'Prazo no formato YYYY-MM-DD; null remove o prazo.',
};

export function createTools(client: BordoClient): Tool[] {
  return [
    {
      name: 'capture',
      description: 'Registra texto sem perder informação.',
      inputSchema: schema(
        {
          text: string('Texto a capturar'),
          kind: { type: 'string', enum: ['auto', 'task', 'log', 'project'] },
          project_id: string('ID do projeto', true),
          project_hint: string('Nome ou pista do projeto', true),
          description: string('Descrição', true),
        },
        ['text'],
      ),
      run: async (a) => result('Captura registrada.', await client.capture(a as never)),
    },
    {
      name: 'search',
      description: 'Busca projetos, tarefas e eventos.',
      inputSchema: schema(
        {
          query: string('Consulta'),
          types: { type: 'array', items: { type: 'string', enum: ['project', 'task', 'event'] } },
          limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
        },
        ['query'],
      ),
      run: async (a) =>
        result(
          'Busca concluída.',
          await client.search(String(arg(a, 'query')), {
            types: arg(a, 'types') as string[] | undefined,
            limit: arg(a, 'limit') as number | undefined,
          }),
        ),
    },
    {
      name: 'get_context',
      description: 'Retorna contexto atual para uma consulta.',
      inputSchema: schema({
        query: string('Consulta opcional', true),
        max_items: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
      }),
      run: async (a) =>
        result(
          'Contexto carregado.',
          await client.context({
            query: arg(a, 'query') as string | undefined,
            max_items: arg(a, 'max_items') as number | undefined,
          }),
        ),
    },
    {
      name: 'list_projects',
      description: 'Lista projetos.',
      inputSchema: schema({
        status: { type: ['string', 'null'], enum: ['active', 'paused', 'completed', null] },
      }),
      run: async (a) =>
        result(
          'Projetos listados.',
          await client.listProjects({ status: arg(a, 'status') as string | undefined }),
        ),
    },
    {
      name: 'get_project',
      description: 'Recupera um projeto pelo ID.',
      inputSchema: schema({ project_id: string('ID do projeto') }, ['project_id']),
      run: async (a) =>
        result('Projeto carregado.', await client.getProject(String(arg(a, 'project_id')))),
    },
    {
      name: 'create_project',
      description:
        'Cria um projeto. Escreva sempre o subtítulo (propósito em uma frase); contexto e situação vão na descrição.',
      inputSchema: schema(
        {
          name: string('Nome'),
          subtitle: string(SUBTITLE_HELP, true),
          description: string('Contexto e situação atual do projeto', true),
          category: string('Categoria', true),
          tags: { type: 'array', items: { type: 'string' } },
          metadata: metadata('projeto'),
        },
        ['name'],
      ),
      run: async (a) => result('Projeto criado.', await client.createProject(a as never)),
    },
    {
      name: 'update_project',
      description:
        'Atualiza somente os campos presentes do projeto (nome, subtítulo, descrição, categoria, tags, status, metadata). Use para escrever ou corrigir o subtítulo.',
      inputSchema: schema(
        {
          project_id: string('ID do projeto'),
          name: string('Nome', true),
          subtitle: string(SUBTITLE_HELP, true),
          description: string('Contexto e situação atual do projeto', true),
          category: string('Categoria', true),
          tags: { type: 'array', items: { type: 'string' } },
          status: { type: 'string', enum: ['active', 'paused', 'completed'] },
          metadata: metadata('projeto'),
        },
        ['project_id'],
      ),
      run: async (a) => {
        const { project_id, ...patch } = a;
        return result(
          'Projeto atualizado.',
          await client.updateProject(String(project_id), patch as never),
        );
      },
    },
    {
      name: 'create_task',
      description: 'Cria uma tarefa.',
      inputSchema: schema(
        {
          title: string('Título'),
          project_id: string('ID do projeto', true),
          description: string('Descrição', true),
          due_date: dueDate,
          metadata: metadata('tarefa'),
        },
        ['title'],
      ),
      run: async (a) => result('Tarefa criada.', await client.createTask(a as never)),
    },
    {
      name: 'update_task',
      description: 'Atualiza somente os campos presentes; null é enviado explicitamente.',
      inputSchema: schema(
        {
          task_id: string('ID da tarefa'),
          title: string('Título', true),
          description: string('Descrição', true),
          project_id: string('ID do projeto', true),
          status: { type: ['string', 'null'], enum: ['open', 'doing', 'completed', null] },
          due_date: dueDate,
          metadata: metadata('tarefa'),
        },
        ['task_id'],
      ),
      run: async (a) => {
        const { task_id, ...patch } = a;
        return result(
          'Tarefa atualizada.',
          await client.updateTask(String(task_id), patch as never),
        );
      },
    },
    {
      name: 'complete_task',
      description: 'Conclui uma tarefa.',
      inputSchema: schema({ task_id: string('ID da tarefa') }, ['task_id']),
      run: async (a) =>
        result('Tarefa concluída.', await client.completeTask(String(arg(a, 'task_id')))),
    },
    {
      name: 'log_event',
      description: 'Registra um evento no diário.',
      inputSchema: schema(
        {
          text: string('Texto'),
          project_id: string('ID do projeto', true),
          task_id: string('ID da tarefa', true),
          metadata: { type: 'object', additionalProperties: true },
        },
        ['text'],
      ),
      run: async (a) => result('Evento registrado.', await client.logEvent(a as never)),
    },
    {
      name: 'get_now',
      description: 'Recupera o estado atual.',
      inputSchema: schema({}),
      run: async () => result('Estado atual carregado.', await client.now()),
    },
    {
      name: 'get_graph',
      description:
        'Atlas: projetos e tarefas como nós, relações (declaradas x derivadas) e constelações (tags compartilhadas). `at` reconstrói o estado em uma data passada.',
      inputSchema: schema({
        tasks: { type: 'string', enum: ['none', 'open', 'all'], default: 'open' },
        root: string('ID de um projeto/tarefa para ver só o entorno', true),
        depth: { type: 'integer', minimum: 0, maximum: 6, default: 2 },
        at: string('Data ISO (YYYY-MM-DD) para ver o estado do passado', true),
      }),
      run: async (a) => {
        const graph = await client.graph({
          tasks: arg(a, 'tasks') as 'none' | 'open' | 'all' | undefined,
          root: (arg(a, 'root') as string | null | undefined) ?? undefined,
          depth: arg(a, 'depth') as number | undefined,
          at: (arg(a, 'at') as string | null | undefined) ?? undefined,
        });
        const c = graph.meta.counts;
        return result(
          `Atlas: ${c.projects} projetos, ${c.tasks} tarefas, ${c.edges} relações, ${c.constellations} constelações.`,
          graph,
        );
      },
    },
    {
      name: 'relate',
      description:
        'Declara uma relação entre dois projetos/tarefas (ex.: originated_from, uses, blocks, inspired_by) ou rejeita um sinal derivado (state=rejected). Idempotente. Relação declarada é fato: só declare o que você sabe.',
      inputSchema: schema(
        {
          source_id: string('ID de origem (projeto ou tarefa)'),
          target_id: string('ID de destino (projeto ou tarefa)'),
          relation_type: string('Tipo, em minúsculas e _ (ex.: originated_from, blocks, uses)'),
          state: { type: 'string', enum: ['declared', 'rejected'], default: 'declared' },
          evidence: {
            type: 'array',
            items: { type: 'string' },
            description: 'Por que a relação existe (aparece no Atlas como evidência)',
          },
        },
        ['source_id', 'target_id', 'relation_type'],
      ),
      run: async (a) => {
        const evidence = arg(a, 'evidence') as string[] | undefined;
        const relation = await client.createRelation({
          source_id: String(arg(a, 'source_id')),
          target_id: String(arg(a, 'target_id')),
          relation_type: String(arg(a, 'relation_type')),
          state: arg(a, 'state') as 'declared' | 'rejected' | undefined,
          metadata: evidence?.length ? { evidence } : undefined,
        });
        return result(
          relation.state === 'rejected' ? 'Sinal rejeitado.' : 'Relação declarada.',
          relation,
        );
      },
    },
    {
      name: 'declare_constellation',
      description:
        'Declara (nomeia) a constelação formada por uma tag compartilhada por projetos, ou rejeita a sugestão (state=rejected).',
      inputSchema: schema(
        {
          tag: string('Tag que forma a constelação'),
          name: string('Nome da constelação (padrão: a própria tag)', true),
          state: { type: 'string', enum: ['declared', 'rejected'], default: 'declared' },
        },
        ['tag'],
      ),
      run: async (a) =>
        result(
          'Constelação registrada.',
          await client.setConstellation({
            tag: String(arg(a, 'tag')),
            name: (arg(a, 'name') as string | null | undefined) ?? undefined,
            state: arg(a, 'state') as 'declared' | 'rejected' | undefined,
          }),
        ),
    },
    {
      name: 'get_journal',
      description: 'Consulta o diário. `range` usa o fuso de `BORDO_TZ` (ou o do processo).',
      inputSchema: schema({
        range: { type: ['string', 'null'], enum: ['today', 'week', null] },
        project_id: string('ID do projeto', true),
        limit: { type: 'integer', minimum: 1, maximum: 500, default: 100 },
      }),
      run: async (a) => {
        const range = arg(a, 'range');
        const dates =
          range === 'today' || range === 'week' ? { from: journalFrom(range).toISOString() } : {};
        return result(
          'Diário carregado.',
          await client.journal({
            ...dates,
            project_id: arg(a, 'project_id') as string | undefined,
            limit: arg(a, 'limit') as number | undefined,
          }),
        );
      },
    },
  ];
}
