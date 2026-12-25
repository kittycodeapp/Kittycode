# Hosting the website

The project site runs on an Ubuntu server of your own and is reached through a Cloudflare Tunnel.
The server needs no open port and no public address.

```
push to main -> GitHub builds the site -> branch "site"
                                              ^ fetched every ten minutes
Ubuntu server: web server on 127.0.0.1:4817 <- cloudflared <- Cloudflare <- https://kittycode.dev
```

## In Cloudflare, once

A tunnel named `kittycode` with the public hostnames `kittycode.dev` and `www.kittycode.dev`,
both pointing at `http://127.0.0.1:4817`.

## On the server, once

```bash
curl -fsSLO https://raw.githubusercontent.com/realryz/kittycode/main/deploy/install.sh
```

```bash
sudo bash install.sh
```

The script asks for the tunnel's token (Cloudflare dashboard, Networking, Tunnels, `kittycode`).
Root is needed to install `cloudflared` from Cloudflare's package repository, to create the user
`kittycode` and to add its systemd units. It stops rather than overwrite a file it did not write.

## Afterwards

```bash
systemctl status kittycode-site kittycode-tunnel kittycode-update.timer
```

```bash
sudo bash install.sh --uninstall
```
