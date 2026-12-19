# Panel Setup

> Generate the .env file and APP_KEY with p:environment:setup, set file permissions, finish the web installer and set up the queue worker and cron.

Source: https://pelican.dev/docs/panel/standalone/panel-setup/

The core environment is easily configured using a single CLI command & the web installer built into the app.
These steps will cover setting up things such as sessions, caching, database credentials, and email sending.

Running `php artisan p:environment:setup` will, if it does not exist, auto create the required `.env` file and generate a `APP_KEY`.

```sh
sudo php artisan p:environment:setup
```

> **Warning: BACK UP APP_KEY!**
>
> **Back up** your encryption key (APP_KEY in the `.env` file). This is used as an encryption key for all data that needs to be stored securely (e.g. api keys).
> Store it somewhere safe - not just on your server. If you lose it all encrypted data is irrecoverable -- **even if you have database backups.**

## Setting Permissions

The next step in the installation process is to set the correct permissions on the Panel files so that the webserver can
use them correctly.

```sh
sudo chmod -R 755 storage/* bootstrap/cache/
```

### NGINX/Apache/Caddy

```sh
sudo chown -R www-data:www-data /var/www/pelican
```

### Rocky Linux NGINX

```sh
sudo chown -R nginx:nginx /var/www/pelican
```

### Rocky Linux Apache

```sh
sudo chown -R apache:apache /var/www/pelican
```

## Web-Installer

Once you've set the proper permissions, continue the Panel install on the web interface.
The web installer is located at `<domain>/installer` or `<ip>/installer`.

> **Info: Want something advanced?**
>
> Make sure to read the [MySQL guide](https://pelican.dev/docs/panel/advanced/mysql/) first if you want to use MySQL/ MariaDB instead of SQLite!
> If you want to use Redis make sure to read the [Redis guide](https://pelican.dev/docs/panel/advanced/redis/) first.

## Queue Worker and Cron

The installer's **Queue** step asks you to run two commands before you continue, and shows them with your panel's path. For `/var/www/pelican` they are:

```sh
# Run the Panel's scheduler every minute, as the webserver user
(sudo crontab -l -u www-data 2>/dev/null; echo "* * * * * php /var/www/pelican/artisan schedule:run >> /dev/null 2>&1") | sudo crontab -u www-data -

# Create and start the queue worker service
sudo php /var/www/pelican/artisan p:environment:queue-service
```

`www-data` is your webserver user: on Rocky Linux it's `nginx` or `apache`, as in [Setting Permissions](#setting-permissions).
The second command asks for the service name (`pelican-queue` by default) and the user and group PHP runs under (`www-data` by default), then enables and starts the service.

Check that both are in place:

```sh
sudo crontab -l -u www-data
systemctl status pelican-queue
```

Without them, schedules don't run, and background jobs such as plugin installs wait forever.

## Next Steps

The Panel is installed. Now [install Wings](https://pelican.dev/docs/wings/install/) on the machine that will run your game servers, then [create your first server](https://pelican.dev/docs/panel/first-server/).
If something doesn't work, see [Troubleshooting](https://pelican.dev/docs/guides/troubleshooting/).
