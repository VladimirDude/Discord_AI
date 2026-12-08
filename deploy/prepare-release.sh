#!/usr/bin/env bash
set -Eeuo pipefail

REPO=${DOMAIN_REPO:-/home/aren/Discord_AI}
ROOT=${DOMAIN_DEPLOY_ROOT:-/home/aren/domain-deploy}
LOG_DIR="$ROOT/logs"
RELEASE_DIR="$ROOT/releases"
STAGING_DIR="$ROOT/staging"

log() { printf 'domain-deploy: %s\n' "$*" >&2; }
fail() { log "$*"; exit 1; }

[[ "$(id -un)" == "aren" ]] || fail 'release preparation must run as aren'
[[ -d "$REPO/.git" ]] || fail 'repository is unavailable'
[[ -d "$REPO/data" ]] || fail 'persistent data directory is unavailable'
mkdir -p "$LOG_DIR" "$RELEASE_DIR" "$STAGING_DIR"
chmod 700 "$LOG_DIR" "$STAGING_DIR"

if ! timeout 60 git -C "$REPO" fetch --quiet origin main >/dev/null 2>&1; then
  fail 'git fetch failed; the running release was left untouched'
fi
commit=$(git -C "$REPO" rev-parse --verify 'refs/remotes/origin/main^{commit}') || fail 'origin/main has no commit'
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || fail 'origin/main returned an invalid commit id'

if [[ -L "$ROOT/current" ]]; then
  current_target=$(readlink -f "$ROOT/current" || true)
  current_commit=${current_target##*/}
  if [[ "$current_commit" == "$commit" ]]; then
    printf 'UP_TO_DATE\n'
    exit 0
  fi
else
  checkout_commit=$(git -C "$REPO" rev-parse --verify 'HEAD^{commit}') || fail 'running checkout has no commit'
  if [[ "$checkout_commit" == "$commit" ]]; then
    printf 'UP_TO_DATE\n'
    exit 0
  fi
fi

release="$RELEASE_DIR/$commit"
if [[ -f "$release/.validated" ]] && [[ "$(cat "$release/.validated")" == "$commit" ]]; then
  log "reusing validated release $commit"
  printf '%s\n' "$commit"
  exit 0
fi
[[ ! -e "$release" ]] || fail "release path exists without a valid marker: $commit"

stage="$STAGING_DIR/$commit.$$"
cleanup() {
  if [[ -n "${stage:-}" && -d "$stage" ]]; then rm -rf -- "$stage"; fi
}
trap cleanup EXIT
mkdir -m 700 "$stage"
log "staging upstream commit $commit"
if ! git -C "$REPO" archive --format=tar "$commit" | tar -xf - -C "$stage" --no-same-owner; then
  fail "could not extract upstream commit $commit"
fi
[[ ! -e "$stage/data" ]] || fail 'release unexpectedly contains a tracked data directory'
ln -s "$REPO/data" "$stage/data"

run_validation() {
  local phase=$1
  shift
  local output="$LOG_DIR/$commit.$phase.log"
  chmod 700 "$LOG_DIR"
  if ! (cd "$stage" && "$@") >"$output" 2>&1; then
    chmod 600 "$output"
    fail "$phase failed for $commit; see $output; the running release was left untouched"
  fi
  chmod 600 "$output"
  log "$phase passed for $commit"
}

run_validation npm-ci npm ci --no-audit --no-fund --fetch-timeout=180000 --fetch-retries=1
run_validation npm-test npm test
run_validation npm-check npm run check

printf '%s\n' "$commit" > "$stage/.validated"
chmod 600 "$stage/.validated"
mv -- "$stage" "$release"
stage=''
trap - EXIT
log "release $commit passed validation"
printf '%s\n' "$commit"
