/** Links that appear in more than one place (nav, homepage, footer). */
export const links = {
  install: '/docs/panel/install/#the-install-script',
  wings: '/docs/wings/install/',
  webserver: '/docs/panel/webserver-config/',
  ssl: '/docs/guides/ssl/',
  migrate: '/docs/guides/migrating-from-pterodactyl/',
  demo: 'https://demo.pelican.dev',
  github: 'https://github.com/pelican/panel',
  docsRepo: 'https://github.com/pelican/docs',
  discord: 'https://discord.gg/pelican-panel',
  // The Hub's own pages on the same host (pelican.dev, or the preview host).
  hub: '/',
  plugins: '/plugins',
  eggs: '/eggs/',
} as const;
