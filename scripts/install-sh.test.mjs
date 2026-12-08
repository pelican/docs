// bun test scripts/install-sh.test.mjs
// public/install.sh (pelican.dev/install.sh), run for real in --dry-run: the options and their
// errors, the files it writes (pelican.env, stack.yml, deploy.sh) for each profile, with and
// without a domain, with the data in volumes or in folders (--data-in-dir), that a second run
// keeps the keys and passwords, and what deploy.sh writes
// (Traefik's routes) and hands to `docker stack deploy` (with a stub docker), and how Docker is
// installed on each distribution (a fake os-release). Also shellcheck, when it's installed. The script lives in public/ (served as it
// is), so its test lives here.
import { describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';

const SCRIPT = join(import.meta.dir, '..', 'public', 'install.sh');

/** A bash of version 4 or newer (the script's servers have 5; macOS ships 3.2 as /bin/bash). */
function findBash() {
  for (const bash of ['/opt/homebrew/bin/bash', '/usr/local/bin/bash', '/usr/bin/bash', '/bin/bash', Bun.which('bash')]) {
    if (!bash || !existsSync(bash)) continue;
    const { stdout } = Bun.spawnSync([bash, '-c', 'echo ${BASH_VERSINFO[0]}']);
    if (Number(stdout.toString().trim()) >= 4) return bash;
  }
  return null;
}

const BASH = findBash();
const suite = BASH ? describe : describe.skip;

function install(args, env = {}) {
  const result = Bun.spawnSync([BASH, SCRIPT, ...args], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
    stdin: 'ignore',
  });
  return { code: result.exitCode, out: result.stdout.toString() + result.stderr.toString() };
}

function dryRun(extra = [], dir = mkdtempSync(join(tmpdir(), 'pelican-install-')), env = {}) {
  const result = install(['--dry-run', '--dir', dir, ...extra], env);
  return { ...result, dir };
}

const BASE = ['--domain', 'panel.example.com', '--email', 'admin@pelican.test'];
const IP = ['--ip', '203.0.113.10']; // no domain: the Panel on the server's IP (given, as a dry run doesn't look it up)

/** pelican.env as an object (KEY='value' lines). */
function settings(dir) {
  const values = {};
  for (const line of readFileSync(join(dir, 'pelican.env'), 'utf8').split('\n')) {
    const match = line.match(/^([A-Z_][A-Z0-9_]*)='(.*)'$/);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

const stack = (dir) => parse(readFileSync(join(dir, 'stack.yml'), 'utf8'));

suite('install.sh options', () => {
  test('--help lists the options and their environment variables, and exits 0', () => {
    const { code, out } = install(['--help']);
    expect(code).toBe(0);
    for (const flag of ['--interactive', '--domain', '--email', '--ip', '--profile', '--wings', '--wings-domain', '--no-traefik', '--port', '--dry-run', '--staging', '--data-in-dir']) {
      expect(out).toContain(flag);
    }
    for (const name of ['PELICAN_DOMAIN', 'PELICAN_EMAIL', 'PELICAN_PROFILE', 'PELICAN_WINGS', 'PELICAN_IP', 'PELICAN_INTERACTIVE', 'PELICAN_TRAEFIK', 'PELICAN_PORT', 'PELICAN_DATA_IN_DIR']) {
      expect(out).toContain(name);
    }
    expect(out).not.toContain('--yes'); // not asking is the default; there's nothing to say yes to
  });

  test('an unknown option fails with exit 2', () => {
    expect(install(['--nope']).code).toBe(2);
  });

  test('it asks nothing by default: no options means the Panel on the IP, quick, no Wings', () => {
    const { code, out, dir } = dryRun(IP);
    expect(code).toBe(0);
    expect(settings(dir)).toMatchObject({ PANEL_DOMAIN: '', PANEL_IP: '203.0.113.10', LE_EMAIL: '', PROFILE: 'quick', WINGS_DOMAIN: '' });
    expect(out).not.toContain('Wings:');
    // A domain needs an email; without --interactive that's an error naming both ways to give it.
    expect(dryRun(['--domain', 'panel.example.com']).out).toContain('--email (or PELICAN_EMAIL) is needed with --domain');
  });

  test('--yes from older instructions is still accepted', () => {
    expect(dryRun([...IP, '--yes']).code).toBe(0);
  });

  test('every option can be an environment variable, and the option wins over it', () => {
    const fromEnv = dryRun([], undefined, {
      PELICAN_DOMAIN: 'panel.example.com',
      PELICAN_EMAIL: 'admin@pelican.test',
      PELICAN_PROFILE: 'production',
      PELICAN_WINGS: 'yes',
      PELICAN_WINGS_DOMAIN: 'node.example.com',
      PELICAN_STAGING: '1',
    });
    expect(fromEnv.code).toBe(0);
    expect(settings(fromEnv.dir)).toMatchObject({
      PANEL_DOMAIN: 'panel.example.com',
      LE_EMAIL: 'admin@pelican.test',
      PROFILE: 'production',
      WINGS_DOMAIN: 'node.example.com',
      LE_CA_SERVER: 'https://acme-staging-v02.api.letsencrypt.org/directory',
    });

    const overridden = dryRun(['--profile', 'quick', '--no-wings'], undefined, { PELICAN_PROFILE: 'production', PELICAN_WINGS: '1', PELICAN_IP: '203.0.113.10' });
    expect(settings(overridden.dir)).toMatchObject({ PROFILE: 'quick', WINGS_DOMAIN: '', PANEL_IP: '203.0.113.10' });
  });

  test('bad values are refused before anything is written', () => {
    const domain = dryRun(['--domain', 'not a domain', '--email', 'admin@pelican.test']);
    expect(domain.code).not.toBe(0);
    expect(domain.out).toContain("isn't a domain name");
    expect(existsSync(join(domain.dir, 'pelican.env'))).toBe(false);

    expect(dryRun(['--domain', 'panel.example.com', '--email', "o'brien@example.com"]).out).toContain("isn't an email");
    expect(dryRun([...BASE, '--profile', 'enterprise']).out).toContain('--profile is quick or production');
    expect(dryRun(['--ip', '300.1.2.3']).out).toContain("isn't an IPv4 address");
    // Let's Encrypt refuses contacts at example.com (seen on a real run): a real run stops before
    // touching anything (here as non-root, it stops at that check, before the root check)...
    const real = install(['--dir', mkdtempSync(join(tmpdir(), 'pelican-install-')), '--domain', 'panel.example.com', '--email', 'admin@example.com']);
    expect(real.code).not.toBe(0);
    expect(real.out).toContain("Let's Encrypt refuses addresses at example.com");
    // ...while a dry run, which only shows the plan, warns and goes on (the docs' example uses it).
    const preview = dryRun(['--domain', 'panel.example.com', '--email', 'you@example.com']);
    expect(preview.code).toBe(0);
    expect(preview.out).toContain('use a real email for the real run');
  });

  test('with a domain, Wings needs its own; without one, it needs none (and may not have one)', () => {
    expect(dryRun([...BASE, '--wings']).out).toContain('--wings-domain (or PELICAN_WINGS_DOMAIN) is needed');
    expect(dryRun([...BASE, '--wings', '--wings-domain', 'panel.example.com']).out).toContain('Wings needs its own domain');
    const ip = dryRun([...IP, '--wings']);
    expect(ip.code).toBe(0);
    expect(ip.out).toContain('http://203.0.113.10:8080');
    expect(settings(ip.dir).WINGS_DOMAIN).toBe('');
    expect(dryRun([...IP, '--wings', '--wings-domain', 'node.example.com']).out).toContain('--wings-domain needs --domain');
  });

  test('--interactive without a terminal stops and says to pass the options instead', () => {
    const { code, out } = install(['--dry-run', '--interactive', ...BASE]);
    expect(code).not.toBe(0);
    expect(out).toContain('--interactive needs a terminal');
    expect(install(['--dry-run', ...BASE], { PELICAN_INTERACTIVE: '1' }).out).toContain('--interactive needs a terminal');
  });
});

suite('install.sh files', () => {
  test('quick: Traefik and the Panel, nothing else; secrets stay in pelican.env', () => {
    const { code, out, dir } = dryRun(BASE);
    expect(code).toBe(0);
    expect(out).toContain('Dry run: nothing changed');

    const env = settings(dir);
    expect(env.PROFILE).toBe('quick');
    expect(env.PANEL_DOMAIN).toBe('panel.example.com');
    expect(env.APP_KEY).toMatch(/^base64:[A-Za-z0-9+/]{43}=$/);
    expect(env.DB_PASSWORD).toBeUndefined();
    expect(statSync(join(dir, 'pelican.env')).mode & 0o777).toBe(0o600);
    expect(out).not.toContain(env.APP_KEY);

    const file = stack(dir);
    expect(Object.keys(file.services).sort()).toEqual(['panel', 'traefik']);
    expect(readFileSync(join(dir, 'stack.yml'), 'utf8')).not.toContain('#PRODUCTION');

    // Traefik: real client IPs (host mode), routes from the file deploy.sh writes, Let's Encrypt
    // from pelican.env, and no Docker socket (it doesn't need one).
    const traefik = file.services.traefik;
    expect(traefik.ports).toEqual([
      { target: 80, published: 80, protocol: 'tcp', mode: 'host' },
      { target: 443, published: 443, protocol: 'tcp', mode: 'host' },
    ]);
    expect(traefik.command).toContain('--providers.file.directory=/etc/traefik/dynamic');
    expect(traefik.command).toContain('--certificatesResolvers.letsencrypt.acme.caServer=${LE_CA_SERVER}');
    expect(traefik.command.join(' ')).not.toContain('providers.swarm');
    expect(traefik.volumes.join(' ')).not.toContain('docker.sock');
    expect(traefik.deploy.placement.constraints).toEqual(['node.id == ${SWARM_NODE_ID}']);

    // The Panel: behind Traefik, trusting only the public network it shares with Traefik.
    const panel = file.services.panel;
    expect(panel.environment).toMatchObject({
      APP_URL: '${PANEL_URL}',
      APP_KEY: '${APP_KEY}',
      BEHIND_PROXY: 'true',
      TRUSTED_PROXIES: '${TRUSTED_PROXIES}', // deploy.sh: PUBLIC_SUBNET with Traefik
    });
    expect(panel.ports).toBeUndefined(); // only Traefik is reached from outside
    expect(env.PROXY).toBe('traefik');
    expect(panel.environment.DB_CONNECTION).toBeUndefined();
    expect(panel.volumes).toContain('pelican-plugins:/var/www/html/plugins');
    expect(panel.deploy.labels).toBeUndefined();
    expect(file.networks.public.ipam.config[0].subnet).toBe('${PUBLIC_SUBNET}');
    expect(env.PUBLIC_SUBNET).toBe('10.203.250.0/24');
    // Traefik is pinned to an exact version (updates are deliberate), unless asked otherwise.
    expect(env.TRAEFIK_IMAGE).toMatch(/^traefik:v\d+\.\d+\.\d+$/);
    expect(settings(dryRun(BASE, undefined, { PELICAN_TRAEFIK_IMAGE: 'traefik:v3.6.25' }).dir).TRAEFIK_IMAGE).toBe('traefik:v3.6.25');
  });

  test('production: MariaDB and Redis on an internal network, with generated passwords', () => {
    const { code, dir } = dryRun([...BASE, '--profile', 'production']);
    expect(code).toBe(0);
    const env = settings(dir);
    expect(env.DB_PASSWORD).toMatch(/^[A-Za-z0-9]{32}$/);
    expect(env.DB_ROOT_PASSWORD).toMatch(/^[A-Za-z0-9]{32}$/);
    expect(env.DB_PASSWORD).not.toBe(env.DB_ROOT_PASSWORD);

    const file = stack(dir);
    expect(Object.keys(file.services).sort()).toEqual(['cache', 'database', 'panel', 'traefik']);
    expect(file.services.panel.environment).toMatchObject({
      DB_CONNECTION: 'mariadb',
      DB_HOST: 'database',
      DB_PASSWORD: '${DB_PASSWORD}',
      CACHE_STORE: 'redis',
      SESSION_DRIVER: 'redis',
      QUEUE_CONNECTION: 'redis',
      REDIS_HOST: 'cache',
    });
    expect(file.services.panel.networks).toEqual(['public', 'internal']);
    expect(file.services.database.networks).toEqual(['internal']);
    expect(file.services.database.environment.MARIADB_PASSWORD).toBe('${DB_PASSWORD}');
    expect(file.networks.internal).toEqual({ driver: 'overlay', internal: true });
    expect(Object.keys(file.volumes)).toEqual(expect.arrayContaining(['pelican-db', 'pelican-redis']));
  });

  test('a second run keeps APP_KEY and the passwords, and refuses to switch profiles', () => {
    const first = dryRun([...BASE, '--profile', 'production']);
    const before = settings(first.dir);
    const again = dryRun([], first.dir); // everything comes from pelican.env
    expect(again.code).toBe(0);
    expect(again.out).toContain('keeping its keys and passwords');
    const after = settings(first.dir);
    expect(after.APP_KEY).toBe(before.APP_KEY);
    expect(after.DB_PASSWORD).toBe(before.DB_PASSWORD);
    expect(after.DB_ROOT_PASSWORD).toBe(before.DB_ROOT_PASSWORD);

    const switched = dryRun(['--profile', 'quick'], first.dir);
    expect(switched.code).not.toBe(0);
    expect(switched.out).toContain('uses the production profile');
  });

  test("--staging uses Let's Encrypt staging; running again without it goes back to real certificates", () => {
    const { dir } = dryRun([...BASE, '--staging']);
    expect(settings(dir).LE_CA_SERVER).toBe('https://acme-staging-v02.api.letsencrypt.org/directory');
    expect(dryRun([...BASE, '--staging'], dir).code).toBe(0);
    expect(settings(dir).LE_CA_SERVER).toBe('https://acme-staging-v02.api.letsencrypt.org/directory');

    const again = dryRun([], dir);
    expect(again.out).toContain('Moving from Let\'s Encrypt staging to real certificates');
    expect(settings(dir).LE_CA_SERVER).toBe('https://acme-v02.api.letsencrypt.org/directory');
  });

  test('another CA set by hand in pelican.env is kept on a second run', () => {
    const { dir } = dryRun(BASE);
    const file = join(dir, 'pelican.env');
    writeFileSync(file, readFileSync(file, 'utf8').replace(/^LE_CA_SERVER=.*$/m, "LE_CA_SERVER='https://acme.zerossl.com/v2/DV90'"));
    expect(dryRun([], dir).code).toBe(0);
    expect(settings(dir).LE_CA_SERVER).toBe('https://acme.zerossl.com/v2/DV90');
  });

  test('a second run keeps the public subnet chosen on the first, unless PELICAN_PUBLIC_SUBNET says otherwise', () => {
    const { dir } = dryRun(IP, undefined, { PELICAN_PUBLIC_SUBNET: '10.99.1.0/24' });
    expect(dryRun([], dir).code).toBe(0);
    expect(settings(dir).PUBLIC_SUBNET).toBe('10.99.1.0/24');
    expect(dryRun([], dir, { PELICAN_PUBLIC_SUBNET: '10.99.3.0/24' }).code).toBe(0);
    expect(settings(dir).PUBLIC_SUBNET).toBe('10.99.3.0/24');
  });

  test('Wings is downloaded beside the binary and renamed over it (a running one can be replaced, not written)', () => {
    const { out } = dryRun([...IP, '--wings']);
    expect(out).toContain('-o /usr/local/bin/wings.new');
    expect(out).toContain('mv -f /usr/local/bin/wings.new /usr/local/bin/wings');
    expect(out).not.toContain('-o /usr/local/bin/wings ');
  });

  test('the address ranges can be changed for networks that clash', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pelican-install-'));
    const result = install(['--dry-run', '--dir', dir, ...BASE], {
      PELICAN_PUBLIC_SUBNET: '10.99.1.0/24',
      PELICAN_GWBRIDGE_SUBNET: '10.99.2.0/24',
    });
    expect(result.code).toBe(0);
    expect(settings(dir).PUBLIC_SUBNET).toBe('10.99.1.0/24');
    expect(settings(dir).WINGS_UPSTREAM).toBe('http://10.99.2.1:8080');
    expect(result.out).toContain('--subnet 10.99.2.0/24');
  });
});

const OWN = ['--no-traefik', '--domain', 'panel.example.com']; // the server's own proxy serves the Panel

suite('install.sh without Traefik', () => {
  test('the Panel listens on port 8000 for your proxy; no Traefik, no certificates, no email', () => {
    const { code, out, dir } = dryRun(OWN);
    expect(code).toBe(0);
    expect(out).toContain('https://panel.example.com  ->  http://127.0.0.1:8000');
    expect(out).toContain("block it in your provider's firewall");
    expect(out).not.toContain('pelican_traefik');

    expect(settings(dir)).toMatchObject({ PROXY: 'none', PANEL_PORT: '8000', PANEL_DOMAIN: 'panel.example.com', LE_EMAIL: '', TRUSTED_PROXIES: '10.204.0.0/24' });
    const file = stack(dir);
    expect(Object.keys(file.services)).toEqual(['panel']);
    expect(Object.keys(file.volumes)).not.toContain('letsencrypt');
    expect(file.services.panel.ports).toEqual([{ target: 80, published: '${PANEL_PORT}', protocol: 'tcp', mode: 'host' }]);
    expect(file.services.panel.environment.TRUSTED_PROXIES).toBe('${TRUSTED_PROXIES}');
    expect(readFileSync(join(dir, 'stack.yml'), 'utf8')).not.toMatch(/^#\/?(TRAEFIK|OWN_PROXY)$/m);

    // The production profile works the same way, with its database and cache.
    const production = stack(dryRun([...OWN, '--profile', 'production']).dir);
    expect(Object.keys(production.services).sort()).toEqual(['cache', 'database', 'panel']);
  });

  test('as environment variables too, with another port', () => {
    const { code, dir } = dryRun([], undefined, { PELICAN_TRAEFIK: '0', PELICAN_PORT: '8123', PELICAN_DOMAIN: 'panel.example.com' });
    expect(code).toBe(0);
    expect(settings(dir)).toMatchObject({ PROXY: 'none', PANEL_PORT: '8123' });
  });

  test('it needs a domain and a valid port, --port needs --no-traefik, and Wings keeps its ports', () => {
    expect(dryRun(['--no-traefik', ...IP]).out).toContain('--no-traefik needs --domain');
    expect(dryRun([...OWN, '--port', '0']).out).toContain('--port is a port number');
    expect(dryRun([...OWN, '--port', '70000']).out).toContain('--port is a port number');
    expect(dryRun([...OWN, '--port', 'http']).out).toContain('--port is a port number');
    expect(dryRun([...BASE, '--port', '8123']).out).toContain('--port is for --no-traefik');
    expect(dryRun([...OWN, '--wings', '--port', '8080']).out).toContain('Wings uses port 8080');
  });

  test('Wings needs no domain from the script: your proxy serves it', () => {
    const { code, out, dir } = dryRun([...OWN, '--wings']);
    expect(code).toBe(0);
    expect(settings(dir).WINGS_DOMAIN).toBe('');
    expect(out).toContain('forward it to\n         http://127.0.0.1:8080, with WebSocket upgrades');
  });

  test('a second run keeps it, and --traefik switches back', () => {
    const { dir } = dryRun([...OWN, '--port', '8123']);
    expect(dryRun([], dir).code).toBe(0);
    expect(settings(dir)).toMatchObject({ PROXY: 'none', PANEL_PORT: '8123' });

    expect(dryRun(['--traefik'], dir).out).toContain('--email (or PELICAN_EMAIL) is needed'); // Traefik's certificate needs it
    expect(dryRun(['--traefik', '--email', 'admin@pelican.test'], dir).code).toBe(0);
    expect(settings(dir)).toMatchObject({ PROXY: 'traefik', PANEL_DOMAIN: 'panel.example.com' });
    expect(Object.keys(stack(dir).services).sort()).toEqual(['panel', 'traefik']);
  });

  test('a port and trusted proxies of your own survive a trip to Traefik and back', () => {
    const { dir } = dryRun([...OWN, '--port', '8123']);
    const file = join(dir, 'pelican.env');
    writeFileSync(file, readFileSync(file, 'utf8').replace(/^TRUSTED_PROXIES=.*$/m, "TRUSTED_PROXIES='10.204.0.0/24,192.0.2.7'"));
    dryRun(['--traefik', '--email', 'admin@pelican.test'], dir);
    expect(dryRun(['--no-traefik'], dir).code).toBe(0);
    expect(settings(dir)).toMatchObject({ PROXY: 'none', PANEL_PORT: '8123', TRUSTED_PROXIES: '10.204.0.0/24,192.0.2.7' });
  });

  test('Wings is remembered on a second run, also without a domain of its own', () => {
    const { dir } = dryRun([...OWN, '--wings']);
    expect(settings(dir).WINGS).toBe('yes');
    const again = dryRun([], dir);
    expect(again.out).toContain('Wings:    port 8080');
    expect(settings(dir).WINGS).toBe('yes');
    expect(dryRun(['--no-wings'], dir).code).toBe(0);
    expect(settings(dir).WINGS).toBe('no');
  });

  test('an install from before this option has no PROXY, and stays on Traefik', () => {
    const { dir } = dryRun(BASE);
    const file = join(dir, 'pelican.env');
    writeFileSync(file, readFileSync(file, 'utf8').replace(/^(PROXY|PANEL_PORT)=.*\n/gm, ''));
    expect(dryRun([], dir).code).toBe(0);
    expect(settings(dir).PROXY).toBe('traefik');
  });
});

/** A volume that binds the folder data/<folder> next to stack.yml (--data-in-dir). */
const bound = (folder) => ({ driver: 'local', driver_opts: { type: 'none', o: 'bind', device: `\${PELICAN_DIR}/data/${folder}` } });

suite('install.sh --data-in-dir', () => {
  test('by default the data stays in Docker volumes', () => {
    const { code, dir } = dryRun([...BASE, '--profile', 'production']);
    expect(code).toBe(0);
    expect(settings(dir).DATA_IN_DIR).toBe('no');
    expect(Object.values(stack(dir).volumes).every((volume) => volume === null)).toBe(true);
    expect(existsSync(join(dir, 'data'))).toBe(false);
  });

  test('each volume keeps its name and binds a folder in data/, owned by the user its image runs as', () => {
    const { code, out, dir } = dryRun([...BASE, '--data-in-dir']);
    expect(code).toBe(0);
    expect(settings(dir).DATA_IN_DIR).toBe('yes');
    const file = stack(dir);
    expect(file.volumes).toEqual({
      letsencrypt: bound('letsencrypt'),
      'pelican-data': bound('panel'),
      'pelican-logs': bound('logs'),
      'pelican-plugins': bound('plugins'),
    });
    expect(file.services.panel.volumes).toContain('pelican-data:/pelican-data');
    // Docker doesn't create a bound folder: the script does (in a dry run, in its temp folder),
    // and gives it to the image's user (in a dry run, only shown).
    for (const folder of ['letsencrypt', 'panel', 'logs', 'plugins']) expect(existsSync(join(dir, 'data', folder))).toBe(true);
    expect(statSync(join(dir, 'data')).mode & 0o777).toBe(0o700);
    expect(out).toContain(`chown 0:0 ${dir}/data/letsencrypt`); // Traefik: root
    expect(out).toContain(`chown 82:82 ${dir}/data/panel`); // the Panel: www-data
    expect(out).toContain(`chown 82:82 ${dir}/data/plugins`);
    expect(out).toContain(`Data:     ${dir}/data`);
  });

  test('the data path is the one deploy.sh gives Docker, however --dir is written', () => {
    // deploy.sh cds to the folder, so Docker gets /opt/pelican/data for "/opt/pelican/" or
    // "/opt/../opt/pelican"; the check for an earlier install's volumes and SELinux use the same.
    const dir = mkdtempSync(join(tmpdir(), 'pelican-install-'));
    for (const written of [`${dir}/`, `${dir}/../${dir.split('/').pop()}`]) {
      const { code, out } = install(['--dry-run', '--dir', written, ...BASE, '--data-in-dir']);
      expect(code).toBe(0);
      expect(out).toContain(`✓ ${dir}/data (the data, a folder per volume`);
    }
  });

  test('production: MariaDB and Redis get folders too, owned by mysql and redis', () => {
    const { code, out, dir } = dryRun([...BASE, '--profile', 'production'], undefined, { PELICAN_DATA_IN_DIR: '1' });
    expect(code).toBe(0);
    expect(stack(dir).volumes).toMatchObject({ 'pelican-db': bound('db'), 'pelican-redis': bound('redis') });
    expect(out).toContain(`chown 999:999 ${dir}/data/db`);
    expect(out).toContain(`chown 999:1000 ${dir}/data/redis`);
    expect(out).toContain('dump it');
  });

  test('a second run keeps it, and leaves the folders and what is in them alone', () => {
    const { dir } = dryRun([...BASE, '--data-in-dir']);
    writeFileSync(join(dir, 'data', 'panel', '.env'), 'APP_INSTALLED=true\n');
    const again = dryRun([], dir);
    expect(again.code).toBe(0);
    expect(settings(dir).DATA_IN_DIR).toBe('yes');
    expect(stack(dir).volumes['pelican-data']).toEqual(bound('panel'));
    expect(readFileSync(join(dir, 'data', 'panel', '.env'), 'utf8')).toBe('APP_INSTALLED=true\n');
    expect(again.out).not.toContain('chown');
  });

  test('an install is never switched between volumes and folders: its data would be left behind', () => {
    const volumes = dryRun(BASE);
    const toFolders = dryRun(['--data-in-dir'], volumes.dir);
    expect(toFolders.code).not.toBe(0);
    expect(toFolders.out).toContain('keeps its data in Docker volumes');
    expect(existsSync(join(volumes.dir, 'data'))).toBe(false);

    // An install from before the option has volumes, without DATA_IN_DIR in pelican.env.
    const file = join(volumes.dir, 'pelican.env');
    writeFileSync(file, readFileSync(file, 'utf8').replace(/^DATA_IN_DIR=.*\n/m, ''));
    expect(dryRun(['--data-in-dir'], volumes.dir).out).toContain('keeps its data in Docker volumes');
    expect(dryRun([], volumes.dir).code).toBe(0);
    expect(settings(volumes.dir).DATA_IN_DIR).toBe('no');

    const folders = dryRun([...BASE, '--data-in-dir']);
    const toVolumes = dryRun([], folders.dir, { PELICAN_DATA_IN_DIR: '0' });
    expect(toVolumes.code).not.toBe(0);
    expect(toVolumes.out).toContain('keeps its data in folders');
  });
});

/** A dry run on a server whose /etc/os-release says `release` (PELICAN_OS_RELEASE, for the tests). */
function dryRunOn(release) {
  const file = join(mkdtempSync(join(tmpdir(), 'pelican-os-')), 'os-release');
  writeFileSync(file, release);
  return dryRun(IP, undefined, { PELICAN_OS_RELEASE: file });
}

const CENTOS_REPO = 'curl -fsSL https://download.docker.com/linux/centos/docker-ce.repo -o /etc/yum.repos.d/docker-ce.repo';
const GET_DOCKER = 'curl -fsSL https://get.docker.com | CHANNEL=stable sh';

suite('install.sh Docker', () => {
  // get.docker.com sends these to Docker's repo named after them, which has no Docker Engine
  // packages: "Unable to find a match: docker-ce" (seen on Rocky 9).
  test.each([
    ['AlmaLinux 9', 'ID="almalinux"\nVERSION_ID="9.6"\nID_LIKE="rhel centos fedora"\n'],
    ['Rocky Linux 8', 'ID="rocky"\nVERSION_ID="8.10"\nID_LIKE="rhel centos fedora"\n'],
    ['Rocky Linux 10', 'ID="rocky"\nVERSION_ID="10.0"\nID_LIKE="rhel centos fedora"\n'],
    ['Oracle Linux 9', 'ID="ol"\nVERSION_ID="9.6"\nID_LIKE="fedora"\n'],
  ])('%s gets Docker from Docker\'s CentOS repo, not get.docker.com', (_name, release) => {
    const { code, out } = dryRunOn(release);
    expect(code).toBe(0);
    expect(out).toContain(CENTOS_REPO);
    expect(out).toContain('dnf -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin');
    expect(out).not.toContain('get.docker.com');
  });

  test.each([
    ['Ubuntu 24.04', 'ID=ubuntu\nVERSION_ID="24.04"\nID_LIKE=debian\n'],
    ['Debian 13', 'ID=debian\nVERSION_ID="13"\n'],
    ['CentOS Stream 10', 'ID="centos"\nVERSION_ID="10"\nID_LIKE="rhel fedora"\n'],
    ['RHEL 9', 'ID="rhel"\nVERSION_ID="9.6"\nID_LIKE="fedora"\n'],
    ['Fedora 43', 'ID=fedora\nVERSION_ID=43\n'],
    ['no os-release', ''],
  ])('%s keeps Docker\'s own script', (_name, release) => {
    const { code, out } = dryRunOn(release);
    expect(code).toBe(0);
    expect(out).toContain(GET_DOCKER);
    expect(out).not.toContain(CENTOS_REPO);
  });

  test('Docker is started after it is installed', () => {
    const { out } = dryRunOn('ID="rocky"\nVERSION_ID="9.6"\nID_LIKE="rhel centos fedora"\n');
    expect(out.indexOf('systemctl enable --now docker')).toBeGreaterThan(out.indexOf('dnf -y install docker-ce'));
  });
});

suite('deploy.sh', () => {
  /** Runs deploy.sh with a stub docker that records its arguments and environment. */
  function deploy(dir) {
    const bin = mkdtempSync(join(tmpdir(), 'pelican-bin-'));
    const record = join(bin, 'calls');
    writeFileSync(
      join(bin, 'docker'),
      `#!/bin/sh\n{ echo "ARGS $*"; echo "PANEL_URL=$PANEL_URL"; echo "PELICAN_DIR=$PELICAN_DIR"; echo "ACME_STORAGE=$ACME_STORAGE"; echo "APP_KEY_SET=\${APP_KEY:+yes}"; echo "TRUSTED_PROXIES=$TRUSTED_PROXIES"; } >> "${record}"\n`,
    );
    chmodSync(join(bin, 'docker'), 0o755);
    const result = Bun.spawnSync([BASH, join(dir, 'deploy.sh')], { env: { PATH: `${bin}:${process.env.PATH}` } });
    return {
      code: result.exitCode,
      err: result.stderr.toString(),
      calls: existsSync(record) ? readFileSync(record, 'utf8') : '',
    };
  }

  const routes = (dir) => parse(readFileSync(join(dir, 'traefik', 'pelican.yml'), 'utf8')).http;

  test('without a domain: the Panel on http://<IP>, on port 80 at any address, no HTTPS', () => {
    const { dir } = dryRun(IP);
    const { code, calls } = deploy(dir);
    expect(code).toBe(0);
    expect(calls).toMatch(/ARGS stack deploy (--detach=true )?--compose-file stack\.yml pelican/);
    expect(calls).toContain('PANEL_URL=http://203.0.113.10');
    expect(calls).toContain(`PELICAN_DIR=${dir}`);
    expect(calls).toContain('APP_KEY_SET=yes');
    expect(calls).toContain('TRUSTED_PROXIES=10.203.250.0/24'); // Traefik, on the public network
    expect(calls).not.toContain('service rm');

    const http = routes(dir);
    expect(http.routers).toEqual({
      'pelican-panel': { rule: 'PathPrefix(`/`)', priority: 1, entryPoints: ['web'], service: 'pelican-panel' },
    });
    expect(http.services['pelican-panel'].loadBalancer.servers).toEqual([{ url: 'http://panel:80' }]);
    expect(http.middlewares).toBeUndefined();
  });

  test('with a domain: HTTPS with Let\'s Encrypt, and plain HTTP sent to HTTPS', () => {
    const { dir } = dryRun(BASE);
    const { code, calls } = deploy(dir);
    expect(code).toBe(0);
    expect(calls).toContain('PANEL_URL=https://panel.example.com');
    expect(calls).toContain('ACME_STORAGE=acme.json');

    const http = routes(dir);
    expect(http.routers['pelican-panel']).toEqual({
      rule: 'Host(`panel.example.com`)',
      entryPoints: ['websecure'],
      service: 'pelican-panel',
      tls: { certResolver: 'letsencrypt' },
    });
    // HTTP to the Panel's name goes to HTTPS; anything else on port 80 (the bare IP) to the Panel.
    expect(http.routers['pelican-to-https']).toMatchObject({ rule: 'Host(`panel.example.com`)', entryPoints: ['web'], middlewares: ['pelican-to-https'] });
    expect(http.middlewares['pelican-to-https']).toEqual({ redirectScheme: { scheme: 'https', permanent: true } });
    expect(http.routers['pelican-to-domain']).toMatchObject({ rule: 'PathPrefix(`/`)', priority: 1, entryPoints: ['web'], middlewares: ['pelican-to-domain'] });
    expect(http.middlewares['pelican-to-domain']).toEqual({ redirectRegex: { regex: '^https?://[^/]+(.*)', replacement: 'https://panel.example.com${1}' } });
    expect(http.routers['pelican-wings']).toBeUndefined();
  });

  test('certificates are kept per CA: staging gets its own store, so its test certificates go with it', () => {
    const { dir } = dryRun([...BASE, '--staging']);
    expect(deploy(dir).calls).toContain('ACME_STORAGE=acme-acme-staging-v02.api.letsencrypt.org-directory.json');
    dryRun([], dir); // without --staging: back to Let's Encrypt's production server
    expect(deploy(dir).calls).toContain('ACME_STORAGE=acme.json');
  });

  test('adding a domain later: set it in pelican.env and deploy again', () => {
    const { dir } = dryRun(IP);
    const file = join(dir, 'pelican.env');
    writeFileSync(file, readFileSync(file, 'utf8').replace("PANEL_DOMAIN=''", "PANEL_DOMAIN='panel.example.com'"));

    const missingEmail = deploy(dir);
    expect(missingEmail.code).not.toBe(0);
    expect(missingEmail.err).toContain('LE_EMAIL is needed');

    writeFileSync(file, readFileSync(file, 'utf8').replace("LE_EMAIL=''", "LE_EMAIL='admin@pelican.test'"));
    const { code, calls } = deploy(dir);
    expect(code).toBe(0);
    expect(calls).toContain('PANEL_URL=https://panel.example.com');
    expect(routes(dir).routers['pelican-panel'].tls).toEqual({ certResolver: 'letsencrypt' });
  });

  test('adding a domain later by running the script again keeps everything else', () => {
    const first = dryRun(IP);
    const before = settings(first.dir);
    const again = dryRun(BASE, first.dir);
    expect(again.code).toBe(0);
    const after = settings(first.dir);
    expect(after).toMatchObject({ PANEL_DOMAIN: 'panel.example.com', PANEL_IP: '203.0.113.10', APP_KEY: before.APP_KEY });
  });

  test('with Wings on a domain, Traefik routes it to Wings on the host', () => {
    const { dir } = dryRun([...BASE, '--wings', '--wings-domain', 'node.example.com']);
    expect(settings(dir).WINGS_DOMAIN).toBe('node.example.com');
    expect(deploy(dir).code).toBe(0);

    const http = routes(dir);
    expect(http.routers['pelican-wings']).toEqual({
      rule: 'Host(`node.example.com`)',
      entryPoints: ['websecure'],
      service: 'pelican-wings',
      tls: { certResolver: 'letsencrypt' },
    });
    expect(http.services['pelican-wings'].loadBalancer.servers).toEqual([{ url: 'http://10.204.0.1:8080' }]);
    expect(http.routers['pelican-to-https'].rule).toBe('Host(`panel.example.com`) || Host(`node.example.com`)');
  });

  test('without Traefik: no routes, the proxy trusted, and a Traefik from an earlier install removed', () => {
    const { dir } = dryRun(OWN);
    const { code, calls } = deploy(dir);
    expect(code).toBe(0);
    expect(calls).toContain('PANEL_URL=https://panel.example.com');
    expect(calls).toContain('TRUSTED_PROXIES=10.204.0.0/24');
    expect(existsSync(join(dir, 'traefik', 'pelican.yml'))).toBe(false);
    // The stub docker says every service exists, so this is the path an install moving off Traefik takes.
    expect(calls).toContain('ARGS service rm pelican_traefik');
    expect(calls).toMatch(/ARGS stack deploy (--detach=true )?--compose-file stack\.yml pelican/);

    const file = join(dir, 'pelican.env');
    writeFileSync(file, readFileSync(file, 'utf8').replace("PANEL_PORT='8000'", "PANEL_PORT=''"));
    const broken = deploy(dir);
    expect(broken.code).not.toBe(0);
    expect(broken.err).toContain('PROXY is none, so set PANEL_DOMAIN');
  });

  test('with --data-in-dir, a missing data folder stops the deploy (its service could not start)', () => {
    const { dir } = dryRun([...BASE, '--profile', 'production', '--data-in-dir']);
    expect(deploy(dir).code).toBe(0);
    rmSync(join(dir, 'data', 'db'), { recursive: true });
    const missing = deploy(dir);
    expect(missing.code).not.toBe(0);
    expect(missing.err).toContain(`${dir}/data/db is missing`);
    expect(missing.calls).toBe('');
  });

  test('with --data-in-dir and --no-traefik: no certificate folder, and a missing folder stops before anything changes', () => {
    const { code, out, dir } = dryRun([...OWN, '--data-in-dir']);
    expect(code).toBe(0);
    expect(Object.keys(stack(dir).volumes).sort()).toEqual(['pelican-data', 'pelican-logs', 'pelican-plugins']);
    expect(existsSync(join(dir, 'data', 'letsencrypt'))).toBe(false);
    expect(out).not.toContain('data/letsencrypt');
    rmSync(join(dir, 'data', 'panel'), { recursive: true });
    const missing = deploy(dir);
    expect(missing.code).not.toBe(0);
    expect(missing.calls).toBe(''); // not even the removal of an earlier Traefik
  });
});

const shellcheck = Bun.which('shellcheck');
(shellcheck && BASH ? test : test.skip)('shellcheck finds nothing in install.sh or the deploy.sh it writes', () => {
  const { dir } = dryRun(BASE);
  for (const file of [SCRIPT, join(dir, 'deploy.sh')]) {
    const result = Bun.spawnSync([shellcheck, '-s', 'bash', file]);
    expect(result.stdout.toString()).toBe('');
    expect(result.exitCode).toBe(0);
  }
});
