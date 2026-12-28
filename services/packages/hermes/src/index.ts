export interface HermesInput {
  text: string;
  project?: Record<string, unknown>;
  relatedTasks: Record<string, unknown>[];
  recentEvents: Record<string, unknown>[];
}

export interface HermesResult {
  response: string;
  proposedActions?: Array<Record<string, unknown>>;
}

export interface HermesAdapter {
  isAvailable(): Promise<boolean>;
  refine(input: HermesInput): Promise<HermesResult>;
}

export class HermesUnavailableError extends Error {
  constructor(message = 'Hermes indisponível') {
    super(message);
    this.name = 'HermesUnavailableError';
  }
}

export interface HttpHermesOptions {
  url?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

/** Adapter HTTP sem acoplar o core a Hermes. O endpoint recebe o contrato HermesInput. */
export class HttpHermesAdapter implements HermesAdapter {
  private readonly url?: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options: HttpHermesOptions = {}) {
    this.url = options.url?.trim() || undefined;
    this.timeoutMs = options.timeoutMs ?? 5_000;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async isAvailable(): Promise<boolean> {
    if (!this.url) return false;
    try {
      const response = await this.fetchFn(this.url, {
        method: 'HEAD',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async refine(input: HermesInput): Promise<HermesResult> {
    if (!this.url) throw new HermesUnavailableError();
    const response = await this.fetchFn(this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) throw new Error(`Hermes respondeu ${response.status}`);
    const result = (await response.json()) as HermesResult;
    if (!result || typeof result.response !== 'string') throw new Error('Resposta Hermes inválida');
    return result;
  }
}

export class MockHermesAdapter implements HermesAdapter {
  constructor(private readonly available = true) {}
  async isAvailable(): Promise<boolean> {
    return this.available;
  }
  async refine(input: HermesInput): Promise<HermesResult> {
    if (!this.available) throw new HermesUnavailableError();
    return {
      response: `Sugestão para: ${input.text}`,
      proposedActions: [{ type: 'review', text: input.text }],
    };
  }
}

export function createHermesAdapter(env: NodeJS.ProcessEnv = process.env): HermesAdapter {
  return new HttpHermesAdapter({
    url: env.BORDO_HERMES_URL,
    timeoutMs: Number(env.BORDO_HERMES_TIMEOUT_MS) || 5_000,
  });
}
