#!/usr/bin/env bash
set -Eeuo pipefail

REPO=/home/aren/Discord_AI
ROOT=/home/aren/domain-deploy
RELEASE_DIR="$ROOT/releases"
PREPARE=/usr/local/lib/domain-deploy/prepare-release.sh
LOCK="$ROOT/deploy.lock"

log() { printf 'domain-deploy: %s\n' "$*"; }

if ! exec 9>>"$LOCK"; then
  log 'could not open deployment lock'
  exit 1
fi
if ! flock -n 9; then
  log 'another deployment holds the lock; skipping this check'
  exit 0
fi

if [[ ! -x "$PREPARE" ]]; then
  log 'release preparation helper is unavailable'
  exit 1
fi

prepared=''
if ! prepared=$(runuser -u aren -- env -i HOME=/home/aren USER=aren LOGNAME=aren PATH=/usr/bin:/bin DOMAIN_REPO="$REPO" DOMAIN_DEPLOY_ROOT="$ROOT" "$PREPARE"); then
  log 'release preparation or validation failed; running service was not restarted'
  exit 1
fi
if [[ "$prepared" == 'UP_TO_DATE' ]]; then
  log 'origin/main is unchanged; no deployment needed'
  exit 0
fi
if [[ ! "$prepared" =~ ^[0-9a-f]{40}$ ]]; then
  log 'release helper returned an invalid commit id'
  exit 1
fi

new_release="$RELEASE_DIR/$prepared"
if [[ ! -f "$new_release/.validated" ]] || [[ "$(cat "$new_release/.validated")" != "$prepared" ]]; then
  log "validated release $prepared is unavailable"
  exit 1
fi

if [[ -L "$ROOT/current" ]]; then
  old_target=$(readlink -f "$ROOT/current" 2>/dev/null || true)
else
  old_target=$REPO
fi
if [[ ! -d "$old_target" ]]; then
  log 'current service target is unavailable; refusing activation'
  exit 1
fi

atomic_link() {
  local target=$1 name=$2 temporary="$ROOT/.${2##*/}.$$"
  rm -f -- "$temporary"
  ln -s "$target" "$temporary"
  mv -Tf -- "$temporary" "$name"
}

wait_for_health() {
  local timeout=$1
  local deadline=$(( $(date +%s) + timeout ))
  while (( $(date +%s) < deadline )); do
    if systemctl is-active --quiet domain.service; then
      local pid invocation
      pid=$(systemctl show --property=MainPID --value domain.service 2>/dev/null || true)
      invocation=$(systemctl show --property=InvocationID --value domain.service 2>/dev/null || true)
      if [[ "$pid" =~ ^[1-9][0-9]*$ ]] && [[ -n "$invocation" ]] && kill -0 "$pid" 2>/dev/null && \
        journalctl "_SYSTEMD_INVOCATION_ID=$invocation" --no-pager -o cat 2>/dev/null | grep -Fq 'Logged in as '; then
        return 0
      fi
    fi
    sleep 2
  done
  return 1
}

atomic_link "$new_release" "$ROOT/current"
log "activating validated release $prepared"
if systemctl restart domain.service && wait_for_health 75; then
  previous_tmp="$ROOT/.previous.$$"
  rm -f -- "$previous_tmp"
  ln -s "$old_target" "$previous_tmp"
  mv -Tf -- "$previous_tmp" "$ROOT/previous"
  log "release $prepared passed the service startup health check"
  runuser -u aren -- find "$RELEASE_DIR" -mindepth 1 -maxdepth 1 -type d \
    ! -path "$new_release" ! -path "$old_target" -exec rm -rf -- {} + 2>/dev/null || true
  exit 0
fi

log "release $prepared failed its startup health check; restoring the previous service target"
atomic_link "$old_target" "$ROOT/current"
if systemctl restart domain.service && wait_for_health 75; then
  log 'previous release is healthy again'
else
  log 'rollback restart did not pass the startup health check; inspect domain.service immediately'
fi
exit 1
