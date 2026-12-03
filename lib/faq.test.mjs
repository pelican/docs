// bun test lib/faq.test.mjs
// FAQPage questions from a page's Markdown (pages with `faq: true`): one per `##` section, as
// plain text, and only for the page's real headings. Also checks the troubleshooting page opts in.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { markdownToText, plainTitle, sectionFaq } from './faq.ts';

// The shape lib/llms.ts pageMarkdown gives a page like guides/troubleshooting.
const PAGE = `# Troubleshooting

> Diagnose common Pelican problems.

Source: https://pelican.dev/docs/guides/troubleshooting/

Start here when something doesn't work.

## Panel errors

If you see a \`500 | SERVER ERROR\` check the **panel logs**:

\`\`\`sh
tail -n 1000 /var/www/pelican/storage/logs/laravel-$(date +%F).log
## not a heading, inside the code
\`\`\`

<details>
    <summary>Common errors</summary>

    * \`file_put_contents(_____)\`: see [below](https://pelican.dev/docs/guides/troubleshooting/#wrong-file-permissions).
</details>

### Wrong file permissions

Run \`sudo chmod -R 755 /var/www/pelican/storage/*\`.

## Schedules not running

> **Info**
>
> Check the queue worker: \`systemctl status pelican-queue\`.

## Panel \\<-> Wings
`;

describe('sectionFaq', () => {
  test('each ## section is a question, with everything down to the next ## as the answer', () => {
    const faq = sectionFaq(PAGE);
    expect(faq.map((entry) => entry.question)).toEqual(['Panel errors', 'Schedules not running']);
    expect(faq[0].answer).toBe(
      [
        'If you see a 500 | SERVER ERROR check the panel logs:',
        '',
        'tail -n 1000 /var/www/pelican/storage/logs/laravel-$(date +%F).log',
        '## not a heading, inside the code',
        '',
        'Common errors',
        '',
        '- file_put_contents(_____): see below.',
        '',
        'Wrong file permissions',
        '',
        'Run sudo chmod -R 755 /var/www/pelican/storage/*.',
      ].join('\n'),
    );
    expect(faq[1].answer).toBe('Info\n\nCheck the queue worker: systemctl status pelican-queue.');
  });

  test('a section with no text under it is left out, and the text above the first ## is no answer', () => {
    const faq = sectionFaq(PAGE);
    expect(faq.some((entry) => entry.question.includes('Wings'))).toBe(false);
    expect(faq.some((entry) => entry.answer.includes('Start here'))).toBe(false);
  });

  test('with the page\'s headings, a ## line that isn\'t one (a tab label) stays in the answer', () => {
    const markdown = '## Install\n\nPick one.\n\n## Docker\n\ndocker run\n\n## Update\n\nRun it again.';
    expect(sectionFaq(markdown, ['Install', 'Update'])).toEqual([
      { question: 'Install', answer: 'Pick one.\n\nDocker\n\ndocker run' },
      { question: 'Update', answer: 'Run it again.' },
    ]);
  });

  test('a question that appears twice keeps its first answer (FAQPage questions are unique)', () => {
    expect(sectionFaq('## Q\n\nfirst\n\n## Q\n\nsecond')).toEqual([{ question: 'Q', answer: 'first' }]);
  });
});

test('markdownToText keeps code as written and drops Markdown and HTML marks around prose', () => {
  expect(markdownToText('Use `<protocol><node fqdn>` and *not* __this__ or [a link](https://x.example).')).toBe(
    'Use <protocol><node fqdn> and not this or a link.',
  );
  expect(markdownToText('#### Panel \\<-> Wings connection')).toBe('Panel <-> Wings connection');
  expect(markdownToText('<details>\n<summary>Errors</summary>\n\n---\n\n- one\n</details>')).toBe('Errors\n\n- one');
});

test('plainTitle reads a table-of-contents title written as JSX', () => {
  expect(plainTitle('Schedules not running')).toBe('Schedules not running');
  expect(plainTitle(['The ', createElement('code', null, 'APP_URL'), ' setting'])).toBe('The APP_URL setting');
});

test('the troubleshooting page opts in to FAQPage markup', () => {
  const mdx = readFileSync(join(import.meta.dir, '..', 'content', 'docs', 'guides', 'troubleshooting.mdx'), 'utf8');
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(mdx)?.[1] ?? '';
  expect(frontmatter.split('\n')).toContain('faq: true');
});
