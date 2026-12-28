#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

import { BordoClient, BordoClientError, createClientFromEnv, journalFrom } from '@bordo/client';

import { knowledge } from './knowledge.js';

const args = process.argv.slice(2);
const json = args.includes('--json');
const positional = args.filter((arg) => arg !== '--json');

function usage(): never {
  console.error(
    'Uso: bordo knowledge --help|capture|search|now|context|journal|graph [--at AAAA-MM-DD]|relate <origem> <tipo> <destino> [--reject] [--evidence texto]|token [--print]|project (list|show|add|update|archive|unarchive|delete)|task (list|show|add|update|move|done|archive|unarchive|delete)',
  );
  process.exit(2);
}
function option(name: string): string | undefined {
  const index = positional.indexOf(name);
  return index >= 0 ? positional[index + 1] : undefined;
}
function options(name: string): string[] {
  return positional.filter((_, index) => positional[index - 1] === name);
}
/** `--meta chave=valor` (repetível) e `--unmeta chave` viram um patch de metadados (`null` remove). */
function metadataPatch(): Record<string, unknown> | undefined {
  const patch: Record<string, unknown> = {};
  for (const pair of options('--meta')) {
    const eq = pair.indexOf('=');
    if (eq <= 0)
      throw new BordoClientError(0, 'validation_error', `--meta espera chave=valor: ${pair}`);
    patch[pair.slice(0, eq).trim()] = pair.slice(eq + 1);
  }
  for (const key of options('--unmeta')) patch[key.trim()] = null;
  return Object.keys(patch).length > 0 ? patch : undefined;
}
/** `--due AAAA-MM-DD` define o prazo; `--due none` remove. */
function dueOption(): string | null | undefined {
  const value = option('--due');
  return value === undefined ? undefined : value === 'none' ? null : value;
}
function describeMetadata(metadata: Record<string, unknown> | undefined): string[] {
  return Object.entries(metadata ?? {}).map(([key, value]) => `  ${key}: ${String(value)}`);
}
function required(value: string | undefined, name: string): string {
  if (!value) throw new BordoClientError(0, 'validation_error', `${name} é obrigatório`);
  return value;
}
function output(value: unknown, human: string): void {
  if (json) console.log(JSON.stringify(value));
  else console.log(human);
}
const BOOLEAN_FLAGS = new Set([
  '--json',
  '--loose',
  '--unassigned',
  '--include-archived',
  '--reject',
]);
function wordsAfter(command: string): string[] {
  const tokens = positional.slice(positional.indexOf(command) + 1);
  const words: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === undefined) continue;
    if (token.startsWith('--')) {
      if (!BOOLEAN_FLAGS.has(token)) i += 1; // demais opções recebem valor; pula também o valor
      continue;
    }
    words.push(token);
  }
  return words;
}
function textAfter(command: string): string {
  return wordsAfter(command).join(' ').trim();
}

async function resolveProject(client: BordoClient, value: string | undefined): Promise<string> {
  const ref = required(value, '--project');
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref)) return ref;
  const projects = await client.listProjects({ q: ref });
  const exact = projects.find((project) => project.name.toLowerCase() === ref.toLowerCase());
  if (!exact) throw new BordoClientError(404, 'not_found', `Projeto não encontrado: ${ref}`);
  return exact.id;
}

async function run(client: BordoClient): Promise<void> {
  const command = positional[0];
  if (!command) usage();
  if (command === 'capture') {
    const text = required(textAfter('capture'), 'texto');
    const result = await client.capture({
      text,
      kind: option('--kind') as 'auto' | 'task' | 'log' | 'project' | undefined,
      project_hint: option('--project'),
    });
    output(result, result.task ? `✓ Capturado: ${result.task.title}` : '✓ Capturado');
    if (result.status === 'captured_loose' || result.resolution === 'ambiguous_project')
      process.exitCode = 5;
    return;
  }
  if (command === 'search') {
    const result = await client.search(required(textAfter('search'), 'consulta'));
    output(
      result,
      result.results.map((hit) => `${hit.type}: ${hit.title}`).join('\n') || 'Nenhum resultado',
    );
    return;
  }
  if (command === 'now') {
    const result = await client.now();
    output(result, `${result.doing.length} em andamento, ${result.recent_open.length} abertas`);
    return;
  }
  if (command === 'context') {
    const result = await client.context(textAfter('context') || undefined);
    output(result, result.text);
    return;
  }
  if (command === 'graph') {
    const result = await client.graph({ at: option('--at') });
    const c = result.meta.counts;
    const lines = [
      `${c.projects} projetos, ${c.tasks} tarefas, ${c.edges} relações, ${c.constellations} constelações${result.meta.at ? ` (em ${result.meta.at.slice(0, 10)})` : ''}`,
      ...result.constellations.map(
        (k) => `  ${k.state === 'suggested' ? '~' : '*'} ${k.name} (${k.stats.projects} projetos)`,
      ),
    ];
    output(result, lines.join('\n'));
    return;
  }
  if (command === 'relate') {
    // bordo relate <origem> <tipo> <destino>: origem/destino são ids (projeto ou tarefa) ou nomes de projeto
    const [source, type, target] = wordsAfter('relate');
    const ref = async (value: string | undefined, name: string): Promise<string> => {
      const v = required(value, name);
      return /^[0-9a-f]{8}-/i.test(v) ? v : resolveProject(client, v);
    };
    const evidence = options('--evidence');
    const relation = await client.createRelation({
      source_id: await ref(source, 'origem'),
      target_id: await ref(target, 'destino'),
      relation_type: required(type, 'tipo'),
      state: positional.includes('--reject') ? 'rejected' : 'declared',
      metadata: evidence.length ? { evidence } : undefined,
    });
    output(
      relation,
      `${relation.state === 'rejected' ? 'Rejeitada' : 'Declarada'}: ${relation.relation_type} (${relation.id})`,
    );
    return;
  }
  if (command === 'journal') {
    const period = positional[1] ?? 'today';
    const now = new Date();
    const from = journalFrom(period === 'week' ? 'week' : 'today', now);
    const result = await client.journal({ from: from.toISOString(), to: now.toISOString() });
    output(
      result,
      result.map((event) => `${event.type}: ${event.text}`).join('\n') || 'Nenhum evento',
    );
    return;
  }
  if (command === 'project') {
    const action = positional[1];
    if (action === 'list') {
      const result = await client.listProjects({
        status: option('--status'),
        include_archived: positional.includes('--include-archived'),
      });
      output(result, result.map((p) => `${p.name} (${p.status})`).join('\n') || 'Nenhum projeto');
      return;
    }
    if (action === 'show') {
      const ref = required(positional[2], 'id ou nome');
      const result = await client.getProject(
        /^[0-9a-f-]{36}$/i.test(ref) ? ref : await resolveProject(client, ref),
      );
      output(
        result,
        [
          `${result.name} (${result.status})`,
          ...(result.subtitle ? [result.subtitle] : []),
          ...describeMetadata(result.metadata),
        ].join('\n'),
      );
      return;
    }
    if (action === 'add') {
      const result = await client.createProject({
        name: required(textAfter('add'), 'nome'),
        subtitle: option('--subtitle'),
        description: option('--description'),
        category: option('--category'),
        tags: options('--tag').flatMap((value) => value.split(',')),
        metadata: metadataPatch(),
      });
      output(result, `✓ Projeto criado: ${result.name}`);
      return;
    }
    if (action === 'update') {
      const id = await resolveProject(client, positional[2]);
      const name = option('--name');
      const result = await client.updateProject(id, {
        ...(name !== undefined ? { name } : {}),
        ...(option('--subtitle') !== undefined ? { subtitle: option('--subtitle') } : {}),
        ...(option('--description') !== undefined ? { description: option('--description') } : {}),
        ...(option('--category') !== undefined ? { category: option('--category') } : {}),
        ...(options('--tag').length > 0
          ? { tags: options('--tag').flatMap((value) => value.split(',')) }
          : {}),
        ...(metadataPatch() ? { metadata: metadataPatch() } : {}),
        ...(option('--status') !== undefined
          ? { status: option('--status') as 'active' | 'paused' | 'completed' }
          : {}),
      });
      output(result, `✓ Projeto atualizado: ${result.name} (${result.status})`);
      return;
    }
    if (action === 'archive' || action === 'unarchive' || action === 'delete') {
      const id = await resolveProject(client, positional[2]);
      const result =
        action === 'archive'
          ? await client.archiveProject(id)
          : action === 'unarchive'
            ? await client.unarchiveProject(id)
            : await client.deleteProject(id);
      const verb = { archive: 'arquivado', unarchive: 'desarquivado', delete: 'removido' }[action];
      output(result, `✓ Projeto ${verb}: ${result.name}`);
      return;
    }
    usage();
  }
  if (command === 'task') {
    const action = positional[1];
    if (action === 'list') {
      const result = await client.listTasks({
        project_id: option('--project')
          ? await resolveProject(client, option('--project'))
          : undefined,
        status: option('--status'),
        unassigned: positional.includes('--loose') || positional.includes('--unassigned'),
        include_archived: positional.includes('--include-archived'),
      });
      output(
        result,
        result
          .map((t) => `${t.id} ${t.status} ${t.title}${t.due_date ? ` (até ${t.due_date})` : ''}`)
          .join('\n') || 'Nenhuma tarefa',
      );
      return;
    }
    if (action === 'show') {
      const result = await client.getTask(required(positional[2], 'id'));
      output(
        result,
        [
          `${result.status}: ${result.title}`,
          ...(result.due_date ? [`  prazo: ${result.due_date}`] : []),
          ...describeMetadata(result.metadata),
        ].join('\n'),
      );
      return;
    }
    if (action === 'add') {
      const result = await client.createTask({
        title: required(textAfter('add'), 'título'),
        description: option('--description'),
        project_id: option('--project')
          ? await resolveProject(client, option('--project'))
          : undefined,
        due_date: dueOption(),
        metadata: metadataPatch(),
      });
      output(result, `✓ Tarefa criada: ${result.title}`);
      return;
    }
    if (action === 'update') {
      const id = required(positional[2], 'id');
      const title = option('--title');
      const description = option('--description');
      const status = option('--status') as 'open' | 'doing' | 'completed' | undefined;
      const due = dueOption();
      const metadata = metadataPatch();
      const result = await client.updateTask(id, {
        ...(title !== undefined ? { title } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(due !== undefined ? { due_date: due } : {}),
        ...(metadata ? { metadata } : {}),
      });
      output(result, `✓ Tarefa atualizada: ${result.title} (${result.status})`);
      return;
    }
    if (action === 'move') {
      const id = required(positional[2], 'id');
      const project = positional.includes('--loose')
        ? null
        : await resolveProject(client, option('--project'));
      const result = await client.updateTask(id, { project_id: project });
      output(result, `✓ Tarefa movida: ${result.title}`);
      return;
    }
    if (action === 'done') {
      const result = await client.completeTask(required(positional[2], 'id'));
      output(result, `✓ Concluída: ${result.title}`);
      return;
    }
    if (action === 'archive' || action === 'unarchive' || action === 'delete') {
      const id = required(positional[2], 'id');
      const result =
        action === 'archive'
          ? await client.archiveTask(id)
          : action === 'unarchive'
            ? await client.unarchiveTask(id)
            : await client.deleteTask(id);
      const verb = { archive: 'arquivada', unarchive: 'desarquivada', delete: 'removida' }[action];
      output(result, `✓ Tarefa ${verb}: ${result.title}`);
      return;
    }
    usage();
  }
  usage();
}

/** `bordo token`: copia o `BORDO_TOKEN` (o mesmo que o CLI usa) para a área de transferência. */
function copyToken(): void {
  const token = process.env.BORDO_TOKEN?.trim();
  if (!token) throw new BordoClientError(0, 'config_error', 'BORDO_TOKEN não está definido');
  if (positional.includes('--print')) {
    console.log(token);
    return;
  }
  const tools = [['pbcopy'], ['wl-copy'], ['xclip', '-selection', 'clipboard']] as const;
  for (const [cmd, ...cmdArgs] of tools) {
    const result = spawnSync(cmd, cmdArgs, { input: token });
    if (!result.error && result.status === 0) {
      console.error('✓ Token copiado para a área de transferência');
      return;
    }
  }
  throw new BordoClientError(
    0,
    'generic_error',
    'Sem pbcopy/wl-copy/xclip; use `bordo token --print`',
  );
}

try {
  if (positional[0] === 'token') copyToken();
  else if (positional[0] === 'knowledge') await knowledge(positional.slice(1), json);
  else await run(createClientFromEnv());
} catch (error) {
  const err =
    error instanceof BordoClientError
      ? error
      : new BordoClientError(
          0,
          'generic_error',
          error instanceof Error ? error.message : String(error),
        );
  if (json)
    console.log(
      JSON.stringify({ error: { code: err.code, message: err.message, details: err.details } }),
    );
  else console.error(`Erro: ${err.message}`);
  const code =
    err.code === 'validation_error'
      ? 2
      : err.code === 'unauthorized' || err.code === 'config_error'
        ? 3
        : err.code === 'not_found'
          ? 4
          : err.code === 'ambiguous_project'
            ? 5
            : 1;
  process.exit(code);
}
