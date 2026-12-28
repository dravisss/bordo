import { invokeNative, isNativeHost } from '../../bridge/client';
import { useBordoStore } from '../../store/useBordoStore';

type Args = Record<string, unknown>;
type Receipt = {
  error?: string;
  path: string;
  baseHash: string;
  beforePassed: boolean;
  afterPassed?: boolean;
  candidateHash?: string;
  line?: number;
  commit?: string;
  isolation?: string;
  cleaned?: boolean;
  files?: string[];
};
const hash = /^[a-f0-9]{64}$/;
const invalid = 'A verificação local não foi confirmada. O original e a tarefa não foram alterados.';

export async function executeIsolatedChange({ op, args }: { op: string; args: Args }): Promise<string> {
  if (op !== 'reproduce' && op !== 'verifyChange') throw Error('Operação de teste desconhecida.');
  const { dataset } = useBordoStore.getState();
  const p = dataset.projects.find((x) => x.id === args.projectId);
  if (!p || p.private || p.status === 'archived' || !p.root.startsWith('/'))
    throw Error('Selecione um projeto local autorizado.');
  if (args.taskId != null && !dataset.tasks.some((t) => t.id === args.taskId && t.projectId === p.id))
    throw Error('A tarefa não pertence ao projeto selecionado.');
  if (!isNativeHost()) throw Error('Esta verificação exige o aplicativo do Mac.');
  if (
    op === 'verifyChange' &&
    (typeof args.before !== 'string' ||
      typeof args.after !== 'string' ||
      typeof args.baseHash !== 'string' ||
      !hash.test(args.baseHash))
  )
    throw Error('Inclua o trecho original, o substituto e o baseHash retornado na reprodução.');

  const response = await invokeNative<{ ok: boolean; result?: Receipt; error?: string }>(
    'bordoApi',
    { action: op, input: args },
    23000,
  );
  const r = response?.result;
  if (!response?.ok || !r || r.error) throw Error(r?.error || response?.error || invalid);
  if (r.path !== args.path || !hash.test(r.baseHash) || typeof r.beforePassed !== 'boolean')
    throw Error(invalid);
  const tree = args.worktree === true;
  if (tree && (r.isolation !== 'worktree' || !r.commit || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(r.commit)))
    throw Error(invalid);
  if (tree && op === 'verifyChange' && (!r.cleaned || r.files?.length !== 1 || r.files[0] !== r.path))
    throw Error('O Git não confirmou a limpeza ou a lista de arquivos. Confira o Ambiente antes de repetir.');
  const before = r.beforePassed ? 'O critério já passa no original.' : 'O critério falhou no original.';
  const origin = [p.name, r.path, args.taskId, tree && 'Git ' + r.commit?.slice(0, 10)]
    .filter(Boolean)
    .join(' · ');
  if (op === 'reproduce') return [origin, before, 'baseHash ' + r.baseHash, 'Leitura sem edição.'].join('\n');
  if (
    r.baseHash !== args.baseHash ||
    r.beforePassed ||
    typeof r.afterPassed !== 'boolean' ||
    !r.candidateHash ||
    !hash.test(r.candidateHash) ||
    !r.line ||
    !Number.isInteger(r.line)
  )
    throw Error(invalid);
  const excerpt = (prefix: string, value: unknown) =>
    String(value)
      .split('\n')
      .map((s) => prefix + s)
      .join('\n');
  const receipt = [
    origin,
    before,
    r.afterPassed
      ? 'O critério passou na cópia. Revise o trecho antes de decidir.'
      : 'O critério continuou falhando na cópia. A correção precisa de revisão.',
    tree
      ? 'Worktree temporária removida e conferida no Git. Nenhuma mudança aplicada ao original e nenhuma tarefa concluída.'
      : 'A cópia foi descartada. Nenhuma mudança aplicada e nenhuma tarefa concluída.',
    'baseHash ' + r.baseHash,
    'Cópia ' + r.candidateHash,
    'Substituição na linha ' + r.line,
    excerpt('− ', args.before),
    excerpt('+ ', args.after),
  ].join('\n');
  if (!r.afterPassed) throw Error(receipt);
  return receipt;
}
