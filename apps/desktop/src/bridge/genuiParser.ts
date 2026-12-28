import type { GenUISpec } from '@bordo/domain';

const ALLOWED_GENUI_TYPES = new Set([
  'ChoicePrompt',
  'PlanChecklist',
  'DiffPreview',
  'TestReport',
  'ArtifactCard',
  'MiniTrend',
  'CitationList',
  'ThinkingTrace',
  'DelegationSummary',
]);

/**
 * Extrai blocos estruturados ```bordo-genui (JSON) e blocos ```diff da resposta do agente,
 * validando tipos permitidos para renderização segura via @json-render/react + Kanshō.
 */
export function extractAgentGenUI(text: string): {
  cleanText: string;
  elements: GenUISpec['elements'];
} {
  const elements: GenUISpec['elements'] = {};
  let idx = 0;

  // 1. Blocos explícitos ```bordo-genui
  const cleanText = text
    .replace(/```bordo-genui\s*\n([\s\S]*?)```/gi, (full, rawJson: string) => {
      try {
        const parsed = JSON.parse(rawJson.trim()) as {
          type?: string;
          props?: Record<string, unknown>;
        };
        if (parsed && typeof parsed.type === 'string' && ALLOWED_GENUI_TYPES.has(parsed.type)) {
          elements[`genui_${idx++}`] = {
            type: parsed.type,
            props: parsed.props && typeof parsed.props === 'object' ? parsed.props : {},
          };
          return '';
        }
      } catch {
        // JSON inválido: preserva texto original
      }
      return full;
    })
    .trim();

  // 2. Blocos ```diff unificados → DiffPreview automático (mantendo o texto intacto)
  const diffMatches = Array.from(cleanText.matchAll(/```diff\s*\n([\s\S]*?)```/gi));
  if (diffMatches.length > 0) {
    const files = diffMatches.map((m, i) => {
      const rawLines = (m[1] ?? '').trim().split('\n');
      const header = rawLines.find((l) => l.startsWith('+++ '))?.replace(/^\+\+\+\s+[ab]\//, '');
      return {
        path: header || `alteracao-${i + 1}.diff`,
        lines: rawLines.map((line) => ({
          kind: line.startsWith('@@')
            ? 'hunk'
            : line.startsWith('+') && !line.startsWith('+++')
              ? 'added'
              : line.startsWith('-') && !line.startsWith('---')
                ? 'removed'
                : 'unchanged',
          text: line,
        })),
      };
    });
    elements[`genui_${idx++}`] = {
      type: 'DiffPreview',
      props: { files, defaultOpen: false },
    };
  }

  return { cleanText: cleanText || text, elements };
}
