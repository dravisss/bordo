/** Mudar um projeto de território. A escolha fica no Bordo; nenhuma tag existente é apagada. */
import type { Vila } from './dados';

export type PedidoAtlas = (action: string, input: Record<string, unknown>, id?: string) => Promise<unknown>;
/** Guarda o território de um projeto; `null` devolve à regra automática. */
export type GuardaTerritorio = (projectId: string, territorio: string | null) => Promise<void>;

export interface Mudanca {
  projeto: string;
  nome: string;
  de: string;
  /** Nome do território de origem, que pode deixar de existir com a saída. */
  deNome?: string;
  para: string;
  /** Escolha que valia antes; `null` era a regra automática. */
  escolhaAnterior: string | null;
  ficha?: { apiId: string; antes: Record<string, unknown> };
}

/** O que registrar na ficha para ela concordar com o território novo. Só acrescenta tag. */
export function camposDaFicha(
  vila: Pick<Vila, 'apiId' | 'tags' | 'categoria'>,
  para: string,
): { novo: Record<string, unknown>; antes: Record<string, unknown> } | null {
  if (!vila.apiId || para.startsWith('~')) return null;
  if (para.startsWith('cat:')) {
    const category = para.slice(4);
    return category === vila.categoria ? null : { novo: { category }, antes: { category: vila.categoria } };
  }
  if (vila.tags.some((t) => t.toLowerCase() === para.toLowerCase())) return null;
  return { novo: { tags: [...vila.tags, para] }, antes: { tags: vila.tags } };
}

export async function mudaTerritorio(
  vila: Vila,
  para: string,
  escolhaAnterior: string | null,
  guarda: GuardaTerritorio,
  pedido?: PedidoAtlas,
): Promise<Mudanca> {
  const campos = pedido ? camposDaFicha(vila, para) : null;
  const ficha = campos && { apiId: vila.apiId!, antes: campos.antes };
  if (campos) await pedido!('updateProject', campos.novo, vila.apiId);
  try {
    await guarda(vila.id, para);
  } catch (erro) {
    // ficha e escolha andam juntas: se uma falha, a outra volta
    if (ficha) await pedido!('updateProject', ficha.antes, ficha.apiId).catch(() => {});
    throw erro;
  }
  return {
    projeto: vila.id,
    nome: vila.nome,
    de: vila.regiao,
    para,
    escolhaAnterior,
    ...(ficha ? { ficha } : {}),
  };
}

export async function desfazMudanca(
  m: Mudanca,
  guarda: GuardaTerritorio,
  pedido?: PedidoAtlas,
): Promise<void> {
  if (m.ficha && pedido) await pedido('updateProject', m.ficha.antes, m.ficha.apiId);
  await guarda(m.projeto, m.escolhaAnterior);
}
