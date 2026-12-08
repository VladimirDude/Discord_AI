#!/usr/bin/env bash
set -Eeuo pipefail

REPO=/home/aren/Discord_AI
ROOT=/home/aren/domain-deploy
LIB=/usr/local/lib/domain-deploy
UNIT_DIR=/etc/systemd/system
DROP_IN="$UNIT_DIR/domain.service.d/10-domain-deploy.conf"
SOURCE_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)

[[ $EUID -eq 0 ]] || { echo 'Run this installer with sudo.' >&2; exit 1; }
[[ -f "$SOURCE_DIR/prepare-release.sh" && -f "$SOURCE_DIR/domain-deploy.sh" ]] || {
  echo 'Deployment files are missing from the extracted deployment bundle.' >&2
  exit 1
}
[[ -f "$REPO/.env" && -d "$REPO/data" ]] || {
  echo 'The existing .env or data directory is missing; refusing installation.' >&2
  exit 1
}
[[ "$(systemctl show --property=User --value domain.service)" == aren ]] || {
  echo 'domain.service is not configured to run as aren; refusing installation.' >&2
  exit 1
}
[[ "$(systemctl show --property=WorkingDirectory --value domain.service)" == "$REPO" ]] || {
  echo 'domain.service working directory differs from the inspected installation.' >&2
  exit 1
}
systemctl is-active --quiet domain.service || {
  echo 'domain.service is not currently active; refusing to change its startup configuration.' >&2
  exit 1
}
if [[ -e "$DROP_IN" || -L "$DROP_IN" ]]; then
  echo "$DROP_IN already exists; inspect it and install without overwriting it." >&2
  exit 1
fi
if [[ -e "$ROOT" || -L "$ROOT" || -e "$LIB" || -L "$LIB" ]]; then
  echo 'A deployment directory already exists; inspect it and install without overwriting it.' >&2
  exit 1
fi
for unit in domain-deploy.service domain-deploy.timer; do
  if [[ -e "$UNIT_DIR/$unit" || -L "$UNIT_DIR/$unit" ]]; then
    echo "$UNIT_DIR/$unit already exists; inspect it and install without overwriting it." >&2
    exit 1
  fi
done

install -d -o aren -g aren -m 0750 "$ROOT" "$ROOT/releases" "$ROOT/staging" "$ROOT/logs"
install -o aren -g aren -m 0600 /dev/null "$ROOT/deploy.lock"
install -d -o root -g root -m 0755 "$LIB"
install -o root -g root -m 0755 "$SOURCE_DIR/prepare-release.sh" "$LIB/prepare-release.sh"
install -o root -g root -m 0755 "$SOURCE_DIR/domain-deploy.sh" "$LIB/domain-deploy.sh"
install -o root -g root -m 0755 "$SOURCE_DIR/remove-atlas.sh" "$LIB/remove-atlas.sh"
install -o root -g root -m 0644 "$SOURCE_DIR/domain-deploy.service" "$UNIT_DIR/domain-deploy.service"
install -o root -g root -m 0644 "$SOURCE_DIR/domain-deploy.timer" "$UNIT_DIR/domain-deploy.timer"
install -d -o root -g root -m 0755 "$UNIT_DIR/domain.service.d"
install -o root -g root -m 0644 "$SOURCE_DIR/domain.service.d/10-domain-deploy.conf" "$DROP_IN"
systemctl daemon-reload

echo 'Installed the manual deploy service. The timer is still disabled.'
echo 'Run: sudo systemctl start domain-deploy.service'
echo 'Only after that succeeds, enable it with: sudo systemctl enable --now domain-deploy.timer'
