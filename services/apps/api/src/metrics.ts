/** Métricas mínimas em formato de texto Prometheus (sem dependências). */

export class Metrics {
  private readonly counts = new Map<string, number>();
  private readonly durations = new Map<string, { sum: number; count: number }>();
  private readonly startedAt = Date.now();

  /** `route` deve ser o padrão da rota (`/tasks/:id`), nunca a URL crua (cardinalidade). */
  observe(method: string, route: string, status: number, seconds: number): void {
    const key = JSON.stringify([method, route, String(status)]);
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    const routeKey = JSON.stringify([method, route]);
    const d = this.durations.get(routeKey) ?? { sum: 0, count: 0 };
    d.sum += seconds;
    d.count += 1;
    this.durations.set(routeKey, d);
  }

  render(): string {
    const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
    const lines: string[] = [
      '# HELP bordo_http_requests_total Requisições HTTP por método, rota e status.',
      '# TYPE bordo_http_requests_total counter',
    ];
    for (const [key, n] of this.counts) {
      const [method, route, status] = JSON.parse(key) as string[];
      lines.push(
        `bordo_http_requests_total{method="${esc(method!)}",route="${esc(route!)}",status="${status}"} ${n}`,
      );
    }
    lines.push(
      '# HELP bordo_http_request_duration_seconds Duração das requisições (soma e contagem).',
      '# TYPE bordo_http_request_duration_seconds summary',
    );
    for (const [key, d] of this.durations) {
      const [method, route] = JSON.parse(key) as string[];
      const labels = `method="${esc(method!)}",route="${esc(route!)}"`;
      lines.push(
        `bordo_http_request_duration_seconds_sum{${labels}} ${d.sum}`,
        `bordo_http_request_duration_seconds_count{${labels}} ${d.count}`,
      );
    }
    lines.push(
      '# HELP bordo_process_uptime_seconds Tempo desde o início do processo.',
      '# TYPE bordo_process_uptime_seconds gauge',
      `bordo_process_uptime_seconds ${(Date.now() - this.startedAt) / 1000}`,
    );
    return `${lines.join('\n')}\n`;
  }
}
