/** Erro de domínio com código (espelha o envelope de erro do doc 09 §2). */
export class BordoError extends Error {
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'BordoError';
    this.code = code;
    this.details = details;
  }
}
