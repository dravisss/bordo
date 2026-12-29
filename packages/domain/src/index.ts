export type HarnessId = 'Hermes' | 'Codex' | 'Claude' | 'Antigravity';
export type EffortLevel = 'low' | 'medium' | 'high';
export type ProjectStatus = 'active' | 'paused' | 'done' | 'archived';
export type TaskStatus = 'open' | 'doing' | 'completed';

export type ViewId =
  | 'now'
  | 'attention'
  | 'resume'
  | 'notes'
  | 'projects'
  | 'project'
  | 'sessions'
  | 'deliverables'
  | 'diary'
  | 'atlas'
  | 'memory'
  | 'chat'
  | 'environment'
  | 'skills'
  | 'settings'
  | 'catalog';

export type ProjectTabId =
  'overview' | 'sessions' | 'deliverables' | 'files' | 'environment' | 'skills' | 'memory';

export interface Project {
  familyId?: string;
  familyName?: string;
  projectKind?: string;
  portfolioHidden?: boolean;
  repositories?: {path:string;label:string}[];
  legacyIds?: string[];
  possibleAlias?: string;
  aliases?: string[];
  apiId?: string;
  id: string;
  name: string;
  root: string;
  source: 'mac' | 'api' | 'hybrid';
  status: ProjectStatus;
  category?: string;
  tags: string[];
  client?: string;
  pinned?: boolean;
  private?: boolean;
  nextStep?: string;
  context?: string;
  legacyContext?: string;
  branch?: string;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  activity14d: number[]; // 14 dias mais recentes (0..5)
}

export interface TaskItem {
  id: string;
  projectId: string | null; // null => Nota / Solta
  title: string;
  status: TaskStatus;
  owner?: string;
  criteria?: string;
  decisionId?: string;
  sessionUid?: string;
  dueDate?: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  source?: string;
}

export interface SessionRecord {
  recovered?: boolean;
  sourceBinding?: boolean;
  topics?: string[];
  favorite?: boolean;
  inProgress?: boolean;
  memoryScore?: number;
  routine?: string;
  incident?: boolean;
  suggestedId?: string;
  suggestedProject?: string;
  autoLinked?: boolean;
  originName?: string;
  curatorVerdict?: string;
  memoryKind?: string;
  memoryReason?: string;
  memoryLabel?: string;
  memoryChoice?: string;
  familyName?: string;
  familyId?: string;
  parentUid?: string;
  threadUid?: string;
  childUids?: string[];
  refs?: string[];
  archived?: boolean;
  child?: boolean;
  external?: boolean;
  desktopOnly?: boolean;
  desktopId?: string;
  native?: string;
  nativeSource?: string;
  cwd?: string;
  cli?: boolean;
  hasAnswer?: boolean;
  uid: string;
  id: string;
  tool: HarnessId | 'Pi';
  projectId: string;
  projectName: string;
  title: string;
  subject?: string;
  model?: string;
  agDesktop?: boolean;
  originKind: 'desktop' | 'cli';
  updatedAt: string;
  messageCount: number;
  preview: string;
  messages?: Array<{ role: 'user' | 'assistant'; text: string; at?: string }>;
  summary?: {
    sentence: string;
    actions: Array<{ text: string; source: string }>;
    cached: boolean;
    generatedAt: string;
  };
}

export interface DeliverableItem {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  path: string;
  kind: 'image' | 'pdf' | 'html' | 'code' | 'audio' | 'doc';
  purpose?: string;
  version: string;
  approved: boolean;
  favorite: boolean;
  collection?: string;
  updatedAt: string;
  sizeBytes?: number;
  previewText?: string;
}

export interface ProcessInfo {
  pid: number;
  name: string;
  command: string;
  projectId?: string;
  projectName?: string;
  cwd?: string;
  cpuPercent: number;
  rssMiB: number;
  ports: number[];
  state: 'active' | 'idle' | 'unknown';
  attribution: 'exact' | 'inferred' | 'shared';
  observedAt: string;
}

export interface WorktreeInfo {
  path: string;
  projectId: string;
  projectName: string;
  branch: string;
  dirty: boolean;
  orphan: boolean;
}

export interface EnvironmentSnapshot {
  sampledAt: string;
  diskFreeGiB: number;
  diskTotalGiB: number;
  totalCpuPercent: number;
  totalRssMiB: number;
  processes: ProcessInfo[];
  worktrees: WorktreeInfo[];
}

export interface SkillItem {
  id: string;
  name: string;
  origin: HarnessId | 'Shared';
  scope: 'global' | 'workspace' | 'project';
  path: string;
  description: string;
  compatibleWith: HarnessId[];
  aoExclusive: boolean;
  favorite?: boolean;
  lastUsedAt?: string;
  instructions?: string;
}

export type MemoryKind = 'decision' | 'session' | 'commit' | 'artifact' | 'fact' | 'event' | 'contradiction';

export interface MemoryFact {
  id: string;
  entityId: string;
  projectId: string;
  kind: MemoryKind;
  title: string;
  detail?: string;
  source: string;
  provenance: 'local-sqlite' | 'api-bordo' | 'graphiti' | 'inferred';
  validFrom: string;
  validTo?: string | null;
  recordedAt: string;
  supersededBy?: string | null;
  contradictsId?: string | null;
}

export interface MemoryEdge {
  id: string;
  source: string;
  target: string;
  type: 'relates_to' | 'decided_for' | 'caused_by' | 'contradicts' | 'uses' | 'co_activity';
  origin: 'declared' | 'derived' | 'graphiti';
  label: string;
  evidence: string[];
  createdAt: string;
}

export interface AttentionItem {
  id: string;
  kind: 'agent-reply' | 'deliverable' | 'decision' | 'risk' | 'hermes-rec';
  projectId: string;
  projectName: string;
  title: string;
  reason: string;
  evidence: string;
  consequence: string;
  destination: string;
  createdAt: string;
  resolved?: boolean;
  resolution?: 'accepted' | 'dismissed' | 'snoozed';
}

export interface HermesRecommendation {
  id: string;
  projectId: string;
  projectName: string;
  verb: string;
  reason: string;
  category: 'continuidade' | 'arquitetura' | 'desempenho' | 'risco';
  sourceLabel: string;
  suggestedAction: string;
  createdAt: string;
  status: 'open' | 'accepted' | 'snoozed' | 'dismissed';
}

export interface DiaryDay {
  date: string; // YYYY-MM-DD
  summary: string;
  commits: Array<{ projectId: string; projectName: string; hash: string; message: string }>;
  decisions: Array<{ id: string; projectId: string; projectName: string; title: string }>;
  sessionCountByProject: Array<{ projectId: string; projectName: string; count: number }>;
  diaryFile?: string;
}

export interface ToolCallTrace {
  id: string;
  name: string;
  status: 'running' | 'done' | 'error';
  summary?: string;
}

export interface GenUISpec {
  root: string;
  elements: Record<
    string,
    {
      type: string;
      props: Record<string, unknown>;
      children?: string[];
    }
  >;
}

export interface WorkProposal {
  direct?:boolean;
  createdTaskId?:string;
  afterVersion?:string;
  reversed?:boolean;
  /** O que a ação precisa para voltar atrás, quando ela sabe. */
  undo?:Record<string,unknown>;
  op:string;
  args:Record<string,unknown>;
  id:string;
  scope:string[];
  receipt?:string;
  failed?:boolean;
}
export interface WorkReference {
  kind:string; id:string; label:string; projectId?:string;
}
export interface ChatMessage {
  proposals?:WorkProposal[];
  references?:WorkReference[];
  scopeIds?:string[];
  requestedModel?: string;
  batch?: string;
  parallel?: boolean;
  retry?: { text: string; access: Access; ids: string[]; session?: string; context?: string };
  id: string;
  role: 'user' | 'assistant' | 'system';
  agent?: HarnessId;
  model?: string;
  effort?: EffortLevel;
  text: string;
  rawText?: string;
  createdAt: string;
  streaming?: boolean;
  error?: string;
  toolCalls?: ToolCallTrace[];
  genUI?: GenUISpec;
  metrics?: {
    durationMs: number;
    tokensIn?: number;
    tokensOut?: number;
    costUsd?: number;
  };
  originSessionId?: string;
}

export interface ChatRoom {
  modelOverrides?: Partial<Record<HarnessId, string>>;
  access?: Access;
  roles?: Partial<Record<HarnessId, string>>;
  sessions?: Partial<Record<HarnessId, string>>;
  sourceUid?: string;
  cwd?: string;
  id: string;
  title: string;
  scopeMode: 'all' | 'projects';
  projectIds: string[];
  participants: HarnessId[];
  mode: 'sequential' | 'parallel';
  updatedAt: string;
  messages: ChatMessage[];
}

export interface AppPreferences {
  density: 'comfortable' | 'compact';
  shortcutKey: 'B' | 'J' | 'K' | 'O';
  models: Record<HarnessId, string>;
  effort: Record<HarnessId, EffortLevel>;
  hermesAuto: {
    enabled: boolean;
    paused: boolean;
    allowContentRead: boolean;
    usedLast24h: number;
    limit24h: number;
    lastRunAt?: string;
    nextEligibleAt?: string;
  };
  connectors: {
    claudeLoggedIn: 'yes' | 'no' | 'unknown';
    accessibilityGranted: boolean;
    api8090Online: boolean;
    graphitiStatus: 'disabled' | 'disconnected' | 'connected';
    graphitiUrl: string;
  };
}

export interface BordoDataset {
  generatedAt: string;
  projects: Project[];
  tasks: TaskItem[];
  sessions: SessionRecord[];
  deliverables: DeliverableItem[];
  environment: EnvironmentSnapshot;
  skills: SkillItem[];
  memoryFacts: MemoryFact[];
  memoryEdges: MemoryEdge[];
  attention: AttentionItem[];
  hermesRecs: HermesRecommendation[];
  diary: DiaryDay[];
}

export type Access = 'context' | 'inspect' | 'work';
export const economy: Record<HarnessId, string[]> = {
  Hermes: ['deepseek-v4.1-flash'],
  Codex: ['gpt-6-luna', 'gpt-5.6-luna'],
  Claude: ['haiku'],
  Antigravity: ['gemini-helium-low', 'gemini-helium-medium'],
};
export const harnesses = Object.keys(economy) as HarnessId[];
export const validModel = (id: string) => /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(id);
export function resolveAgents(text: string, defaults: HarnessId[]) {
  const mentions = Array.from(text.matchAll(/(?:^|\s)@(Hermes|Codex|Claude|Antigravity)\b/gi), (m) =>
    harnesses.find((h) => h.toLowerCase() === m[1]!.toLowerCase())!,
  );
  return Array.from(new Set(mentions.length ? mentions : defaults));
}

/** The full catalog remains available for audit, attribution and direct navigation. */
export function isWorkConversation(s: SessionRecord): boolean {
  return !s.archived && (s.memoryKind ? s.memoryKind === 'work' : !s.child);
}
