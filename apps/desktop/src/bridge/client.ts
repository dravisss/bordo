import type {
  BordoDataset,
  Access,
  ToolCallTrace,
  AppPreferences,
  ChatMessage,
  ChatRoom,
  EffortLevel,
  GenUISpec,
  HarnessId,
  Project,
  SessionRecord,
} from '@bordo/domain';
import { extractAgentGenUI } from './genuiParser';

type StreamPacket = { delta?: string; toolCall?: { id: string; name: string } };

declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        bordo?: {
          postMessage: (msg: unknown) => void;
        };
      };
    };
    __bordoNativeResolve?: (token: string, payload: unknown) => void;
    __bordoStreamEvent?: (token: string, packet: StreamPacket) => void;
    __bordoDatasetUpdated?: (payload: { ok?: boolean; data?: RealDatasetPayload }) => void;
    __bordoNotify?: (msg: string) => void;
    __bordoDataset?: BordoDataset;
  }
}

export interface SidebarConfig {
  groupOrder: string[];
  itemOrder: Record<string, string[]>;
  collapsed: Record<string, boolean>;
  leftWidth: number;
  rightWidth: number;
  leftOpen: boolean;
  rightOpen: boolean;
}

export interface RealDatasetPayload extends BordoDataset {
  rooms?: ChatRoom[];
  assistantRoom?: ChatRoom;
  defaultAgent?:HarnessId;
  models?: Partial<AppPreferences['models']>;
  efforts?: Partial<AppPreferences['effort']>;
  drafts?: Record<string, string>;
  /** Tema escolhido por território e território escolhido por projeto. */
  atlasThemes?: Record<string, string>;
  atlasTerritories?: Record<string, string>;
  sidebarConfig?: SidebarConfig;
  density?: AppPreferences['density'];
  apiOnline?: boolean;
}

const pending = new Map<string, (payload: unknown) => void>();
const streamListeners = new Map<string, (packet: StreamPacket) => void>();

if (typeof window !== 'undefined') {
  window.__bordoNativeResolve = (token, payload) => {
    streamListeners.delete(token);
    const fn = pending.get(token);
    if (fn) {
      pending.delete(token);
      fn(payload);
    }
  };
  window.__bordoStreamEvent = (token, packet) => {
    streamListeners.get(token)?.(packet);
  };
}

export function isNativeHost(): boolean {
  return typeof window !== 'undefined' && Boolean(window.webkit?.messageHandlers?.bordo);
}

export function invokeNative<T = unknown>(
  op: string,
  payload: Record<string, unknown> = {},
  timeoutMs = 30_000,
): Promise<T | null> {
  if (!isNativeHost()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const token = `req-${crypto.randomUUID()}`;
    pending.set(token, (res) => resolve(res as T));
    window.webkit!.messageHandlers!.bordo!.postMessage({ op, token, ...payload });
    window.setTimeout(() => {
      if (pending.has(token)) {
        pending.delete(token);
        streamListeners.delete(token);
        resolve(null);
      }
    }, timeoutMs);
  });
}

export function invokeNativeStream<T = unknown>(
  op: string,
  payload: Record<string, unknown>,
  onPacket: (packet: StreamPacket) => void,
  signal?: AbortSignal,
  timeoutMs = 190_000,
): Promise<T | null> {
  if (!isNativeHost()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const token = `turn-${crypto.randomUUID()}`;
    if (signal?.aborted) return resolve(null);
    const cancel = () => {
      window.webkit!.messageHandlers!.bordo!.postMessage({ op: 'cancelTurn', token, target: token });
      window.__bordoNativeResolve?.(token, null);
    };
    const timer = window.setTimeout(cancel, timeoutMs);
    signal?.addEventListener('abort', cancel, { once: true });
    streamListeners.set(token, onPacket);
    pending.set(token, (res) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      resolve(res as T);
    });
    window.webkit!.messageHandlers!.bordo!.postMessage({ op, token, ...payload });
  });
}

export async function loadRealDataset(): Promise<RealDatasetPayload | null> {
  const res = await invokeNative<{ ok?: boolean; data?: RealDatasetPayload }>('loadDataset');
  return res?.ok && res.data ? res.data : null;
}

export function refreshMacIndex(): Promise<{ ok?: boolean } | null> {
  return invokeNative<{ ok?: boolean }>('refreshIndex', {}, 65_000);
}

export function desktopRestriction(s: SessionRecord) {
  if(s.tool==='Pi')return s.originKind==='desktop' ? 'Pi Roam · leitura local no Bordo' : 'Pi CLI · leitura local no Bordo'
  if(s.tool==='Antigravity' && s.originKind!=='desktop')return 'Esta conversa da CLI não aparece no Antigravity Desktop.'
  if(s.tool==='Claude' && s.archived && s.desktopId)return 'Desarquive a conversa no Claude para abri-la no Desktop.'
  return ''
}
export type OriginReceipt = { confirmed:boolean; message:string; pending?:boolean; at:number };
const origins = new Map<string,OriginReceipt>();
const originListeners = new Set<()=>void>();
export function observeOrigins(fn:()=>void) {
  originListeners.add(fn);
  return ()=>{originListeners.delete(fn);};
}
export function lastOrigin(tool:string,id:string){return origins.get(tool+':'+id);}
export async function openOriginThread(tool: string, id: string, desktopId?: string): Promise<OriginReceipt> {
  const key=tool+':'+id;
  const publish=(confirmed:boolean,message:string,pending=false)=>{
    const receipt={confirmed,message,pending,at:Date.now()};
    origins.set(key,receipt);
    originListeners.forEach(fn=>fn());
    return receipt;
  };
  if (!isNativeHost()) return publish(false,'Abra o aplicativo do Bordo no Mac para localizar esta conversa.');
  if(lastOrigin(tool,id)?.pending)return {confirmed:false,message:'A busca já está em andamento.',at:Date.now()};
  publish(false,'Localizando a conversa no '+tool+'…',true);
  try {
    const response=await invokeNative<{tool:string;id:string;confirmed:boolean;message:string}>(
      'openOrigin',{tool,id,desktopId:desktopId??''},55000);
    if(!response || response.tool!==tool || response.id!==id || typeof response.message!=='string' || !response.message.trim())
      return publish(false,'Sem confirmação para esta conversa. O histórico continua disponível no Bordo.');
    return publish(response.confirmed===true,response.message);
  } catch {
    return publish(false,'Não foi possível consultar o aplicativo de origem.');
  }
}

export function revealInFinder(path: string): void {
  if (!isNativeHost()) return;
  window.webkit!.messageHandlers!.bordo!.postMessage({ op: 'revealFile', path });
}

export function openQuickLook(path: string): void {
  if (!isNativeHost()) return;
  window.webkit!.messageHandlers!.bordo!.postMessage({ op: 'quickLook', path });
}

export function checkClientHealth(): Promise<{
  claudeLoggedIn?: 'yes' | 'no' | 'unknown';
  accessibilityGranted?: boolean;
} | null> {
  return invokeNative('clientHealth', {}, 10_000);
}

export function runEnvironmentAction(request: {
  op: 'tree' | 'port';
  phase: 'check' | 'apply';
  path?: string;
  pid?: string;
  port?: string;
  nonce?: string;
}): Promise<{ safe?: boolean; done?: boolean; nonce?: string; message?: string; error?: string } | null> {
  return invokeNative('ambiente', { request }, 20_000);
}

export function readSkillContent(
  path: string,
  targetClient?: string,
  projectRoot?: string,
): Promise<{ content?: string; error?: string; incompatible?: boolean } | null> {
  return invokeNative('skillRead', { op: 'skillRead', path, projectRoot, targetClient: targetClient ?? '' });
}

export async function loadSessionTranscript(
  tool: string,
  id: string,
  localOnly = false,
): Promise<Array<{ role: 'user' | 'assistant'; text: string }> | null> {
  if (!isNativeHost()) return null;
  const res = await invokeNative<
    Array<[string, string]> | { messages?: Array<{ role: string; text: string }> }
  >('sessionMessages', { tool, id, localOnly }, 15_000);
  const rows = Array.isArray(res) ? res.map(([role, text]) => ({ role, text })) : res?.messages;
  if (!rows?.length) return null;
  return rows
    .filter((r) => ['user', 'assistant', 'preview'].includes(r.role))
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      text: m.text || '',
    }));
}

/**
 * Executa um turno agêntico:
 * - No app nativo macOS: chama `turn.py` real com streaming NDJSON. Nunca inventa resposta se falhar.
 * - Em testes automatizados (sem host nativo): executa o fluxo determinístico verificável.
 */
export async function runAgentTurn(params: {
  agent: HarnessId;
  model: string;
  effort: EffortLevel;
  prompt: string;
  project?: Project;
  projectIds?: string[];
  delegated?:boolean;
  question?: string;
  cwd?: string;
  access?: Access;
  session?: string;
  signal?: AbortSignal;
  onTool?: (tool: ToolCallTrace) => void;
  dataset: BordoDataset;
  onDelta?: (delta: string) => void;
}): Promise<Partial<ChatMessage>> {
  const started = performance.now();

  // Host nativo macOS → chamada 100% real ao turn.py com streaming NDJSON
  if (isNativeHost()) {
    let acc = '';
    const res = await invokeNativeStream<{
      text?: string;
      error?: string;
      id?: string;
      usage?: { input_tokens?: number; output_tokens?: number; estimated_cost_usd?: number };
      toolsUsed?: string[];
      references?:ChatMessage["references"];
      reports?:{measurement?:Record<string,unknown>;survey?:Record<string,unknown>};
      proposals?:Array<{op:string,direct?:boolean,args:Record<string,unknown>}>;
      metrics?: { sample:string; scope:string; processes:Array<{pid:string;name:string;rss_MiB:number;cpu_percent:string;ports?:string[]}> };
      model?: string;
    }>(
      'turn',
      {
        request: {
          tool: params.agent,
          model: params.model,
          effort: params.effort,
          text: params.prompt,
          cwd: params.cwd ?? (params.project?.root.startsWith('/') ? params.project.root : ''),
          access: params.access ?? 'context',
          projectIds: params.projectIds,
          delegated:params.delegated,
          globalScope: !params.project?.root.startsWith('/'),
          stream: true,
          id: params.session ?? '',
        },
      },
      (pkt) => {
        if (pkt.toolCall) params.onTool?.({ ...pkt.toolCall, status: 'running' });
        if (pkt.delta) {
          acc += pkt.delta;
          params.onDelta?.(acc);
        }
      },
      params.signal,
    );

    const durationMs = Math.round(performance.now() - started);
    if (params.signal?.aborted) return { text: acc, error: 'Interrompido.', metrics: { durationMs } };
    if (!res) {
      return {
        text: acc,
        error: 'Tempo limite esgotado ao aguardar o cliente local.',
        metrics: { durationMs },
      };
    }
    if (res.error) {
      return { text: acc, error: res.error, metrics: { durationMs } };
    }

    if (!res.text?.trim())
      return { text: acc, error: 'Resposta incompleta do cliente.', metrics: { durationMs } };
    const extracted = extractAgentGenUI(res.text);
    const finalText = extracted.cleanText;
    // Treat model output as text only. The active project and all actions are local.
    const elements: GenUISpec['elements'] = { ...extracted.elements };
    const project=params.project;
    if(res.reports?.measurement)elements.measurement={type:'Measurement',props:res.reports.measurement};
    if(res.reports?.survey)elements.survey={type:'ResourceSurvey',props:res.reports.survey};
    if (project) {
      const measured = res.metrics?.processes;
      if (measured && !res.reports?.measurement) {
        elements.diag={type:'DiagnosticTable',props:{
          projectName:project.name,
          sampledAt:res.metrics?.sample ?? params.dataset.environment.sampledAt.slice(11,19),
          diskFreeGiB:params.dataset.environment.diskFreeGiB,
          processes:measured?.map(p=>({pid:Number(p.pid),name:p.name,rssMiB:p.rss_MiB,cpuPercent:Number(p.cpu_percent),ports:(p.ports??[]).map(Number),state:'active'}))
             ?? params.dataset.environment.processes.filter(p=>p.projectId===project.id),
          scope:res.metrics?.scope ?? 'Amostra do índice local · '+project.root,
        }};
      }
      const projectProps={projectId:project.id,projectName:project.name};
      const step=finalText.match(/^[#* _-]*Próximo passo[* _]*:[* _]*(.{3,450})$/imu)?.[1]?.trim();
      const title=finalText.match(/^[#* _-]*Decisão sugerida[* _]*:[* _]*(.{3,350})$/imu)?.[1]?.trim();
      if(step) elements.step={type:'NextStepCard',props:{...projectProps,step}};
      if(title) elements.dec={type:'DecisionProposal',props:{...projectProps,title,detail:step??'',source:params.agent+' · '+(res.id??params.model)}};
    }
    const children = Object.keys(elements);
    const genUI: GenUISpec | undefined = children.length ? {root:'stack',elements:{...elements,stack:{type:'Stack',props:{},children}}} : undefined;

    return {
      text: finalText,
      references:res.references,
      proposals:res.proposals?.map(({op,args,direct})=>({op,args,direct:direct===true,scope:params.projectIds??[],id:crypto.randomUUID()})),
      genUI,
      originSessionId: res.id,
      model: res.model,
      toolCalls: res.toolsUsed?.map((name, i) => ({ name, id: String(i), status: 'done' })),
      metrics: {
        durationMs,
        costUsd: res.usage?.estimated_cost_usd,
        tokensIn: res.usage?.input_tokens,
        tokensOut: res.usage?.output_tokens,
      },
    };
  }

  if ((import.meta as ImportMeta & { env?: { MODE?: string } }).env?.MODE !== 'test') {
    return {error: 'Abra o Bordo no macOS para conversar com este agente.'};
  }
  // Fluxo determinístico apenas para testes unitários / jsdom (sem host nativo)
  const targetProject = params.project ?? params.dataset.projects[0]!;
  const isDiag = /diagnost|desempenh|mem[oó]ria|cpu|porta|ambiente|performance|worker/i.test(params.prompt);
  const procs = params.dataset.environment.processes.filter(
    (p) => !params.project || p.projectId === params.project.id,
  );
  const totalRss = procs.reduce((acc, p) => acc + p.rssMiB, 0);

  const replyText = isDiag
    ? `Diagnóstico somente leitura em **${targetProject.name}** (\`${targetProject.root}\`): **${procs.length} processo(s)**, **${totalRss} MiB RSS**, disco livre em **${params.dataset.environment.diskFreeGiB} GiB**.`
    : `Contexto de **${targetProject.name}** analisado com **${params.agent}** (\`${params.model}\`).`;

  params.onDelta?.(replyText);

  const genUI: GenUISpec = isDiag
    ? {
        root: 'stack',
        elements: {
          stack: { type: 'Stack', props: {}, children: ['diag', 'dec'] },
          diag: {
            type: 'DiagnosticTable',
            props: {
              projectName: targetProject.name,
              sampledAt: params.dataset.environment.sampledAt.slice(11, 19),
              diskFreeGiB: params.dataset.environment.diskFreeGiB,
              processes: procs,
              scope: `Leitura isolada em ${targetProject.root}.`,
            },
          },
          dec: {
            type: 'DecisionProposal',
            props: {
              projectId: targetProject.id,
              projectName: targetProject.name,
              title: `Fixar teto de 256 MiB no worker de ${targetProject.name}`,
              detail: `Baseado em medição (${totalRss} MiB RSS, ${params.dataset.environment.diskFreeGiB} GiB livres).`,
              source: `${params.agent} (${params.model})`,
            },
          },
        },
      }
    : {
        root: 'step',
        elements: {
          step: {
            type: 'NextStepCard',
            props: {
              projectId: targetProject.id,
              projectName: targetProject.name,
              step: `Validar hipóteses em ${targetProject.name}`,
            },
          },
        },
      };

  return {
    text: replyText,
    genUI,
    metrics: { durationMs: Math.round(performance.now() - started) },
  };
}

export async function summarizeSessionOnDemand(
  session: SessionRecord,
  force = false,
  excerpt = false,
): Promise<SessionRecord['summary'] | null> {
  if (isNativeHost()) {
    const res = await invokeNative<{
      frase?: string;
      acoes?: Array<{ texto: string; fonte?: string }>;
      at?: number;
      sentence?: string;
      actions?: Array<{ text: string; source?: string }>;
      cached?: boolean;
      error?: string;
    }>(
      'sessionSummary',
      {
        op: 'sessionSummary',
        uid: session.tool + session.id,
        force,
        excerpt: excerpt && !session.external,
        tool: session.tool,
        id: session.id,
        title: session.title,
        project: session.projectName,
      },
      75_000,
    );
    const sentence = res?.frase ?? res?.sentence;
    if (!res || res.error || !sentence) return null;
    return {
      sentence,
      actions: (res.acoes?.map((a) => ({ text: a.texto, source: a.fonte })) ?? res.actions ?? []).map(
        (a) => ({
          text: a.text,
          source: a.source ?? `${session.tool} · ${session.id}`,
        }),
      ),
      cached: Boolean(res.cached),
      generatedAt: new Date(res.at ? res.at * 1000 : Date.now()).toISOString(),
    };
  }
  if ((import.meta as ImportMeta & { env?: { MODE?: string } }).env?.MODE !== 'test') return null;
  return {
    sentence: `${session.tool} atuou em ${session.projectName}: ${session.preview}`,
    actions: [{ text: session.preview, source: `${session.tool} · ${session.id}` }],
    cached: false,
    generatedAt: new Date().toISOString(),
  };
}

export function loadModelCatalog(agent: string) {
  return invokeNative<Array<{id: string; label: string}>>('modelCatalog', {agent}, 18000);
}
