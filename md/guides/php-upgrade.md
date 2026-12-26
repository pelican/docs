# Upgrading PHP

> Upgrade the host to PHP 8.5 for Pelican Panel and update NGINX, Apache or Caddy to use the new PHP-FPM version.

Source: https://pelican.dev/docs/guides/php-upgrade/

This documentation includes instructions for upgrading your system to the latest version of PHP. Please reference the
table below to check what PHP version you need for your version of Pelican.

| Panel Version | PHP Version        |
|---------------|--------------------|
| 1.x           | 8.5, 8.4           |

## Install PHP

If you previously added `ppa:ondrej/php` on Ubuntu, remove it before updating the package list. The deprecated PPA's changed label can cause `apt update` to fail.

```bash
sudo add-apt-repository -y --remove ppa:ondrej/php
```

On Ubuntu and Debian, run these commands in Bash to add the [Sury PHP repository](https://deb.sury.org/) and install PHP 8.5.

```bash
(
  set -eo pipefail
  sudo apt -y update
  sudo apt -y install ca-certificates curl
  curl -fsSL https://packages.sury.org/php/README.txt | sudo bash
  sudo apt -y install php8.5 php8.5-{gd,mysql,mbstring,bcmath,xml,curl,zip,intl,sqlite3,fpm}
)
```

If you want to remove an older PHP version, wait until you've updated your web server configuration and verified that the Panel works with PHP 8.5.

## Webserver Configuration

### NGINX

After upgrading to PHP 8.5, you will most likely need to update your NGINX configuration. Your configuration file
is most likely called `pelican.conf` and located in the `/etc/nginx/sites-available/` directory, or if on CentOS,
`/etc/nginx/conf.d/`.

Make sure to update the path in the command below to reflect the actual location of your configuration file.

``` bash
sed -i -e 's/php[7|8].[0-9]-fpm.sock/php8.5-fpm.sock/' /etc/nginx/sites-available/pelican.conf
```

Once you have edited the file run the command below to reload NGINX and apply your changes.

```bash
systemctl reload nginx
```

### Apache

Run the commands below to disable all previous PHP versions and enable PHP 8.5 when serving requests.

``` bash
a2dismod php*
a2enmod php8.5
```

### Caddy

After upgrading to PHP 8.5, you will most likely need to update your Caddy configuration. Your configuration file
is most likely called `Caddyfile` and located in the `/etc/caddy/` directory.

Make sure to update the path in the command below to reflect the actual location of your configuration file.

``` bash
sed -i -e 's/php[7|8].[0-9]-fpm.sock/php8.5-fpm.sock/' /etc/caddy/Caddyfile
```

Once you have edited the file run the command below to restart Caddy and apply your changes.

```bash
systemctl restart caddy
```
