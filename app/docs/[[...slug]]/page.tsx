import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
  EditOnGitHub,
} from 'fumadocs-ui/layouts/docs/page';
import defaultMdxComponents from 'fumadocs-ui/mdx';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { githubEditUrl, source } from '@/lib/source';
import { docsBreadcrumbJsonLd, faqPageJsonLd, jsonLdScript, ogImage, pageMetadata, techArticleJsonLd } from '@/lib/og';
import { getMDXComponents } from '@/mdx-components';
import { PageActions } from '@/components/docs/page-actions';
import { markdownPath, pageMarkdown, SITE_URL } from '@/lib/llms';
import { resolveDocsHref } from '@/lib/docs-href';
import { firstCommitDate } from '@/lib/git-dates';
import { plainTitle, sectionFaq } from '@/lib/faq';
import { docsFolders } from '@/lib/docs-folders';
import { discordEmbedPath } from '@/lib/discord-embed';

export const dynamicParams = false;

export default async function Page(props: PageProps<'/docs/[[...slug]]'>) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const MDX = page.data.body;
  // Pages with `faq: true` (source.config.ts): their `##` sections as questions and answers.
  const faq = page.data.faq
    ? sectionFaq(
        await pageMarkdown(page),
        page.data.toc.filter((item) => item.depth === 2).map((item) => plainTitle(item.title)),
      )
    : [];
  const jsonLd = jsonLdScript(
    docsBreadcrumbJsonLd({ title: page.data.title, url: page.url }),
    techArticleJsonLd({
      title: page.data.title,
      description: docsDescription(page.data.title, page.data.description),
      url: page.url,
      image: ogImage.docs(page.slugs),
      section: docsSection(page.url),
      lastModified: page.data.lastModified,
      published: firstCommitDate(`content/docs/${page.path}`),
    }),
    ...(faq.length > 0 ? [faqPageJsonLd(faq, page.url)] : []),
  );

  return (
    <DocsPage
      toc={page.data.toc}
      full={page.data.full}
      // Hooks for the Hub look in app/global.css ("Docs: page").
      breadcrumb={{ className: 'dt-crumbs' }}
      footer={{ className: 'dt-pager' }}
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      {/* The Discord link preview (lib/discord-embed.ts, app/docs/embed); React hoists it into <head>. */}
      <link rel="discord:component-embed" type="application/json" href={`${SITE_URL}${discordEmbedPath(page.slugs)}`} />
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <PageActions
        // The built file (out/docs/md/…): served as-is everywhere, unlike the /docs/<page>.md rewrite.
        markdownUrl={markdownPath(page).replace(/^\/docs\//, '/docs/md/')}
        githubUrl={githubEditUrl('docs', page.path)}
      />
      <DocsBody>
        <MDX
          components={getMDXComponents({
            // Pages link with relative paths like ../versioning or ./docker.mdx; resolve them
            // against the page's folder, not its URL (which ends in /). See lib/docs-href.ts.
            a: ({ href, ...rest }) => (
              <defaultMdxComponents.a href={href ? resolveDocsHref(href, page.path) : href} {...rest} />
            ),
          })}
        />
      </DocsBody>
      <div className="dt-pagefoot flex flex-wrap items-center justify-between gap-4 border-t pt-6">
        <EditOnGitHub className="dt-edit" href={githubEditUrl('docs', page.path)} />
        {page.data.lastModified && <LastUpdated date={page.data.lastModified} />}
      </div>
    </DocsPage>
  );
}

export function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata(props: PageProps<'/docs/[[...slug]]'>): Promise<Metadata> {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const isIndex = page.slugs.length === 0;
  return pageMetadata({
    // "Docker | Pelican Docs" reads better in results than a bare "Docker | Pelican".
    absoluteTitle: isIndex ? 'Pelican documentation' : `${page.data.title} | Pelican Docs`,
    title: isIndex ? 'Pelican documentation' : page.data.title,
    description: docsDescription(page.data.title, page.data.description),
    path: page.url,
    image: ogImage.docs(page.slugs),
    type: isIndex ? 'website' : 'article',
    modifiedTime: page.data.lastModified,
    // The page as Markdown, for AI tools (lib/llms.ts). /docs/md/… is the built file behind it.
    markdown: `${SITE_URL}${markdownPath(page)}`,
  });
}

const LAST_UPDATED = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });

/**
 * "Last updated on <date>" from git (lastModified in source.config.ts), in the HTML the server
 * sends. Fumadocs' PageLastUpdate looks the same but only fills the date in after hydration, so
 * crawlers and the first paint got "Last updated on" and nothing else. One fixed format and time
 * zone, so the server and the browser agree.
 */
function LastUpdated({ date }: { date: Date }) {
  return (
    <p className="text-sm text-fd-muted-foreground">
      Last updated on <time dateTime={date.toISOString()}>{LAST_UPDATED.format(date)}</time>
    </p>
  );
}

/** The page's frontmatter description; every page has one, this only guards a new page without it. */
function docsDescription(title: string, description?: string) {
  return description ?? `${title}: part of the Pelican documentation.`;
}

/** The top docs folder a page sits in ("Panel", "Wings", "Guides", "Eggs"), for the article's section. */
function docsSection(url: string) {
  return docsFolders(url)[0];
}
