# Creating Your First Server

> Connect Wings to the Panel and start a game server: create a node, open its ports, add allocations, import eggs and create your first server.

Source: https://pelican.dev/docs/panel/first-server/

With the [Panel](https://pelican.dev/docs/panel/install/) and [Wings](https://pelican.dev/docs/wings/install/) installed, this page connects them and starts a first server: create a node for the machine running Wings, give Wings its configuration, add the ports servers can use, import an egg and create the server.

Everything here happens in the Panel's admin area, at `/admin` on your Panel's address. To create something in a list, use the **+** button at the top of it.

## Create a Node

A node is a machine running Wings. In the admin area, open **Nodes** and create one. The form has two steps.

**Basic Settings** tell the Panel how to reach Wings:

| Field | What to enter |
|:------|:--------------|
| **Domain Name** or **IP Address** | The address the Panel and your users' browsers use to reach Wings, such as `node.example.com`. The Panel looks up a domain's DNS and shows **Invalid DNS** if it doesn't resolve. |
| **Communicate over SSL** | **HTTP**, **HTTPS (SSL)** or **HTTPS with (reverse) proxy**. If your Panel uses HTTPS, Wings must too, and HTTP can't be chosen. For HTTPS, use a domain: the Panel suggests one when you enter an IP address. |
| **Port** | The port Wings listens on, `8080` by default. |
| **Display Name** | The name shown in the Panel. It's filled in from the first part of the domain. |

With **HTTPS with (reverse) proxy**, **Port** becomes two fields: the **Connection Port** the Panel and browsers use (`443` by default, the proxy's port) and the **Listening Port** Wings listens on behind the proxy (`8080` by default).

For HTTPS without a proxy, Wings needs a certificate for its domain: see [Creating SSL Certificates](https://pelican.dev/docs/guides/ssl/).

**Advanced Settings** can stay at their defaults for a first node. They include the **SFTP Port** (`2022`), the **Daemon Base Directory** where server files are stored (`/var/lib/pelican/volumes`), the **Upload Limit** for the file manager, and **Memory**, **Disk** and **CPU** (unlimited by default, or limited with an overallocation percentage).

Create the node. The Panel opens its **Configuration File** tab.

## Configure Wings

The **Configuration File** tab shows the node's `/etc/pelican/config.yml`. On the machine running Wings, either:

- copy it into `/etc/pelican/config.yml`, or
- click **Auto Deploy Command**, choose **Standalone** (Wings installed as in [Installing Wings](https://pelican.dev/docs/wings/install/)) and run the `sudo wings configure ...` command it shows. Choose **Docker** only if Wings itself runs in a Docker container.

Then start Wings, as in [Starting Wings](https://pelican.dev/docs/wings/install/#starting-wings). If it's already running as a service, restart it to load the new file:

```sh
sudo systemctl restart wings
```

Back in the Panel, the node list shows whether the Panel and your browser can reach the node.

## Open the Ports

On the machine running Wings, open these in its firewall and in your provider's firewall, if it has one:

| Port | For |
|:-----|:----|
| `8080` (the node's **Port**) | The Panel and your users' browsers, for the console and file manager. Behind a proxy, open the proxy's port instead. |
| `2022` (the node's **SFTP Port**) | SFTP access to server files |
| The ports you allocate below | Your game servers. Wings publishes each one on both TCP and UDP. |

For example, with `ufw` and a server on port `25565`:

```sh
sudo ufw allow 8080/tcp
sudo ufw allow 2022/tcp
sudo ufw allow 25565
```

If the node doesn't show as reachable, see [Wings connection issues](https://pelican.dev/docs/guides/troubleshooting/#wings-connection-issues).

## Add Allocations

An allocation is an IP address and port that a server listens on. Each server needs at least one.

Open the node and its **Allocations** tab, and create allocations:

- **IP Address**: usually your machine's public IP, unless you are port forwarding. The list shows the addresses Wings reports, so start Wings first.
- **Alias**: an optional name to show instead of the IP.
- **Ports**: single ports or ranges, such as `27015, 27017-27019`.

You can also create an allocation while creating a server, in its **Primary Allocation** field.

## Import Eggs

An egg tells the Panel how to install and run one game or app. If you picked eggs in the web installer's **Eggs** step, they're already there.

To add more, find the game on [pelican.dev/eggs](https://pelican.dev/eggs/) and copy its egg URL. Then, in the admin area, open **Eggs**, click **Import** and paste the URL in the **URL** tab. The import also takes an egg file (the **File** tab), or a pick from the list of eggs in the **GitHub** tab.

To write your own, see [Creating a Custom Egg](https://pelican.dev/docs/eggs/creating-a-custom-egg/).

## Create a Server

In the admin area, open **Servers** and create one. The form has three steps:

1. **Information**: the server's **Name**, its **Owner** (the user who manages it), the **Node**, and its **Primary Allocation**.
2. **Egg Configuration**: the egg, whether to **Run Install Script?** and **Start After Install?**, the **Startup Command** and the egg's **Variables** (such as the game version).
3. **Environment Configuration**: **Resource Limits** for **CPU**, **Memory** and **Disk Space**, unlimited or limited.

Finish with **Create Server** (the **+** button). Wings runs the egg's install script in a container, which can take a few minutes. The owner then finds the server in their server list, with its console, files and settings.

If the server doesn't install or start, see [Troubleshooting](https://pelican.dev/docs/guides/troubleshooting/).
