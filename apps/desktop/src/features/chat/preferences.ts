import { sessionMatches } from '../core/sessionFilter';
import { fold } from '../core/LibraryTools';
import {
  economy,
  type AppPreferences,
  type EffortLevel,
  harnesses,
  type HarnessId,
  type Project,
} from '@bordo/domain';
import { invokeNative, loadRealDataset, type SidebarConfig } from '../../bridge/client';
import { planLayout, sameValue, section } from './layout';
import { useBordoStore, saveLocalSidebar } from '../../store/useBordoStore';
type Rule = { text: string; updatedAt: string };
type State = {
  sidebarConfig?: SidebarConfig;
  density?: AppPreferences['density'];
  models?: Partial<AppPreferences['models']>;
  efforts?: Partial<AppPreferences['effort']>;
  projectRules?: Record<string, Rule>;
  previousSidebar?: SidebarConfig;
  defaultAgent?: HarnessId;
};
type Args = Record<string, unknown>;
const get = useBordoStore.getState;
export async function preference(op: string, a: Args) {
  const s = get();
  if (op === 'shortcut') {
    const key = String(a.key ?? '').toUpperCase();
    if (key !== 'B' && key !== 'J' && key !== 'K' && key !== 'O') throw Error('Escolha B, J, K ou O.');
    const registered = await invokeNative<{ key: string }>('shortcut', { key });
    const actual = await invokeNative<{ key: string }>('shortcut');
    if (registered?.key !== key || actual?.key !== key)
      throw Error('Atalho indisponível. O macOS não confirmou a combinação.');
    get().updatePreferences({ shortcutKey: key });
    return 'Atalho global confirmado · ⌃⌥' + key;
  }
  const data = (await loadRealDataset()) as (State & typeof s.dataset) | null;
  if (!data) throw Error('Não consegui conferir o estado salvo.');
  async function save(patch: State) {
    const expected = Object.fromEntries(Object.keys(patch).map((k) => [k, data?.[k as keyof State] ?? null]));
    const ok = await invokeNative<{ ok?: boolean; conflict?: boolean }>('saveState', { patch, expected });
    if (ok?.conflict)
      throw Error('As preferências mudaram em outra janela. Confira o estado atual antes de repetir.');
    const saved = (await loadRealDataset()) as State | null;
    if (
      !ok?.ok ||
      !saved ||
      Object.keys(patch).some((k) => !sameValue(saved[k as keyof State], patch[k as keyof State]))
    )
      throw Error('Gravação sem confirmação. Consulte as preferências antes de repetir.');
  }
  if (op === 'model') {
    const h = harnesses.find((x) => x === a.agent);
    if (!h || typeof a.model !== 'string' || !economy[h].includes(a.model))
      throw Error('Escolha um modelo econômico disponível para esse agente.');
    const level = a.effort as EffortLevel | undefined;
    if (level !== undefined && (h !== 'Codex' || !['low', 'medium', 'high'].includes(level)))
      throw Error('O esforço configurável está disponível para o Codex.');
    if (
      (data.models?.[h] && data.models[h] !== s.preferences.models[h]) ||
      (level && data.efforts?.[h] && data.efforts[h] !== s.preferences.effort[h])
    )
      throw Error('O modelo mudou. Confira as preferências.');
    await save({
      models: { ...data.models, [h]: a.model },
      ...(level ? { efforts: { ...data.efforts, [h]: level } } : {}),
    });
    const model = a.model;
    useBordoStore.setState((current) => ({
      preferences: {
        ...current.preferences,
        models: { ...current.preferences.models, [h]: model },
        effort: level ? { ...current.preferences.effort, [h]: level } : current.preferences.effort,
      },
    }));
    return [h, model, level, 'Preferência salva para os próximos envios.'].filter(Boolean).join(' · ');
  }
  if (op === 'density') {
    if (a.value !== 'comfortable' && a.value !== 'compact') throw Error('Densidade desconhecida.');
    await save({ density: a.value });
    useBordoStore.setState({ preferences: { ...get().preferences, density: a.value } });
    return a.value === 'compact' ? 'Linhas compactas.' : 'Linhas ampliadas.';
  }
  if (op === 'defaultAgent') {
    const agent = harnesses.find((h) => h === a.agent);
    if (!agent) throw Error('Agente indisponível.');
    await save({ defaultAgent: agent });
    useBordoStore.setState({ defaultAgent: agent });
    return 'Novas conversas usarão ' + agent + '. As conversas em andamento foram preservadas.';
  }
  if (op === 'diagnose') {
    const name = harnesses.find((x) => x === a.agent);
    if (!name) throw Error('Indique um cliente.');
    const disk = await invokeNative<{
      result?: {
        records: number;
        sources: number;
        unreadable: number;
        checkedAt: string;
        desktopLinks?: number;
      };
    }>('bordoApi', { action: 'clientInventory', input: { agent: name } }).catch(() => null);
    await s.refreshClientHealth();
    const {
      preferences: { connectors: h },
      sessionFilter: f = {tool:'',origin:'',period:'',project:'',allowed:undefined},
      sessionSearch: q = '',
    } = get();
    const info = disk?.result;
    const rows = data.sessions.filter(
      (r) => r.tool === name && !data.projects.some((p) => p.id === r.projectId && p.private),
    );
    const visible = rows.filter((r) =>
      sessionMatches(r, f, fold(q.trim()), Date.parse(data.generatedAt) || Date.now()),
    ).length;
    const filters = [
      f.tool && 'cliente',
      f.project && 'projeto',
      f.origin && 'origem',
      f.period && 'período',
      f.allowed && 'seleção',
      q.trim() && 'busca',
    ].filter(Boolean);
    return [
      name + ' · ' + rows.length + ' sessões no índice de ' + data.generatedAt,
      rows.filter((r) => r.originKind === 'desktop').length + ' do desktop',
      name === 'Claude' ? 'Login da CLI: ' + (h.claudeLoggedIn ?? 'desconhecido') : '',
      name === 'Antigravity'
        ? 'Acessibilidade: ' + (h.accessibilityGranted ? 'autorizada' : 'não confirmada')
        : '',
      info?.sources
        ? 'Disco · ' +
          info.records +
          ' registros brutos em ' +
          info.sources +
          ' fonte(s) do usuário' +
          (info.desktopLinks !== undefined ? ' · ' + info.desktopLinks + ' vínculos de perfis desktop' : '')
        : 'Sem fonte local confirmada.',
      info?.unreadable ? 'Leitura parcial. Há fontes inacessíveis.' : '',
      info ? 'Conferido em ' + new Date(info.checkedAt).toLocaleString('pt-BR') : '',
      'Sessões · ' + visible + ' após filtros' + (filters.length ? ' (' + filters.join(', ') + ')' : '.'),
      rows.length && !visible
        ? 'Os filtros ocultam as sessões. Limpe os filtros em Sessões.'
        : !rows.length && info?.records
          ? 'Há registros no disco. Confira o perfil ativo e a atualização do índice.'
          : '',
      'Contagens brutas podem incluir arquivos privados, arquivados e duplicados. Diferenças não comprovam perda de dados.',
    ]
      .filter(Boolean)
      .join('\n');
  }
  if (op === 'remember' || op === 'forget') {
    const project = data.projects.find((x: Project) => x.id === a.projectId && !x.private);
    if (!project) throw Error('Projeto não autorizado.');
    const rules = { ...data.projectRules };
    if (op === 'remember') {
      if (
        typeof a.text !== 'string' ||
        !a.text.trim() ||
        a.text.length > 800 ||
        /senha|secret|bearer |token[:=]|api.key|sk-/i.test(a.text)
      )
        throw Error('Guarde uma preferência curta, sem segredos.');
      rules[project.id] = { text: a.text, updatedAt: new Date().toISOString() };
    } else delete rules[project.id];
    await save({ projectRules: rules });
    const updated = await loadRealDataset();
    if (updated) get().applyNativeDataset(updated);
    return (
      project.name +
      ' · ' +
      (op === 'remember'
        ? 'Preferência registrada em Memória.'
        : 'Preferência local esquecida. As conversas e arquivos originais foram preservados.')
    );
  }
  if (op === 'sidebarRestore' || op === 'sidebar') {
    if (
      get().sidebarConfig !== s.sidebarConfig ||
      (data.sidebarConfig && !sameValue(data.sidebarConfig, s.sidebarConfig))
    )
      throw Error('A barra mudou. Confira a organização atual antes de repetir.');
    const plan = op === 'sidebar' ? planLayout(s.sidebarConfig, a) : null;
    const cfg = plan?.next ?? data.previousSidebar;
    if (!cfg) throw Error('Nenhuma organização anterior registrada pelo Assistente.');
    if (sameValue(cfg, s.sidebarConfig))
      return 'A navegação já está assim. A restauração anterior foi preservada.';
    await save({ previousSidebar: s.sidebarConfig, sidebarConfig: cfg });
    if (get().sidebarConfig !== s.sidebarConfig)
      throw Error('A barra foi alterada durante a gravação. Confira a organização atual.');
    saveLocalSidebar(cfg);
    useBordoStore.setState({ sidebarConfig: cfg, leftOpen: cfg.leftOpen, rightOpen: cfg.rightOpen });
    return plan
      ? plan.summary + '\nOrganização salva. Peça para restaurar a anterior quando quiser.'
      : 'Ordem anterior restaurada · ' + cfg.groupOrder.map(section).join(' → ') + '. Rascunhos preservados.';
  }
  throw Error('Preferência indisponível.');
}
