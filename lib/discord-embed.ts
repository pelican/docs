// The link preview Discord shows when someone pastes a pelican.dev/docs link: a card with the
// page's title, share picture, a few facts and link buttons. Discord calls it a component embed
// (https://docs.discord.com/developers/link-previews/component-embeds).
//
// How it gets to Discord: the build writes one card per page to /docs/embed/<page>/embed.json
// (app/docs/embed), and each page links it from its <head> with
// <link rel="discord:component-embed" href="…/embed.json">. A <link> rather than an inline
// <script>, because React moves <link> tags into <head> and leaves <script> tags where they are.
//
// Why it checks so much: Discord ignores the whole card if one rule is broken. So discordEmbed()
// checks every rule first and returns null when one fails, and the docs build then stops with the
// problems, so they get fixed instead of shipped.
//
// The card, top to bottom:
//
//   Container (the card, with the sky accent on its edge)
//   ├─ Text        "## [Title](url)" and the description
//   ├─ Gallery     the share picture, when there is one Discord can show
//   ├─ Text        the fact lines ("**Pelican docs**: Panel")
//   ├─ Separator   a line above the buttons
//   └─ Action row  up to 5 link buttons (more rows when there are more)
import { absoluteUrl, ogImage, SITE_URL } from '@/lib/og';
import { links } from '@/lib/links';

/** A link button. `href` is a path on pelican.dev or a full https URL. */
export interface EmbedButton {
  label: string;
  href: string;
}

/** What one page's card shows. */
export interface DiscordEmbedPage {
  title: string;
  description?: string;
  /** The page's path; a button back to it is left out. */
  path: string;
  /** The share picture, shown full width. */
  image?: { url: string; alt?: string };
  /** Short facts under the picture, in Discord markdown (`**bold**` names). */
  lines?: readonly string[];
  /** Up to 5 per row; one back to the page itself is dropped. */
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

/** Discord's limits for a card. */
export const DISCORD_EMBED_LIMITS = {
  bytes: 3000,
  components: 40,
  galleryItems: 10,
  buttonsPerRow: 5,
  labelLength: 80,
  buttonUrlLength: 512,
  mediaUrlLength: 2048,
  pictureDescriptionLength: 1024,
  textLength: 4000,
} as const;

/** The colour on the card's edge: the brand sky, #38BDF8 (ui/tokens.css --pl-sky). */
export const DISCORD_ACCENT = 0x38bdf8;

/** Discord's numbers for each kind of component. */
const COMPONENT = {
  actionRow: 1,
  button: 2,
  text: 10,
  gallery: 12,
  separator: 14,
  container: 17,
} as const;

/** The only button style allowed in a card: a link that opens a URL. */
const LINK_BUTTON = 5;

/** The keys a button may have; any other key makes Discord ignore the whole card. */
const BUTTON_KEYS = new Set(['id', 'type', 'url', 'style', 'label', 'emoji', 'disabled']);

/** The picture and video files Discord shows. */
const MEDIA_EXTENSION = /\.(png|gif|jpe?g|webp|avif|mp4|webm|mov)$/i;

type Picture = { media: { url: string }; description?: string };
type LinkButton = { type: typeof COMPONENT.button; style: typeof LINK_BUTTON; label: string; url: string };
type Part =
  | { type: typeof COMPONENT.text; content: string }
  | { type: typeof COMPONENT.gallery; items: Picture[] }
  | { type: typeof COMPONENT.separator; divider: boolean; spacing: 1 | 2 }
  | { type: typeof COMPONENT.actionRow; components: LinkButton[] };

/** The card as Discord expects it: one Container under `component`, nothing next to it. */
export interface DiscordEmbedPayload {
  component: { type: typeof COMPONENT.container; accent_color: number; components: Part[] };
}

/**
 * Text as Discord should show it: as plain text. Markdown characters are escaped, so a title like
 * "**Acme** [click](…)" can't turn bold, add a link or mention someone.
 */
export function escapeMarkdown(text: string): string {
  return (
    text
      .replace(/[\\*_~`|[\]()<>]/g, '\\$&')
      // "#", ">" and "-" only mean something at the start of a line (heading, quote, list).
      .replace(/^([#>-])/gm, '\\$1')
  );
}

/** The card for a page (see the drawing at the top). */
export function buildDiscordEmbed(page: DiscordEmbedPage): DiscordEmbedPayload {
  const pageUrl = absoluteUrl(page.path);
  const parts: Part[] = [titleText(page, pageUrl)];

  const picture = pictureOf(page);
  if (picture) parts.push(picture);

  if (page.lines?.length) parts.push({ type: COMPONENT.text, content: page.lines.join('\n') });

  const buttons = buttonsOf(page, pageUrl);
  if (buttons.length) {
    parts.push({ type: COMPONENT.separator, divider: true, spacing: 1 });
    for (const row of chunk(buttons, DISCORD_EMBED_LIMITS.buttonsPerRow)) {
      parts.push({ type: COMPONENT.actionRow, components: row });
    }
  }

  return { component: { type: COMPONENT.container, accent_color: DISCORD_ACCENT, components: parts } };
}

/**
 * The card as JSON. A linked file needs no escaping, but writing <, > and & as \u003c, \u003e
 * and \u0026 keeps the output safe inside a <script> too. Those escapes count toward Discord's
 * byte limit.
 */
export function serializeDiscordEmbed(payload: DiscordEmbedPayload): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Every rule the card breaks, in words; an empty list means Discord will show it. */
export function discordEmbedProblems(payload: DiscordEmbedPayload): string[] {
  const card = payload.component as { type?: unknown; components?: Record<string, unknown>[] } | undefined;
  if (Object.keys(payload).length !== 1 || card?.type !== COMPONENT.container) {
    return ['The card must be one Container under `component`, with nothing next to it.'];
  }

  const parts = card.components ?? [];
  return [...parts.flatMap(partProblems), ...limitProblems(payload, parts)];
}

/** The card as JSON, or null when it breaks a rule (the problems are logged). */
export function discordEmbed(page: DiscordEmbedPage): string | null {
  const payload = buildDiscordEmbed(page);
  const problems = discordEmbedProblems(payload);
  if (problems.length) {
    console.warn(`[discord-embed] ${page.path} breaks Discord's rules: ${problems.join(' ')}`);
    return null;
  }
  return serializeDiscordEmbed(payload);
}

/** Where a page's card file is: /docs/embed/embed.json for /docs/, /docs/embed/<slugs>/embed.json for the rest. */
export function discordEmbedPath(slugs: string[]): string {
  return slugs.length === 0 ? '/docs/embed/embed.json' : `/docs/embed/${slugs.join('/')}/embed.json`;
}

const UPDATED = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });

/**
 * A docs page's card: its title and description, its share picture, where it sits in the docs,
 * when it last changed, and the pages most readers go to next.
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

// ---- Building the parts ------------------------------------------------------------------

/** The title line, linked to the page, with the description under it. */
function titleText(page: DiscordEmbedPage, pageUrl: string): Part {
  let text = `## [${escapeMarkdown(page.title)}](${pageUrl})`;
  const description = page.description?.trim();
  if (description) text += `\n${escapeMarkdown(description)}`;
  return { type: COMPONENT.text, content: text };
}

/**
 * The share picture, or undefined when there is none or Discord couldn't show it (a URL without
 * a file extension); the rest of the card still shows.
 */
function pictureOf(page: DiscordEmbedPage): Part | undefined {
  if (!page.image) return undefined;
  const url = siteUrl(page.image.url);
  if (!isMediaUrl(url)) return undefined;

  const picture: Picture = { media: { url } };
  if (page.image.alt) picture.description = page.image.alt;
  return { type: COMPONENT.gallery, items: [picture] };
}

/** The link buttons, without one back to the page itself and without repeats. */
function buttonsOf(page: DiscordEmbedPage, pageUrl: string): LinkButton[] {
  const buttons: LinkButton[] = [];
  for (const button of page.buttons) {
    const url = siteUrl(button.href);
    const alreadyThere = buttons.some((b) => b.url === url);
    if (sameUrl(url, pageUrl) || alreadyThere) continue;
    buttons.push({ type: COMPONENT.button, style: LINK_BUTTON, label: button.label, url });
  }
  return buttons;
}

// ---- Checking the rules ------------------------------------------------------------------

/** What is wrong with one part: a component Discord doesn't allow, a picture it can't show, or a button row it rejects. */
function partProblems(part: Record<string, unknown>): string[] {
  switch (part.type) {
    case COMPONENT.text:
    case COMPONENT.separator:
      return [];
    case COMPONENT.gallery:
      return galleryProblems((part.items ?? []) as Picture[]);
    case COMPONENT.actionRow:
      return buttonRowProblems((part.components ?? []) as Record<string, unknown>[]);
    default:
      return [`Component type ${String(part.type)} isn't allowed.`];
  }
}

/** A gallery holds 1 to 10 pictures, each a URL Discord can show, with a description of at most 1,024 characters. */
function galleryProblems(pictures: Picture[]): string[] {
  const problems: string[] = [];
  if (pictures.length < 1 || pictures.length > DISCORD_EMBED_LIMITS.galleryItems) {
    problems.push(`A gallery holds ${pictures.length} pictures (1 to 10).`);
  }

  for (const picture of pictures) {
    const url = picture.media?.url ?? '';
    if (!isMediaUrl(url)) problems.push(`Picture URL Discord won't show: ${url}`);

    const description = picture.description ?? '';
    if (description.length > DISCORD_EMBED_LIMITS.pictureDescriptionLength) {
      problems.push(`A picture description is ${description.length} characters (at most 1024).`);
    }
  }
  return problems;
}

function buttonRowProblems(row: Record<string, unknown>[]): string[] {
  const problems: string[] = [];
  if (row.length < 1 || row.length > DISCORD_EMBED_LIMITS.buttonsPerRow) {
    problems.push(`A row holds ${row.length} buttons (1 to 5).`);
  }

  for (const button of row) {
    const unknownKeys = Object.keys(button).filter((key) => !BUTTON_KEYS.has(key));
    if (unknownKeys.length) problems.push(`Button keys Discord rejects: ${unknownKeys.join(', ')}`);

    if (button.type !== COMPONENT.button || button.style !== LINK_BUTTON) problems.push('Only link buttons are allowed.');

    const label = String(button.label ?? '');
    if (!label || label.length > DISCORD_EMBED_LIMITS.labelLength) {
      problems.push(`Button label must be 1 to 80 characters: "${label}"`);
    }

    const url = String(button.url ?? '');
    if (!isWebUrl(url) || url.length > DISCORD_EMBED_LIMITS.buttonUrlLength) {
      problems.push(`Button URL Discord won't accept: ${url}`);
    }
  }
  return problems;
}

/** The card's size against Discord's limits: components, pictures, text and bytes. */
function limitProblems(payload: DiscordEmbedPayload, parts: Record<string, unknown>[]): string[] {
  const problems: string[] = [];
  const rows = parts.filter((p) => p.type === COMPONENT.actionRow);
  const galleries = parts.filter((p) => p.type === COMPONENT.gallery);

  // The card itself, each part, and each button.
  const components = 1 + parts.length + rows.reduce((n, row) => n + ((row.components as unknown[]) ?? []).length, 0);
  if (components > DISCORD_EMBED_LIMITS.components) problems.push(`${components} components (at most 40).`);

  const pictures = galleries.reduce((n, gallery) => n + ((gallery.items as unknown[]) ?? []).length, 0);
  if (pictures > DISCORD_EMBED_LIMITS.galleryItems) problems.push(`${pictures} pictures (at most 10).`);

  const characters = textLength(parts);
  if (characters > DISCORD_EMBED_LIMITS.textLength) problems.push(`${characters} characters of text (at most 4000).`);

  const bytes = new TextEncoder().encode(serializeDiscordEmbed(payload)).length;
  if (bytes > DISCORD_EMBED_LIMITS.bytes) problems.push(`${bytes} bytes (at most ${DISCORD_EMBED_LIMITS.bytes}).`);

  return problems;
}

/** All the text a reader sees: text parts, picture descriptions and button labels. */
function textLength(parts: Record<string, unknown>[]): number {
  let length = 0;
  for (const part of parts) {
    if (part.type === COMPONENT.text) length += String(part.content ?? '').length;
    if (part.type === COMPONENT.gallery) {
      for (const picture of (part.items ?? []) as Picture[]) length += (picture.description ?? '').length;
    }
    if (part.type === COMPONENT.actionRow) {
      for (const button of (part.components ?? []) as LinkButton[]) length += (button.label ?? '').length;
    }
  }
  return length;
}

// ---- URLs ----------------------------------------------------------------------------------

/** A path on pelican.dev becomes a full URL; a full URL stays as it is. Files keep their name (no trailing slash). */
function siteUrl(href: string): string {
  return /^https?:\/\//i.test(href) ? href : new URL(href, SITE_URL).toString();
}

/** The same address, ignoring a #section and a trailing slash. */
function sameUrl(a: string, b: string): boolean {
  const bare = (url: string) => url.replace(/#.*$/, '').replace(/\/+$/, '');
  return bare(a) === bare(b);
}

function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

/** A picture or video Discord can show: http(s), a known file extension, at most 2,048 characters. */
function isMediaUrl(url: string): boolean {
  return isWebUrl(url) && url.length <= DISCORD_EMBED_LIMITS.mediaUrlLength && MEDIA_EXTENSION.test(new URL(url).pathname);
}

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}
