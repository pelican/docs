// bun test lib/discord-embed.test.mjs
// Discord drops a component embed when one rule fails, so the docs' payload is checked against
// all of them: under 3,000 bytes, link buttons only, no button back to the page itself.
import { describe, expect, test } from 'bun:test';
import {
  buildDiscordEmbed,
  discordEmbed,
  discordEmbedPath,
  discordEmbedProblems,
  docsDiscordEmbed,
  escapeMarkdown,
  serializeDiscordEmbed,
} from './discord-embed.ts';

const buttons = (payload) => payload.component.components.flatMap((c) => (c.type === 1 ? c.components : []));

describe('docs pages', () => {
  const page = docsDiscordEmbed({
    title: 'Installing the Panel',
    description: 'Install the Pelican Panel with Docker: the one-command script, or Compose by hand.',
    url: '/docs/panel/install',
    slugs: ['panel', 'install'],
    folders: ['Panel'],
    lastModified: new Date('2026-12-01T10:00:00Z'),
  });

  test('a docs page follows Discord\'s rules, with its card, place and date', () => {
    const payload = buildDiscordEmbed(page);
    expect(discordEmbedProblems(payload)).toEqual([]);
    expect(payload.component.accent_color).toBe(0x38bdf8);

    const [heading, gallery, facts] = payload.component.components;
    expect(heading.content).toStartWith('## [Installing the Panel](https://pelican.dev/docs/panel/install/)');
    expect(gallery.items[0].media.url).toBe('https://pelican.dev/docs/og/panel/install/image.png');
    expect(facts.content).toBe('**Pelican docs**: Panel\n**Updated** December 1, 2026');
  });

  test('no button points back at the page', () => {
    const urls = buttons(buildDiscordEmbed(page)).map((b) => b.url);
    expect(urls).not.toContain('https://pelican.dev/docs/panel/install/');
    expect(urls).toContain('https://pelican.dev/docs/wings/install/');
    expect(urls).toContain('https://discord.gg/pelican-panel');
  });

  test('the docs home is "Pelican documentation", with its own card and file', () => {
    const index = docsDiscordEmbed({ title: 'Welcome to Pelican!', url: '/docs', slugs: [], folders: [] });
    const payload = buildDiscordEmbed(index);
    expect(discordEmbedProblems(payload)).toEqual([]);
    expect(payload.component.components[0].content).toStartWith('## [Pelican documentation](https://pelican.dev/docs/)');
    expect(discordEmbedPath([])).toBe('/docs/embed/embed.json');
    expect(discordEmbedPath(['panel', 'install'])).toBe('/docs/embed/panel/install/embed.json');
  });
});

describe('buildDiscordEmbed', () => {
  test('drops the page\'s own link and duplicates, and puts five buttons to a row', () => {
    const payload = buildDiscordEmbed({
      title: 'Plugins',
      path: '/docs/guides/plugins',
      buttons: [
        { label: 'Self', href: '/docs/guides/plugins/' },
        { label: 'Wings', href: '/docs/wings/install/' },
        { label: 'Wings again', href: '/docs/wings/install/' },
        ...Array.from({ length: 6 }, (_, i) => ({ label: `Link ${i}`, href: `https://example.com/${i}` })),
      ],
    });
    const rows = payload.component.components.filter((c) => c.type === 1);
    expect(rows).toHaveLength(2);
    expect(rows[0].components).toHaveLength(5);
    expect(buttons(payload).map((b) => b.label)).toEqual(['Wings', 'Link 0', 'Link 1', 'Link 2', 'Link 3', 'Link 4', 'Link 5']);
    expect(discordEmbedProblems(payload)).toEqual([]);
  });

  test('leaves out a picture Discord cannot show, and keeps the rest', () => {
    const payload = buildDiscordEmbed({
      title: 'Docs',
      path: '/docs/panel/update',
      image: { url: 'https://cdn.example.com/card?id=1' },
      buttons: [{ label: 'Wings', href: '/docs/wings/install/' }],
    });
    expect(payload.component.components.map((c) => c.type)).toEqual([10, 14, 1]);
  });

  test('escapes markdown, links and mentions', () => {
    expect(escapeMarkdown('**bold** [x](https://evil.example) <@123> a-b')).toBe(
      '\\*\\*bold\\*\\* \\[x\\]\\(https://evil.example\\) \\<@123\\> a-b',
    );
    expect(escapeMarkdown('# Big\n- item\n> quote')).toBe('\\# Big\n\\- item\n\\> quote');
  });

  test('keeps spaces as they are and escapes line separators', () => {
    const json = serializeDiscordEmbed(buildDiscordEmbed({ title: 'Two words\u2028here', path: '/docs', buttons: [] }));
    expect(json).toContain('Two words\\u2028here');
  });

  test('the file never holds a closing script tag', () => {
    const json = serializeDiscordEmbed(buildDiscordEmbed({ title: '</script><b>', path: '/docs', buttons: [] }));
    expect(json).not.toContain('</script>');
    expect(json).not.toContain('<b>');
  });

  test('a picture description over 1,024 characters, or an empty gallery, is refused', () => {
    const card = buildDiscordEmbed({ title: 'Docs', path: '/docs', image: { url: '/docs/og/image.png', alt: 'x'.repeat(1025) }, buttons: [] });
    expect(discordEmbedProblems(card)).toEqual(['A picture description is 1025 characters (at most 1024).']);

    card.component.components[1].items = [];
    expect(discordEmbedProblems(card)).toEqual(['A gallery holds 0 pictures (1 to 10).']);
  });

  test('a payload over 3,000 bytes is refused', () => {
    expect(discordEmbed({ title: 'Big', path: '/docs', lines: ['x'.repeat(3500)], buttons: [] })).toBeNull();
  });
});
