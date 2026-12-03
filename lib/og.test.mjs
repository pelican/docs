// bun test lib/og.test.mjs
// The docs' JSON-LD names the same Organization and WebSite nodes as the Hub's pages (by @id,
// pelican/hub StructuredDataService), and keeps their name and URL so each still reads on its own.
import { expect, test } from 'bun:test';
import { techArticleJsonLd } from './og.ts';

test('a TechArticle is part of the Hub\'s WebSite and written by its Organization', () => {
  const article = techArticleJsonLd({
    title: 'Updating the Panel',
    description: 'How to update.',
    url: '/docs/panel/update',
    image: '/docs/og/panel/update/image.png',
  });

  expect(article.url).toBe('https://pelican.dev/docs/panel/update/');
  expect(article.isPartOf).toEqual({
    '@type': 'WebSite',
    '@id': 'https://pelican.dev/#website',
    name: 'Pelican',
    url: 'https://pelican.dev/',
  });
  expect(article.author).toMatchObject({ '@type': 'Organization', '@id': 'https://pelican.dev/#organization', name: 'Pelican' });
  expect(article.publisher).toMatchObject({ '@id': 'https://pelican.dev/#organization', name: 'Pelican', url: 'https://pelican.dev/' });
});
