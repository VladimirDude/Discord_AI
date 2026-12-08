#!/bin/sh
set -eu

if [ "$(id -u)" -eq 0 ]; then
  echo 'Run uninstall.sh as the account that installed Domain.' >&2
  exit 2
fi
if ! command -v node >/dev/null 2>&1; then
  echo 'Node.js is required to remove Domain. Install Node.js 22+ temporarily or remove the managed files listed in the install metadata.' >&2
  exit 2
fi
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$ROOT/installer/cli.js" uninstall "$@"
