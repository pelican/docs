import { notFound } from 'next/navigation';
import { discordEmbed, docsDiscordEmbed } from '@/lib/discord-embed';
import { docsFolders } from '@/lib/docs-folders';
import { source } from '@/lib/source';

// Discord link previews for the docs (lib/discord-embed.ts), written into out/ at build time:
// /docs/embed/embed.json for /docs/ and /docs/embed/<slug>/embed.json for every other page, linked
// from each page's <head>. The last segment is the file name, so a catch-all can stay the last
// part of the route (as app/docs/og does for the share images).
export const dynamic = 'force-static';
export const dynamicParams = false;

const FILE = 'embed.json';

export function generateStaticParams() {
  return source.getPages().map((page) => ({ slug: [...page.slugs, FILE] }));
}

export async function GET(_req: Request, { params }: RouteContext<'/docs/embed/[...slug]'>) {
  const { slug } = await params;
  if (slug.at(-1) !== FILE) notFound();
  const page = source.getPage(slug.slice(0, -1));
  if (!page) notFound();

  const json = discordEmbed(
    docsDiscordEmbed({
      title: page.data.title,
      description: page.data.description,
      url: page.url,
      slugs: page.slugs,
      folders: docsFolders(page.url),
      lastModified: page.data.lastModified,
    }),
  );

  // A payload Discord would drop fails the build, so it gets fixed instead of shipped.
  if (json === null) throw new Error(`Discord link preview for ${page.url} breaks Discord's rules (see the warning above).`);

  return new Response(json, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
