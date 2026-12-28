import { BordoClientError } from '@bordo/client';
import {
  knowledgeSchema,
  operations,
  readKnowledge,
  operationFor,
  parseAllowlist,
  isWrite,
} from '@bordo/client/local-knowledge';

export function knowledgeHelp() {
  return [
    'bordo knowledge <operação> --project ID [--query texto] [--json]',
    'Consulta local no Mac. Use o ID do índice do Bordo. Repita --project para comparar.',
    'resolve --path DIR e health aceitam o escopo local sem --project.',
    'Para gravações, defina BORDO_KNOWLEDGE_PROJECTS e BORDO_KNOWLEDGE_WRITE=1 e informe --agent e --key.',
    'Datas com fuso em --valid-at e --known-at. Paginação com --limit e --cursor.',
    ...operations.map(([alias, , description]) => '  ' + alias.padEnd(16) + description),
    'Filtros: ' +
      Object.keys(knowledgeSchema.properties)
        .filter(
          (key) => !['projects', 'query', 'limit', 'cursor', 'valid_at', 'known_at'].includes(key),
        )
        .map((key) => '--' + (key === 'agents' ? 'agent' : key.replaceAll('_', '-')))
        .join(' '),
  ].join('\n');
}

export function parseKnowledge(argv: string[]) {
  const [command, ...parts] = argv;
  const op = operationFor(command ?? '');
  if (!op) throw new BordoClientError(0, 'validation_error', 'Use bordo knowledge --help.');
  const args: Record<string, unknown> = Object.create(null);
  const schema: Record<string, { type: string }> = knowledgeSchema.properties;
  for (let i = 0; i < parts.length; i += 2) {
    const flag = parts[i];
    const value = parts[i + 1];
    if (!flag?.startsWith('--') || !value || value.startsWith('--')) {
      throw new BordoClientError(0, 'validation_error', 'Cada opção exige um valor.');
    }
    const key =
      flag === '--project'
        ? 'projects'
        : flag === '--agent' && !isWrite(op)
          ? 'agents'
          : flag.slice(2).replaceAll('-', '_');
    if (!Object.hasOwn(schema, key))
      throw new BordoClientError(
        0,
        'validation_error',
        'Opção inválida. Use bordo knowledge --help.',
      );
    if (schema[key]?.type === 'array') {
      const current = (args[key] ??= []) as string[];
      current.push(value);
    } else {
      if (Object.hasOwn(args, key))
        throw new BordoClientError(0, 'validation_error', 'Opção repetida.');
      if (schema[key]?.type === 'integer') args[key] = /^\d+$/.test(value) ? Number(value) : NaN;
      else if (schema[key]?.type === 'boolean')
        args[key] = value === 'true' ? true : value === 'false' ? false : value;
      else args[key] = value;
    }
  }
  return { operation: op, args };
}

export async function knowledge(argv: string[], json: boolean) {
  if (!argv.length || argv[0] === '--help') {
    const help = knowledgeHelp();
    console.log(json ? JSON.stringify({ help }) : help);
    return;
  }
  const { operation, args } = parseKnowledge(argv);
  const scope = process.env.BORDO_KNOWLEDGE_PROJECTS;
  if (isWrite(operation) && (!scope || process.env.BORDO_KNOWLEDGE_WRITE !== '1'))
    throw new BordoClientError(0, 'unauthorized', 'Escrita local não habilitada.');
  const result = await readKnowledge(
    operation,
    args,
    scope === undefined ? undefined : parseAllowlist(scope),
  );
  if (json) console.log(JSON.stringify(result));
  else {
    const lines = [String(result.answer)];
    for (const field of [
      'facts',
      'records',
      'items',
      'evidence',
      'revision',
      'coverage',
      'gaps',
      'next_cursor',
    ]) {
      const value = result[field];
      if (value != null && (!Array.isArray(value) || value.length))
        lines.push(field + ' · ' + JSON.stringify(value));
    }
    // Remove terminal controls from retrieved text. Keep line breaks.
    // eslint-disable-next-line no-control-regex
    console.log(lines.join('\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, ''));
  }
}
