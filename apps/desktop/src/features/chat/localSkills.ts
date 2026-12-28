import type { BordoDataset } from '@bordo/domain';
import { invokeNative } from '../../bridge/client';

type Args = Record<string, unknown>;
type Citation = { title: string; uid: string; date: string };
type Group = {
  sequence: string;
  mentions: number;
  status: string;
  examples: Citation[];
  exceptions: Citation[];
};
type Report = { total: number; method: string; groups: Group[] };
type Created = { path: string; id: string; checks: { check: string; terms: string[] }[] };

export function skillDestination(data: BordoDataset, args: Args) {
  const p = data.projects.find((item) => item.id === args.projectId && !item.private);
  const slug = args.name;
  if (
    !p?.root.startsWith('/') ||
    typeof slug !== 'string' ||
    !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(slug) ||
    slug.startsWith('ao-') ||
    slug.length > 64
  )
    return '';
  return p.root + '/.agents/skills/' + slug + '/SKILL.md';
}

async function invoke<T>(action: string, input: Args) {
  const res = await invokeNative<{ ok: boolean; result: T; error?: string }>(
    'bordoApi',
    { action, input },
    30000,
  );
  if (!res?.ok || !res.result) throw Error(res?.error || 'O Mac não confirmou o resultado da operação.');
  return res.result;
}
export async function executeLocalSkill({ op, args }: { op: string; args: Args }, data: BordoDataset) {
  const p = data.projects.find((item) => item.id === args.projectId && !item.private);
  if (!p) throw Error('Escolha um projeto autorizado.');
  if (op === 'skillPatterns') {
    const report = await invoke<Report>(op, { projectId: p.id });
    const titles = (rows: Citation[]) => rows.map((r) => r.title + ' (' + r.date + ')').join(' · ');
    if (!report.groups.length)
      return 'Nenhuma sequência identificada nas ' + report.total + ' sessões consultadas.';
    return [
      report.method,
      ...report.groups.map(
        (g) =>
          g.sequence +
          ' · ' +
          g.mentions +
          '/' +
          report.total +
          ' · ' +
          g.status +
          '\nExemplos · ' +
          titles(g.examples) +
          (g.exceptions.length ? '\nExceções · ' + titles(g.exceptions) : ''),
      ),
    ].join('\n\n');
  }
  const path = skillDestination(data, args);
  if (op !== 'createLocalSkill' || !path) throw Error('Confira o nome e a pasta de destino da skill.');
  const uids = args.sessionUids;
  if (
    !Array.isArray(uids) ||
    !uids.length ||
    uids.some((uid) => !data.sessions.some((s) => s.projectId === p.id && s.uid === uid))
  )
    throw Error('Use somente sessões de origem deste projeto.');
  const result = await invoke<Created>(op, { ...args, root: p.root });
  if (result.path !== path || !result.id || !result.checks?.length)
    throw Error('Não foi possível confirmar o arquivo local e o ensaio.');
  return [
    'Skill local confirmada · ' + result.path,
    'Ensaio textual, sem executar comandos',
    ...result.checks.map(
      (x) =>
        x.check +
        ' · ' +
        (x.terms.length
          ? 'termos encontrados no exemplo — ' + x.terms.join(', ')
          : 'sem correspondência no exemplo'),
    ),
  ].join('\n');
}
