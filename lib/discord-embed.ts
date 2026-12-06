// Discord component embeds: the link preview Discord shows when someone pastes a pelican.dev/docs
// link, with link buttons under it (https://docs.discord.com/developers/link-previews/component-embeds).
//
// Each docs page links its payload from the <head> with
// <link rel="discord:component-embed" href="https://pelican.dev/docs/embed/<page>/embed.json">,
// a static file app/docs/embed writes at build time (a <script> in the page would not reach
// <head>; React hoists <link> there). The payload is one Components V2 Container. Discord drops
// the whole payload when one rule fails, so discordEmbed() checks every rule first and returns
// null when one fails; the docs route then fails the build with the problems, rather than ship a
// payload Discord would ignore (the Open Graph card is what Discord shows without one).
import { absoluteUrl, ogImage, SITE_URL } from '@/lib/og';
import { links } from '@/lib/links';

/** A link button. `href` is a path on pelican.dev or an absolute https URL. */
export interface EmbedButton {
  label: string;
  href: string;
}

export interface DiscordEmbedPage {
  title: string;
  description?: string;
  /** The page's path; buttons back to it are left out. */
  path: string;
  /** The share card (og:image), shown full width. */
  image?: { url: string; alt?: string };
  /** Short fact lines under the card, in Discord markdown (`**bold**` names). */
  lines?: readonly string[];
  /** Up to 5 per row; the page's own link is dropped. */
  buttons: readonly EmbedButton[];
}

/** Places most docs pages link to. Labels are what the docs' own navigation calls them. */
export const EMBED_LINKS = {
  gettingStarted: { label: 'Getting started', href: '/docs/getting-started/' },
  installPanel: { label: 'Install the Panel', href: '/docs/panel/install/' },
  installWings: { label: 'Install Wings', href: links.wings },
  plugins: { label: 'Plugins', href: links.plugins },
  discord: { label: 'Discord', href: links.discord },
} as const satisfies Record<string, EmbedButton>;

/** Discord's rules for a component embed, and the button limits it inherits. */
export const DISCORD_EMBED_LIMITS = {
  bytes: 3000,
  components: 40,
  galleryItems: 10,
  buttonsPerRow: 5,
  labelLength: 80,
  buttonUrlLength: 512,
  mediaUrlLength: 2048,
  textLength: 4000,
} as const;

/** The brand sky (#38BDF8, ui/tokens.css --pl-sky) as the Container's accent. */
export const DISCORD_ACCENT = 0x38bdf8;

const BUTTON_KEYS = new Set(['id', 'type', 'url', 'style', 'label', 'emoji', 'disabled']);
const MEDIA_EXTENSION = /\.(png|gif|jpe?g|webp|avif|mp4|webm|mov)$/i;

type Media = { url: string };
type ButtonComponent = { type: 2; style: 5; label: string; url: string };
type Component =
  | { type: 10; content: string }
  | { type: 12; items: { media: Media; description?: string }[] }
  | { type: 14; divider: boolean; spacing: 1 | 2 }
  | { type: 1; components: ButtonComponent[] };

export interface DiscordEmbedPayload {
  component: { type: 17; accent_color: number; components: Component[] };
}

/** Plain text as Discord markdown shows it: no stray bold, italics, links, mentions or headings. */
export function escapeMarkdown(text: string): string {
  return text.replace(/[\\*_~`|[\]()<>]/g, '\\$&').replace(/^([#>-])/gm, '\\$1');
}

/** A path on pelican.dev, or an absolute URL as it is. Files keep their name (no trailing slash). */
function siteUrl(href: string): string {
  return /^https?:\/\//i.test(href) ? href : new URL(href, SITE_URL).toString();
}

function sameUrl(a: string, b: string): boolean {
  const strip = (url: string) => url.replace(/#.*$/, '').replace(/\/+$/, '');
  return strip(a) === strip(b);
}

export function buildDiscordEmbed(page: DiscordEmbedPage): DiscordEmbedPayload {
  const pageUrl = absoluteUrl(page.path);
  const heading = `## [${escapeMarkdown(page.title)}](${pageUrl})`;
  const description = page.description?.trim();
  const components: Component[] = [
    { type: 10, content: description ? `${heading}\n${escapeMarkdown(description)}` : heading },
  ];

  // A picture Discord can't show (no file extension) is left out, so the rest still renders.
  const imageUrl = page.image ? siteUrl(page.image.url) : '';
  if (page.image && isMediaUrl(imageUrl)) {
    const item: { media: Media; description?: string } = { media: { url: imageUrl } };
    if (page.image.alt) item.description = page.image.alt;
    components.push({ type: 12, items: [item] });
  }

  if (page.lines?.length) {
    components.push({ type: 10, content: page.lines.join('\n') });
  }

  const buttons: ButtonComponent[] = [];
  const seen = new Set<string>();
  for (const button of page.buttons) {
    const url = siteUrl(button.href);
    if (sameUrl(url, pageUrl) || seen.has(url)) continue;
    seen.add(url);
    buttons.push({ type: 2, style: 5, label: button.label, url });
  }
  if (buttons.length) {
    components.push({ type: 14, divider: true, spacing: 1 });
    const perRow = DISCORD_EMBED_LIMITS.buttonsPerRow;
    for (let i = 0; i < buttons.length; i += perRow) {
      components.push({ type: 1, components: buttons.slice(i, i + perRow) });
    }
  }

  return { component: { type: 17, accent_color: DISCORD_ACCENT, components } };
}

/**
 * The payload as the file holds it. Linked JSON needs no escaping, but the same escapes as an
 * inline <script> keep one serializer for both, and count toward Discord's byte limit.
 */
export function serializeDiscordEmbed(payload: DiscordEmbedPayload): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

/** An http(s) URL Discord shows as media: a known file extension, at most 2,048 characters. */
function isMediaUrl(url: string): boolean {
  return (
    isWebUrl(url) && url.length <= DISCORD_EMBED_LIMITS.mediaUrlLength && MEDIA_EXTENSION.test(new URL(url).pathname)
  );
}

/** Every rule the payload breaks; empty when Discord will render it. */
export function discordEmbedProblems(payload: DiscordEmbedPayload): string[] {
  const problems: string[] = [];
  const root = payload.component as { type: number; components?: Record<string, unknown>[] };
  if (Object.keys(payload).length !== 1 || root?.type !== 17) {
    return ['The root must be one Container (type 17) under `component`.'];
  }

  let count = 1;
  let galleryItems = 0;
  let textLength = 0;

  for (const child of root.components ?? []) {
    count += 1;
    switch (child.type) {
      case 10:
        textLength += String(child.content ?? '').length;
        break;
      case 12: {
        const items = (child.items ?? []) as { media?: Media; description?: string }[];
        galleryItems += items.length;
        for (const item of items) {
          const url = item.media?.url ?? '';
          if (!isMediaUrl(url)) problems.push(`Media URL Discord won't show: ${url}`);
          textLength += (item.description ?? '').length;
        }
        break;
      }
      case 14:
        break;
      case 1: {
        const row = (child.components ?? []) as Record<string, unknown>[];
        if (row.length < 1 || row.length > DISCORD_EMBED_LIMITS.buttonsPerRow)
          problems.push(`An action row holds ${row.length} buttons (1 to 5).`);
        for (const button of row) {
          count += 1;
          const extra = Object.keys(button).filter((k) => !BUTTON_KEYS.has(k));
          if (extra.length) problems.push(`Button keys Discord rejects: ${extra.join(', ')}`);
          if (button.type !== 2 || button.style !== 5) problems.push('Only link buttons (type 2, style 5) are allowed.');
          const label = String(button.label ?? '');
          if (!label || label.length > DISCORD_EMBED_LIMITS.labelLength)
            problems.push(`Button label must be 1 to 80 characters: "${label}"`);
          textLength += label.length;
          const url = String(button.url ?? '');
          if (!isWebUrl(url) || url.length > DISCORD_EMBED_LIMITS.buttonUrlLength)
            problems.push(`Button URL Discord won't accept: ${url}`);
        }
        break;
      }
      default:
        problems.push(`Component type ${String(child.type)} isn't allowed.`);
    }
  }

  if (count > DISCORD_EMBED_LIMITS.components) problems.push(`${count} components (at most 40).`);
  if (galleryItems > DISCORD_EMBED_LIMITS.galleryItems) problems.push(`${galleryItems} gallery items (at most 10).`);
  if (textLength > DISCORD_EMBED_LIMITS.textLength) problems.push(`${textLength} characters of text (at most 4000).`);
  const bytes = new TextEncoder().encode(serializeDiscordEmbed(payload)).length;
  if (bytes > DISCORD_EMBED_LIMITS.bytes) problems.push(`${bytes} bytes (at most ${DISCORD_EMBED_LIMITS.bytes}).`);
  return problems;
}

/** The serialized payload, or null when it would break a rule (the problems are logged). */
export function discordEmbed(page: DiscordEmbedPage): string | null {
  const payload = buildDiscordEmbed(page);
  const problems = discordEmbedProblems(payload);
  if (problems.length) {
    console.warn(`[discord-embed] ${page.path} breaks Discord's rules: ${problems.join(' ')}`);
    return null;
  }
  return serializeDiscordEmbed(payload);
}

/** Where a docs page's payload is built: /docs/embed/embed.json for /docs/, /docs/embed/<slugs>/embed.json for the rest. */
export function discordEmbedPath(slugs: string[]): string {
  return slugs.length === 0 ? '/docs/embed/embed.json' : `/docs/embed/${slugs.join('/')}/embed.json`;
}

const UPDATED = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });

/**
 * A docs page's preview: its title and description, its share card, where it sits in the docs
 * and when it last changed, and the pages most readers go to next.
 */
export function docsDiscordEmbed(page: {
  title: string;
  description?: string;
  url: string;
  slugs: string[];
  folders: string[];
  lastModified?: Date;
}): DiscordEmbedPage {
  const lines: string[] = [];
  if (page.folders.length) lines.push(`**Pelican docs**: ${page.folders.map(escapeMarkdown).join(' › ')}`);
  if (page.lastModified) lines.push(`**Updated** ${UPDATED.format(page.lastModified)}`);

  return {
    title: page.slugs.length === 0 ? 'Pelican documentation' : page.title,
    description: page.description,
    path: page.url,
    image: { url: ogImage.docs(page.slugs), alt: `${page.title}, Pelican docs` },
    lines,
    buttons: [
      EMBED_LINKS.gettingStarted,
      EMBED_LINKS.installPanel,
      EMBED_LINKS.installWings,
      EMBED_LINKS.plugins,
      EMBED_LINKS.discord,
    ],
  };
}
