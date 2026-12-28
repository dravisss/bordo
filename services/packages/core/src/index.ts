/**
 * Bordo Core — regras de domínio (Fase 1).
 * Testável sem SPA, CLI ou MCP: regras puras + persistência sobre PostgreSQL.
 */

export * from './types';
export * from './domain';
export * from './context';
export * from './migrate';
export {
  buildGraph,
  deriveConstellations,
  deriveRelations,
  layoutProjects,
  neighborhood,
} from './graph';
export { createCore, connectCore, BordoError } from './store';
export type { BordoCore } from './store';
