#!/usr/bin/env bun
/**
 * Checks that the lists of docs pages for search engines and AI tools match the real pages.
 *
 * When:  after every build (postbuild, after check-links), and in CI
 * Run:   bun run check:indexes      (or: bun scripts/check-indexes.mjs [outDir], default out/)
 * Tests: bun test scripts/check-indexes.test.mjs
 *
 * The real pages are the built ones, out/docs/**\/index.html, each with its canonical URL
 * https://pelican.dev/docs/<page>/ (trailing slash). It fails when:
 *   - a page's <link rel="canonical"> isn't that URL;
 *   - out/docs/sitemap.xml misses a page, lists one twice, lists a URL that is no page, or
 *     writes a URL in another form (not absolute on https://pelican.dev, no trailing slash);
 *   - llms.txt (and its copy, docs/llms.txt) misses a page or links one that isn't there. It links
 *     each page's Markdown, https://pelican.dev/docs/<page>.md (index.md for /docs/), and that
 *     file must be in the build (out/docs/md/). Its links to the Hub's pages aren't checked;
 *   - llms-full.txt misses a page, has one twice or names one that isn't there (each page in it
 *     starts with "Source: <canonical URL>", lib/llms.ts).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ORIGIN = 'https://pelican.dev';

/** The canonical URL of a built page: docs/panel/update/index.html -> https://pelican.dev/docs/panel/update/ */
export function canonicalOf(file) {
  return `${ORIGIN}/${file.replace(/index\.html$/, '')}`;
}

/** The canonical URL a page's HTML names, if any. */
export function canonicalIn(html) {
  for (const [tag] of html.matchAll(/<link\b[^>]*>/g)) {
    if (/\srel="canonical"/.test(tag)) return /\shref="([^"]*)"/.exec(tag)?.[1];
  }
  return undefined;
}

/** Every <loc> in a sitemap. */
export function sitemapUrls(xml) {
  return [...xml.matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/g)].map(([, url]) => url.replace(/&amp;/g, '&'));
}

/** Every Markdown link target in llms.txt. */
export function llmsTxtLinks(text) {
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)].map(([, url]) => url);
}

/** The "Source: <url>" line that starts each page in llms-full.txt. */
export function llmsFullSources(text) {
  return [...text.matchAll(/^Source: (\S+)$/gm)].map(([, url]) => url);
}

/**
 * The docs page a Markdown link in llms.txt stands for: https://pelican.dev/docs/index.md is
 * /docs/, https://pelican.dev/docs/panel/update.md is /docs/panel/update/. Undefined for a link
 * that isn't to a docs page's Markdown (the Hub's pages, llms-full.txt, GitHub).
 */
export function pageOfMarkdown(url) {
  const match = /^https:\/\/pelican\.dev\/docs\/(.+)\.md$/.exec(url);
  if (!match) return undefined;
  return match[1] === 'index' ? `${ORIGIN}/docs/` : `${ORIGIN}/docs/${match[1]}/`;
}

/** Whether a URL is written the canonical way: absolute on https://pelican.dev, a path ending in "/", nothing after it. */
export function isCanonical(url) {
  return /^https:\/\/pelican\.dev\/docs\/(?:[^?#\s]*\/)?$/.test(url);
}

/**
 * How a list of page URLs differs from the real pages (canonical URLs). `urls` are the list's
 * page URLs as written; returns `{ list, url, reason }`s.
 */
export function listProblems(list, urls, pages) {
  const problems = [];
  const seen = new Set();
  for (const url of urls) {
    if (!isCanonical(url)) problems.push({ list, url, reason: 'not a canonical URL (https://pelican.dev/docs/…/)' });
    else if (!pages.has(url)) problems.push({ list, url, reason: 'no such page' });
    else if (seen.has(url)) problems.push({ list, url, reason: 'listed twice' });
    seen.add(url);
  }
  for (const page of pages) {
    if (!seen.has(page)) problems.push({ list, url: page, reason: 'page missing from the list' });
  }
  return problems;
}

/**
 * llms.txt's problems: each docs link must be a page's Markdown that is in the build (`files`,
 * relative to out/), and every page must be linked once. Links to pelican.dev/docs that aren't a
 * page's Markdown (a page's HTML, a .md that doesn't exist) are reported too.
 */
export function llmsTxtProblems(list, text, pages, files) {
  const problems = [];
  const urls = [];
  for (const url of llmsTxtLinks(text)) {
    if (url.startsWith('/') || url.startsWith('./') || url.startsWith('../')) {
      problems.push({ list, url, reason: 'not absolute (https://pelican.dev/…)' });
      continue;
    }
    if (!url.startsWith(`${ORIGIN}/docs`)) continue; // the Hub's pages, llms-full.txt, other sites
    const page = pageOfMarkdown(url);
    if (!page) {
      problems.push({ list, url, reason: 'not a page\'s Markdown (https://pelican.dev/docs/<page>.md)' });
      continue;
    }
    if (!files.has(`docs/md/${url.slice(`${ORIGIN}/docs/`.length)}`)) {
      problems.push({ list, url, reason: 'no such Markdown file in the build' });
      continue;
    }
    urls.push(page);
  }
  return [...problems, ...listProblems(list, urls, pages)];
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

/** Runs the check on a built `outDir`: how many pages it found, and the problems. */
export function checkIndexes(outDir) {
  const files = walk(outDir).map((file) => relative(outDir, file).split(sep).join('/'));
  const fileSet = new Set(files);
  const read = (file) => (fileSet.has(file) ? readFileSync(join(outDir, file), 'utf8') : undefined);

  const pages = new Set();
  const problems = [];
  for (const file of files.filter((f) => /^docs\/(?:.+\/)?index\.html$/.test(f))) {
    const url = canonicalOf(file);
    pages.add(url);
    const canonical = canonicalIn(read(file));
    if (canonical !== url) problems.push({ list: file, url: canonical ?? '(none)', reason: `canonical should be ${url}` });
  }

  const lists = {
    'docs/sitemap.xml': (text) => listProblems('docs/sitemap.xml', sitemapUrls(text), pages),
    'llms.txt': (text) => llmsTxtProblems('llms.txt', text, pages, fileSet),
    'docs/llms.txt': (text) => llmsTxtProblems('docs/llms.txt', text, pages, fileSet),
    'llms-full.txt': (text) => listProblems('llms-full.txt', llmsFullSources(text), pages),
  };
  for (const [file, check] of Object.entries(lists)) {
    const text = read(file);
    if (text === undefined) problems.push({ list: file, url: '', reason: 'missing from the build' });
    else problems.push(...check(text));
  }

  return { pages: pages.size, problems };
}

function main(outDir) {
  if (!existsSync(outDir) || !statSync(outDir).isDirectory()) {
    console.error(`check-indexes: ${outDir}/ not found. Run the build first.`);
    process.exit(1);
  }

  const { pages, problems } = checkIndexes(outDir);
  if (problems.length) {
    console.error(`check-indexes: ${problems.length} problem(s) with the lists of docs pages:`);
    for (const { list, url, reason } of problems.slice(0, 100)) console.error(`  ${list}  ${url}  (${reason})`);
    if (problems.length > 100) console.error(`  … and ${problems.length - 100} more`);
    console.error('\nThe lists come from lib/llms.ts and app/docs/sitemap.ts; the canonicals from lib/og.ts.');
    process.exit(1);
  }
  console.log(`check-indexes: ok (${pages} docs pages in docs/sitemap.xml, llms.txt, docs/llms.txt and llms-full.txt)`);
}

if (import.meta.main) main(process.argv[2] ?? 'out');
