#!/usr/bin/env bash
# Hosts the KittyCode website on an Ubuntu server, reachable through a Cloudflare Tunnel.
#
#   sudo bash install.sh               set up, or bring an earlier setup up to date
#   sudo bash install.sh --new-token   ask for the tunnel token again
#   sudo bash install.sh --uninstall   remove what this script created
#
# It needs root to install cloudflared, to create a system user and to add systemd units. It opens
# no port to the network: the web server listens on 127.0.0.1 only and the tunnel connects
# outwards. It does not touch other web servers or other tunnels, and it stops when a file it
# would write is already there and not its own.
set -euo pipefail

REPOSITORY="${KITTYCODE_REPOSITORY:-realryz/kittycode}"
# The tunnel's route in Cloudflare points at this port.
PORT=4817
ACCOUNT=kittycode
MARK="# Written by KittyCode's deploy/install.sh"

# ROOT is empty on a real server; the tests put a directory there.
ROOT="${KITTYCODE_ROOT:-}"
ETC="$ROOT/etc/kittycode"
LIB="$ROOT/usr/local/lib/kittycode"
STATE="$ROOT/var/lib/kittycode"
UNITS="$ROOT/etc/systemd/system"
SERVICES=(kittycode-site.service kittycode-update.service kittycode-update.timer kittycode-tunnel.service)

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() {
  printf 'Abgebrochen: %s\n' "$*" >&2
  exit 1
}

ours() { [[ ! -e $1 ]] || grep -qF "$MARK" "$1"; }

# Writes standard input to a file of ours.
put() {
  local path=$1 mode=$2
  ours "$path" || die "$path gibt es schon und stammt nicht von diesem Skript."
  install -d -m 0755 "$(dirname "$path")"
  cat >"$path"
  chmod "$mode" "$path"
}

uninstall() {
  say "Entferne die KittyCode-Website"
  for unit in "${SERVICES[@]}"; do
    [[ -e $UNITS/$unit ]] || continue
    ours "$UNITS/$unit" || die "$UNITS/$unit stammt nicht von diesem Skript."
    systemctl disable --now "$unit" 2>/dev/null || true
    rm -f "$UNITS/$unit"
  done
  rm -rf "$ETC" "$LIB" "$STATE"
  if id "$ACCOUNT" &>/dev/null; then userdel "$ACCOUNT" || true; fi
  systemctl daemon-reload
  echo "Fertig. Das Paket cloudflared bleibt installiert."
}

NEW_TOKEN=0
case "${1:-}" in
'') ;;
--new-token) NEW_TOKEN=1 ;;
--uninstall) ;;
*) die "Unbekannte Option $1" ;;
esac

[[ $EUID -eq 0 || -n $ROOT ]] || die "Bitte mit sudo starten: sudo bash $0"
command -v systemctl >/dev/null || die "Dieser Rechner hat kein systemd."
if [[ ${1:-} == --uninstall ]]; then
  uninstall
  exit 0
fi

# ---- Checks before anything is changed ------------------------------------------------------

for unit in "${SERVICES[@]}"; do
  ours "$UNITS/$unit" || die "$UNITS/$unit gibt es schon und stammt nicht von diesem Skript."
done
if id "$ACCOUNT" &>/dev/null; then
  [[ $(getent passwd "$ACCOUNT" | cut -d: -f6) == /var/lib/kittycode ]] ||
    die "Es gibt schon einen Benutzer namens $ACCOUNT."
fi
PYTHON=/usr/bin/python3
[[ -x $PYTHON ]] || PYTHON=$(command -v python3) || die "python3 fehlt: sudo apt install python3"
if ! command -v curl >/dev/null; then
  apt-get update && apt-get install -y curl ca-certificates
fi
if ! systemctl is-active --quiet kittycode-site.service; then
  "$PYTHON" -c "import socket; socket.socket().bind(('127.0.0.1', $PORT))" 2>/dev/null ||
    die "Auf Port $PORT läuft schon etwas anderes."
fi

# ---- The tunnel token -----------------------------------------------------------------------

token=
if [[ $NEW_TOKEN == 1 || ! -s $ETC/tunnel.env ]]; then
  say "Tunnel-Token"
  echo "Cloudflare-Dashboard, Networking, Tunnels, \"kittycode\": Token kopieren."
  echo "Die ganze Zeile \"cloudflared service install ...\" geht auch. Beim Einfügen sieht man nichts."
  read -rsp "Token: " pasted
  echo
  token=$(grep -o 'eyJ[A-Za-z0-9_+/=-]\{20,\}' <<<"$pasted" | head -n 1 || true)
  [[ -n $token ]] || die "Das sieht nicht nach einem Tunnel-Token aus."
fi

# ---- cloudflared, from Cloudflare's own package repository ----------------------------------

if ! command -v cloudflared >/dev/null; then
  say "Installiere cloudflared"
  keyring=$ROOT/usr/share/keyrings/cloudflare-main.gpg
  list=$ROOT/etc/apt/sources.list.d/cloudflared.list
  if [[ ! -e $list ]]; then
    install -d -m 0755 "$(dirname "$keyring")" "$(dirname "$list")"
    curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o "$keyring"
    echo "deb [signed-by=$keyring] https://pkg.cloudflare.com/cloudflared any main" >"$list"
  fi
  apt-get update
  apt-get install -y cloudflared
fi
CLOUDFLARED=$(command -v cloudflared)

# ---- Files ----------------------------------------------------------------------------------

say "Richte die Website ein"
id "$ACCOUNT" &>/dev/null ||
  useradd --system --home-dir /var/lib/kittycode --shell /usr/sbin/nologin "$ACCOUNT"
install -d -m 0755 "$ETC" "$STATE" "$STATE/releases"
chown -R "$ACCOUNT:" "$STATE"
if [[ -n $token ]]; then
  (umask 077 && printf 'TUNNEL_TOKEN=%s\n' "$token" >"$ETC/tunnel.env")
  chmod 600 "$ETC/tunnel.env"
fi

put "$LIB/update.sh" 0755 <<EOF
#!/usr/bin/env bash
$MARK
# Fetches the branch "site" and switches to it in one step. Nothing from it is executed.
set -euo pipefail
cd "\${KITTYCODE_STATE:-/var/lib/kittycode}"
archive=\$(mktemp ./download.XXXXXX)
trap 'rm -f "\$archive" etag.new' EXIT
code=\$(curl -sS --fail --location --proto-redir '=https' --retry 3 \\
  --etag-compare etag --etag-save etag.new -o "\$archive" -w '%{http_code}' \\
  "\${KITTYCODE_ARCHIVE:-https://codeload.github.com/$REPOSITORY/tar.gz/refs/heads/site}")
[[ \$code != 304 ]] || exit 0
release=releases/\$(date -u +%Y%m%d%H%M%S%N)
mkdir -p "\$release"
tar -xzf "\$archive" -C "\$release" --strip-components=1 --no-same-owner
if [[ ! -f \$release/index.html ]]; then
  rm -rf "\$release"
  echo "The download has no index.html; keeping the current site." >&2
  exit 1
fi
ln -sfn "\$release" current.new
mv -T current.new current
[[ ! -f etag.new ]] || mv etag.new etag
# The one before stays, in case a request is still reading it.
find releases -mindepth 1 -maxdepth 1 | sort | head -n -2 | xargs -r rm -rf
EOF

HARDENING="ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
NoNewPrivileges=yes"

put "$UNITS/kittycode-site.service" 0644 <<EOF
$MARK
[Unit]
Description=KittyCode website on 127.0.0.1:$PORT
After=network.target

[Service]
User=$ACCOUNT
ExecStart=$PYTHON -m http.server $PORT --bind 127.0.0.1 --directory /var/lib/kittycode/current
Restart=always
RestartSec=5
$HARDENING

[Install]
WantedBy=multi-user.target
EOF

put "$UNITS/kittycode-update.service" 0644 <<EOF
$MARK
[Unit]
Description=Fetch a new version of the KittyCode website
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$ACCOUNT
ExecStart=/usr/local/lib/kittycode/update.sh
ReadWritePaths=/var/lib/kittycode
$HARDENING
EOF

put "$UNITS/kittycode-update.timer" 0644 <<EOF
$MARK
[Unit]
Description=Look for a new KittyCode website every ten minutes

[Timer]
OnBootSec=1min
OnUnitActiveSec=10min

[Install]
WantedBy=timers.target
EOF

# Without a file of its own, cloudflared would read whatever another tunnel on this server keeps in
# /etc/cloudflared/config.yml.
put "$ETC/cloudflared.yml" 0644 <<EOF
$MARK
# The routes of this tunnel are set in the Cloudflare dashboard, not here.
no-autoupdate: true
EOF

put "$UNITS/kittycode-tunnel.service" 0644 <<EOF
$MARK
[Unit]
Description=Cloudflare Tunnel for the KittyCode website
After=network-online.target
Wants=network-online.target

[Service]
DynamicUser=yes
EnvironmentFile=/etc/kittycode/tunnel.env
ExecStart=$CLOUDFLARED tunnel --config /etc/kittycode/cloudflared.yml --no-autoupdate run
Restart=always
RestartSec=5
$HARDENING

[Install]
WantedBy=multi-user.target
EOF

# ---- Start ----------------------------------------------------------------------------------

say "Starte"
systemctl daemon-reload
systemctl start kittycode-update.service ||
  die "Die Website ließ sich nicht laden. Mehr dazu: journalctl -u kittycode-update -n 30"
systemctl enable --now kittycode-update.timer kittycode-site.service
systemctl enable kittycode-tunnel.service
systemctl restart kittycode-tunnel.service

answers=0
for _ in $(seq 20); do
  if curl -fsS -o /dev/null "http://127.0.0.1:$PORT/" 2>/dev/null; then
    answers=1
    break
  fi
  sleep 1
done
[[ $answers == 1 ]] ||
  die "Der Webserver antwortet nicht. Mehr dazu: journalctl -u kittycode-site -n 30"
sleep 3
systemctl is-active --quiet kittycode-tunnel.service ||
  die "Der Tunnel läuft nicht. Mehr dazu: journalctl -u kittycode-tunnel -n 30
Falsches Token? Dann: sudo bash $0 --new-token"

say "Fertig"
echo "Die Seite läuft lokal auf http://127.0.0.1:$PORT und sollte gleich unter"
echo "https://kittycode.dev erreichbar sein. Neue Versionen holt der Server selbst."
