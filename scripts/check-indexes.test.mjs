// bun test scripts/check-indexes.test.mjs  (all tests: bun test)
// When the docs sitemap, llms.txt and llms-full.txt count as out of step with the built pages,
// and that the script fails the build on it.
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  canonicalIn,
  canonicalOf,
  isCanonical,
  listProblems,
  llmsFullSources,
  llmsTxtLinks,
  llmsTxtProblems,
  pageOfMarkdown,
  sitemapUrls,
} from './check-indexes.mjs';

const HOME = 'https://pelican.dev/docs/';
const UPDATE = 'https://pelican.dev/docs/panel/update/';
const pages = new Set([HOME, UPDATE]);

test('a built page\'s canonical URL, and the one its HTML names', () => {
  expect(canonicalOf('docs/index.html')).toBe(HOME);
  expect(canonicalOf('docs/panel/update/index.html')).toBe(UPDATE);
  expect(canonicalIn(`<link rel="alternate" href="x"/><link rel="canonical" href="${UPDATE}"/>`)).toBe(UPDATE);
  expect(canonicalIn('<link rel="icon" href="/docs/img/favicon.ico"/>')).toBeUndefined();
});

test('reads the URLs out of each list', () => {
  expect(sitemapUrls(`<urlset><url><loc>${HOME}</loc></url><url><loc>\n${UPDATE}\n</loc></url></urlset>`)).toEqual([HOME, UPDATE]);
  expect(llmsTxtLinks('- [Welcome](https://pelican.dev/docs/index.md): intro\n- [Plugins](https://pelican.dev/plugins): hub')).toEqual([
    'https://pelican.dev/docs/index.md',
    'https://pelican.dev/plugins',
  ]);
  expect(llmsFullSources(`# A\n\nSource: ${HOME}\n\ntext Source: no\n\n---\n\n# B\n\nSource: ${UPDATE}\n`)).toEqual([HOME, UPDATE]);
});

test('canonical URLs are absolute on https://pelican.dev, under /docs/, with the trailing slash', () => {
  expect(isCanonical(HOME)).toBe(true);
  expect(isCanonical(UPDATE)).toBe(true);
  for (const url of [
    'https://pelican.dev/docs/panel/update',
    'http://pelican.dev/docs/panel/update/',
    'https://www.pelican.dev/docs/panel/update/',
    'https://hub.pelican.dev/docs/panel/update/',
    '/docs/panel/update/',
    'https://pelican.dev/docs/panel/update/#top',
    'https://pelican.dev/docs/panel/update/?x=1',
    'https://pelican.dev/plugins/',
  ]) {
    expect({ url, canonical: isCanonical(url) }).toEqual({ url, canonical: false });
  }
});

test('a page\'s Markdown link in llms.txt stands for the page', () => {
  expect(pageOfMarkdown('https://pelican.dev/docs/index.md')).toBe(HOME);
  expect(pageOfMarkdown('https://pelican.dev/docs/panel/update.md')).toBe(UPDATE);
  expect(pageOfMarkdown('https://pelican.dev/docs/panel/update/')).toBeUndefined();
  expect(pageOfMarkdown('https://pelican.dev/llms-full.txt')).toBeUndefined();
});

describe('listProblems', () => {
  test('a list of exactly the pages passes', () => {
    expect(listProblems('docs/sitemap.xml', [UPDATE, HOME], pages)).toEqual([]);
  });

  test('a missing page, a page twice, an unknown page and a URL in another form are reported', () => {
    const urls = [HOME, HOME, 'https://pelican.dev/docs/gone/', 'https://pelican.dev/docs/panel/update'];
    expect(listProblems('docs/sitemap.xml', urls, pages)).toEqual([
      { list: 'docs/sitemap.xml', url: HOME, reason: 'listed twice' },
      { list: 'docs/sitemap.xml', url: 'https://pelican.dev/docs/gone/', reason: 'no such page' },
      { list: 'docs/sitemap.xml', url: 'https://pelican.dev/docs/panel/update', reason: 'not a canonical URL (https://pelican.dev/docs/…/)' },
      { list: 'docs/sitemap.xml', url: UPDATE, reason: 'page missing from the list' },
    ]);
  });
});

describe('llmsTxtProblems', () => {
  const files = new Set(['docs/md/index.md', 'docs/md/panel/update.md']);

  test('every page\'s Markdown, once, plus links to the Hub and other sites, passes', () => {
    const text = [
      '- [Welcome](https://pelican.dev/docs/index.md): intro',
      '- [Updating](https://pelican.dev/docs/panel/update.md): how',
      '- [Plugins](https://pelican.dev/plugins): the Hub',
      '- [Full docs](https://pelican.dev/llms-full.txt): all of it',
      '- [Source code](https://github.com/pelican/panel): GitHub',
    ].join('\n');
    expect(llmsTxtProblems('llms.txt', text, pages, files)).toEqual([]);
  });

  test('a page left out, a Markdown file not in the build, an HTML link and a relative link are reported', () => {
    const text = [
      '- [Welcome](https://pelican.dev/docs/index.md)',
      '- [Old](https://pelican.dev/docs/old.md)',
      '- [Updating](https://pelican.dev/docs/panel/update/)',
      '- [Relative](/docs/panel/update.md)',
    ].join('\n');
    expect(llmsTxtProblems('llms.txt', text, pages, files)).toEqual([
      { list: 'llms.txt', url: 'https://pelican.dev/docs/old.md', reason: 'no such Markdown file in the build' },
      { list: 'llms.txt', url: 'https://pelican.dev/docs/panel/update/', reason: 'not a page\'s Markdown (https://pelican.dev/docs/<page>.md)' },
      { list: 'llms.txt', url: '/docs/panel/update.md', reason: 'not absolute (https://pelican.dev/…)' },
      { list: 'llms.txt', url: UPDATE, reason: 'page missing from the list' },
    ]);
  });
});

describe('the script', () => {
  const html = (url) => `<html><head><link rel="canonical" href="${url}"/></head><body></body></html>`;
  const sitemap = (...urls) => `<urlset>${urls.map((url) => `<url><loc>${url}</loc></url>`).join('')}</urlset>`;
  const llms = '- [Welcome](https://pelican.dev/docs/index.md)\n- [Updating](https://pelican.dev/docs/panel/update.md)\n';
  const full = `# Welcome\n\nSource: ${HOME}\n\n---\n\n# Updating\n\nSource: ${UPDATE}\n`;

  function build(files) {
    const dir = mkdtempSync(join(tmpdir(), 'check-indexes-'));
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), text);
    }
    return dir;
  }
  const good = {
    'docs/index.html': html(HOME),
    'docs/panel/update/index.html': html(UPDATE),
    'docs/md/index.md': '# Welcome',
    'docs/md/panel/update.md': '# Updating',
    'docs/sitemap.xml': sitemap(HOME, UPDATE),
    'llms.txt': llms,
    'docs/llms.txt': llms,
    'llms-full.txt': full,
  };
  const run = (dir) => Bun.spawnSync(['bun', join(import.meta.dir, 'check-indexes.mjs'), dir], { cwd: dir });

  test('passes a build whose lists match its pages', () => {
    const dir = build(good);
    try {
      const result = run(dir);
      expect(result.exitCode).toBe(0);
      expect(result.stdout.toString()).toContain('check-indexes: ok (2 docs pages');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('fails a build with a page the lists don\'t know, and a wrong canonical', () => {
    const extra = 'https://pelican.dev/docs/new/';
    const dir = build({ ...good, 'docs/new/index.html': html('https://pelican.dev/docs/new'), 'llms-full.txt': `${full}\nSource: ${HOME}\n` });
    try {
      const result = run(dir);
      const stderr = result.stderr.toString();
      expect(result.exitCode).toBe(1);
      expect(stderr).toContain(`docs/new/index.html  https://pelican.dev/docs/new  (canonical should be ${extra})`);
      expect(stderr).toContain(`docs/sitemap.xml  ${extra}  (page missing from the list)`);
      expect(stderr).toContain(`llms.txt  ${extra}  (page missing from the list)`);
      expect(stderr).toContain(`llms-full.txt  ${HOME}  (listed twice)`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('fails a build that is missing one of the lists', () => {
    const { 'llms-full.txt': _, ...rest } = good;
    const dir = build(rest);
    try {
      const result = run(dir);
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain('llms-full.txt    (missing from the build)');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
