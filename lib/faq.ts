import { isValidElement, type ReactNode } from 'react';
import type { FaqEntry } from '@/lib/og';

/**
 * FAQPage questions for a docs page that opts in with `faq: true` in its frontmatter
 * (source.config.ts): each `##` section is one question, its heading the question (written as
 * the problem, like "Schedules not running") and everything under it, down to the next `##`,
 * the answer. Built from the page's Markdown (lib/llms.ts pageMarkdown, the same text the
 * reader sees, with tabs and callouts already plain Markdown) and turned into plain text, so
 * the markup never says more or less than the page.
 */

/**
 * The questions and answers in a page's Markdown. `headings`, when given, are the page's real
 * `##` headings (its table of contents): a `##` line that isn't one of them, like a tab's label
 * that lib/llms.ts writes as a heading, stays part of the answer above it.
 */
export function sectionFaq(markdown: string, headings?: Iterable<string>): FaqEntry[] {
  const real = headings ? new Set(headings) : undefined;
  const sections: { question: string; lines: string[] }[] = [];
  let fence: string | null = null;

  for (const line of markdown.split('\n')) {
    fence = nextFence(line, fence);
    const heading = fence ? null : /^##\s+(.+?)\s*#*\s*$/.exec(line);
    const question = heading ? markdownToText(heading[1]) : '';
    if (heading && (!real || real.has(question))) {
      sections.push({ question, lines: [] });
    } else {
      // Text before the first question (the title, the introduction) isn't an answer.
      sections.at(-1)?.lines.push(line);
    }
  }

  const seen = new Set<string>();
  const entries: FaqEntry[] = [];
  for (const { question, lines } of sections) {
    const answer = markdownToText(lines.join('\n'));
    if (!question || !answer || seen.has(question)) continue;
    seen.add(question);
    entries.push({ question, answer });
  }
  return entries;
}

/** The fence a line opens or closes: the open fence after this line, or null outside one. */
function nextFence(line: string, fence: string | null): string | null {
  const marker = /^\s*(?:>\s?)*\s*(`{3,}|~{3,})/.exec(line)?.[1];
  if (!marker) return fence;
  if (!fence) return marker;
  return marker.startsWith(fence) ? null : fence;
}

/**
 * Markdown as plain text: no heading, quote or emphasis marks, links as their label, inline
 * code and code blocks as the code itself, HTML tags (`<details>`) dropped. One line per
 * Markdown line, trimmed, with at most one blank line between blocks.
 */
export function markdownToText(markdown: string): string {
  const out: string[] = [];
  let fence: string | null = null;

  for (const raw of markdown.split('\n')) {
    const wasInFence = fence !== null;
    fence = nextFence(raw, fence);
    const line = raw.replace(/^\s*(?:>\s?)*/, '').trim();

    if (wasInFence !== (fence !== null)) continue; // a ``` line that opens or closes a block
    if (wasInFence) {
      out.push(line); // code, as written
      continue;
    }
    if (/^([-*_])(\s*\1){2,}$/.test(line)) continue; // a horizontal rule
    out.push(inlineText(line.replace(/^#{1,6}\s+/, '').replace(/\s+#+$/, '').replace(/^[*+-]\s+/, '- ')));
  }

  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** One line of Markdown prose as text; `code` spans keep their content untouched. */
function inlineText(line: string): string {
  const linked = line
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // images: their alt text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'); // links: their label
  return linked
    .split(/(`+[^`]*?`+)/)
    .map((part, i) => {
      if (i % 2 === 1) return part.replace(/^`+\s?|\s?`+$/g, '');
      return part
        .replace(/<\/?[A-Za-z][\w-]*(?:\s[^<>]*)?\/?>/g, '') // HTML tags
        .replace(/(\*\*|__)(\S(?:.*?\S)?)\1/g, '$2')
        .replace(/(^|[^\w*])([*_])(\S(?:[^*_]*?\S)?)\2(?=[^\w*]|$)/g, '$1$3')
        .replace(/\\([!-/:-@[-`{-~])/g, '$1'); // backslash escapes: \< is <
    })
    .join('');
}

/** A table-of-contents title (a string, or JSX when the heading has `code` or emphasis) as text. */
export function plainTitle(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(plainTitle).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return plainTitle(node.props.children);
  return '';
}
