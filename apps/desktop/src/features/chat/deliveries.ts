import type { BordoDataset, DeliverableItem } from '@bordo/domain';
import { invokeNative } from '../../bridge/client';
import { useBordoStore } from '../../store/useBordoStore';

export type IndexedDelivery = DeliverableItem & {
  contentId?: string;
  approvedAt?: string;
  approvalSource?: string;
  savedCollection?: string;
  legacyApproval?: boolean;
  origins?: string[];
  changeStamp?: string;
};
type Args = Record<string, unknown>;
type Response = { items: IndexedDelivery[]; comparison?: string };
export async function executeDeliveryAction(
  { op, args }: { op: string; args: Args },
  data: BordoDataset,
  scope: string[],
) {
  const ids: unknown[] =
    op === 'groupDeliveries' && Array.isArray(args.deliveryIds)
      ? args.deliveryIds
      : op === 'compareDeliveries'
        ? [args.deliveryId, args.otherId]
        : [args.deliveryId];
  if (
    !['approve', 'favorite', 'inspectDelivery', 'groupDeliveries', 'compareDeliveries'].includes(op) ||
    !ids.length ||
    ids.length > 45 ||
    new Set(ids).size !== ids.length
  )
    throw Error('Escolha versões distintas da biblioteca.');
  const selected = ids.map((id) => {
    const row = data.deliverables.find((d) => d.id === id) as IndexedDelivery | undefined;
    if (
      !row ||
      !data.projects.some(
        (p) => p.id === row.projectId && !p.private && (!scope.length || scope.includes(p.id)),
      )
    )
      throw Error('Entrega indisponível neste escopo.');
    return row;
  });
  const response = await invokeNative<{ ok: boolean; error?: string; result: Response }>(
    'bordoApi',
    { action: op, input: { ...args, expectedChanges: selected.map((d) => d.changeStamp ?? null) } },
    45000,
  );
  if (!response?.ok || response.result?.items?.length !== ids.length)
    throw Error(response?.error || 'Não foi possível confirmar os arquivos no Mac.');
  const rows = response.result.items;
  for (const [i, row] of rows.entries()) {
    if (row.id !== selected[i]?.id || row.path !== selected[i]?.path || !row.contentId)
      throw Error('A versão da entrega mudou. Atualize a biblioteca.');
    if (
      (op === 'approve' && row.approved !== args.value) ||
      (op === 'favorite' && row.favorite !== args.value) ||
      (op === 'groupDeliveries' && row.savedCollection !== String(args.collection).trim())
    )
      throw Error('A biblioteca não confirmou a alteração.');
  }
  const [first, second] = rows;
  if (!first) throw Error('Entrega não encontrada.');
  const evidence = (d: IndexedDelivery) =>
    [
      d.path + ' · ' + d.updatedAt + ' · SHA-256 ' + d.contentId?.slice(0, 16),
      d.approved && d.approvedAt
        ? 'Aprovação registrada no Bordo em ' + d.approvedAt
        : 'Sem aprovação comprovada para este conteúdo.',
      ...(d.origins?.length
        ? ['Referências nas sessões · ' + d.origins.join(', ')]
        : ['Origem sem referência de sessão.']),
    ].join('\n');
  if (op === 'compareDeliveries' && second && response.result.comparison) {
    const store = useBordoStore.getState();
    useBordoStore.setState({
      deliveryComparison: { first: first.id, second: second.id, report: response.result.comparison },
    });
    store.navigate('deliverables');
    store.setAssistantOpen(false);
    return 'A · ' + evidence(first) + '\nB · ' + evidence(second) + '\n' + response.result.comparison;
  }
  if (op === 'inspectDelivery') return evidence(first);
  if (op !== 'groupDeliveries' && op !== 'approve' && op !== 'favorite')
    throw Error('Comparação indisponível.');
  useBordoStore.setState((s) => ({
    dataset: {
      ...s.dataset,
      deliverables: s.dataset.deliverables.map(
        (d) => rows.find((r) => r.id === d.id && r.path === d.path) ?? d,
      ),
    },
  }));
  if (op === 'groupDeliveries')
    return rows.length + ' arquivos na coleção ' + first.savedCollection + '. Originais preservados.';
  if (op === 'favorite') return (first.favorite ? 'Favorita · ' : 'Removida das favoritas · ') + first.path;
  return evidence(first);
}
