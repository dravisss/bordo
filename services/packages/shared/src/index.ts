/**
 * Bordo Shared — código comum reutilizado em toda a stack.
 */

/** Versão canônica do Bordo. */
export const BORDO_VERSION = '0.1.0' as const;

/** Retorna a versão canônica do Bordo. */
export function getVersion(): string {
  return BORDO_VERSION;
}
