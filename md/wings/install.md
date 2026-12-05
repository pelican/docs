# Installing Wings

> Install Wings on a Linux host with Docker, configure it from a node in the Panel and run it as a systemd service.

Source: https://pelican.dev/docs/wings/install/

Wings is the service that runs your game servers on each machine (a node), in Docker containers. This page installs Wings on a Linux host, connects it to a node you create in the Panel and keeps it running with systemd.

> **Warning**
>
> This software will not work on Windows operating systems.

> **Tip**
>
> It is always recommended to keep the server files on a separate partition.
> This prevents the root partition from filling and causing the host to crash, potentially becoming unbootable.

## Supported Systems

The following is a list of supported operating systems. Please be aware that this is not an exhaustive list,
there is a high probability that you can run the software on other Linux distributions without much effort.
You are responsible for determining which packages may be necessary on those systems. There is also a very
high probability that new releases of the supported OSes below will work just fine, you are not restricted to
only the versions listed below.

This documentation assumes a Debian/Ubuntu based OS with apt as package manager.

| Operating System | Version  | Supported |
|:----------------:|:--------:|:---------:|
| **Ubuntu**       | 22.04    |     ✅︎︎    |
|                  | 24.04    |     ✅︎    |
|                  | 26.04    |     ✅︎    |
| **Debian**       | 11       |     ✅︎    |
|                  | 12       |     ✅︎    |
|                  | 13       |     ✅︎    |
| **Alma Linux**   | 8        |     ✅︎    |
|                  | 9        |     ✅︎    |
|                  | 10       |     ✅︎    |
| **Rocky Linux**  | 8        |     ✅︎    |
|                  | 9        |     ✅︎    |
|                  | 10       |     ✅︎    |
| **CentOS**       | 10       |     ✅︎    |

## System Requirements

> **Warning**
>
> Please be aware that some hosts install a modified kernel that does not support some docker features required for Wings to operate correctly. Please
> check your kernel by running `uname -r`. If your kernel ends in `-xxxx-grs-ipv6-64` or `-xxxx-mod-std-ipv6-64` you're
> probably using a non-supported kernel. You should contact your host, and request a non-modified kernel.

To run Wings, you will need a Linux system capable of running Docker containers. Most VPS and almost all
dedicated servers should be capable of running Docker, but there are edge cases.

When your provider uses `Virtuozzo`, `OpenVZ` (or `OVZ`), or `LXC` virtualization, you will most likely be unable to
run Wings. Some providers have made the necessary changes for nested virtualization to support Docker. Ask your provider's support team to make sure. KVM is guaranteed to work.

The easiest way to check is to type `systemd-detect-virt`.
If the result doesn't contain `OpenVZ` or`LXC`, it should be fine. The result of `none` will appear when running dedicated hardware without any virtualization.

Should that not work for some reason, or you're still unsure, you can also run the command below.

```sh
sudo dmidecode -s system-manufacturer
```

### Installing Docker
Wings requires Docker CE. For full instructions on installing and configuring Docker, see [Getting Started](https://pelican.dev/docs/getting-started/).

For a quick install of Docker CE, you can use the command below:

```sh
curl -sSL https://get.docker.com/ | CHANNEL=stable sudo sh
```

### Installing Wings

The first step for installing Wings is to ensure we have the required directory structure setup. To do so,
run the commands below, which will create the base directory and download the wings executable.

```sh
sudo mkdir -p /etc/pelican /var/run/wings
sudo curl -L -o /usr/local/bin/wings "https://github.com/pelican/wings/releases/latest/download/wings_linux_$([[ "$(uname -m)" == "x86_64" ]] && echo "amd64" || echo "arm64")"
sudo chmod u+x /usr/local/bin/wings
```

### Configure

Wings gets its configuration from a node in the Panel. [Create a node](https://pelican.dev/docs/panel/first-server/#create-a-node) for this machine, then copy its configuration to `/etc/pelican/config.yml` or run its **Auto Deploy Command**, as in [Configure Wings](https://pelican.dev/docs/panel/first-server/#configure-wings). Then come back here to start Wings.

> **Warning: Using ssl?**
>
> If your Panel is using SSL, then Wings must also use SSL.
>
> See [Creating SSL Certificates](https://pelican.dev/docs/guides/ssl/) documentation page for how to create these certificates before continuing.

> **Info: Panel installed with Docker Compose on this machine?**
>
> The Panel's container publishes ports 80 and 443, so certbot's HTTP challenge, which needs port 80, can't run here.
> Get Wings' certificate with a DNS challenge instead, as in [Creating SSL Certificates](https://pelican.dev/docs/guides/ssl/).
> The [install script](https://pelican.dev/docs/panel/install/#wings-on-the-same-server) doesn't have this problem: its Traefik gets Wings' certificate too.

### Starting Wings

First run Wings in the foreground, with `--debug` for detailed logs. Depending on your server's internet connection, starting it for the first time may take a few minutes.

```sh
sudo wings --debug
```

Once it runs without errors, stop it with `CTRL+C` and run it as a service as shown below.

### Daemonizing (using systemd)

Running Wings in the background is a simple task, just make sure that it runs without errors before doing
this. Place the contents below in a file called `wings.service` in the `/etc/systemd/system` directory.

```ini title="/etc/systemd/system/wings.service"
[Unit]
Description=Wings Daemon
After=docker.service
Requires=docker.service
PartOf=docker.service

[Service]
User=root
WorkingDirectory=/etc/pelican
LimitNOFILE=4096
PIDFile=/var/run/wings/daemon.pid
ExecStart=/usr/local/bin/wings
Restart=on-failure
StartLimitInterval=180
StartLimitBurst=30
RestartSec=5s

[Install]
WantedBy=multi-user.target
```

Then reload systemd, so it reads the new file, and start Wings now and on every boot:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now wings
```

## Next Steps

Wings is running. Now [create your first server](https://pelican.dev/docs/panel/first-server/): open Wings' ports, add allocations, import an egg and create the server.
If Wings doesn't start or the Panel can't reach it, see [Wings connection issues](https://pelican.dev/docs/guides/troubleshooting/#wings-connection-issues).
