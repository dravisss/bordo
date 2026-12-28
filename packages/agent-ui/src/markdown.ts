import { marked } from 'marked';
import DOMPurify from 'dompurify';

const ALLOWED_TAGS = [
  'p',
  'strong',
  'em',
  'code',
  'pre',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'table',
  'thead',
  'tr',
  'tbody',
  'td',
  'th',
  'br',
  'blockquote',
  'hr',
  'del',
];

export function closePartialMarkdown(raw: string): string {
  let s = String(raw || '');
  if (((s.match(/```/g) ?? []).length) % 2 === 1) s += '\n```';
  const outsideFences = s.replace(/```[\s\S]*?```/g, '');
  if (((outsideFences.match(/`/g) ?? []).length) % 2 === 1) s += '`';
  return s;
}

export function renderSafeMarkdown(text: string, streaming = false): string {
  const input = streaming ? closePartialMarkdown(text) : String(text || '');
  const html = marked.parse(input, { breaks: true, gfm: true }) as string;
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: [],
    FORBID_TAGS: ['img', 'script', 'iframe', 'object', 'embed', 'style', 'link', 'svg', 'math'],
  });
}
