#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
if [ "$(id -u)" -eq 0 ]; then
  echo 'Run install.sh as your normal user. It only requests elevation for system service setup.' >&2
  exit 2
fi

node_ok=0
if command -v node >/dev/null 2>&1; then
  node_major=$(node -p 'Number(process.versions.node.split(".")[0])' 2>/dev/null || echo 0)
  if [ "$node_major" -ge 22 ]; then node_ok=1; else
    echo "Found Node.js $node_major; Domain requires Node.js 22 or newer. The installer will not replace it." >&2
    exit 2
  fi
fi

missing=''
[ "$node_ok" -eq 1 ] || missing="$missing nodejs"
command -v npm >/dev/null 2>&1 || missing="$missing npm"
command -v git >/dev/null 2>&1 || missing="$missing git"
if [ -n "$missing" ]; then
  manager=''
  if [ "$(uname -s)" = Darwin ]; then
    command -v brew >/dev/null 2>&1 && manager=brew
  elif [ -r /etc/os-release ]; then
    # shellcheck disable=SC1091
    . /etc/os-release
    case "${ID:-} ${ID_LIKE:-}" in
      *arch*|*endeavouros*|*manjaro*) manager=pacman ;;
      *debian*|*ubuntu*|*linuxmint*|*pop*) manager=apt-get ;;
      *fedora*|*rhel*|*centos*) manager=dnf ;;
      *gentoo*) manager=emerge ;;
      *alpine*) manager=apk ;;
      *opensuse*|*suse*|*sles*) manager=zypper ;;
    esac
    if [ -z "$manager" ]; then
      for candidate in pacman apt-get dnf emerge apk zypper; do
        if command -v "$candidate" >/dev/null 2>&1; then manager=$candidate; break; fi
      done
    fi
  else
    for candidate in pacman apt-get dnf emerge apk zypper brew; do
      if command -v "$candidate" >/dev/null 2>&1; then manager=$candidate; break; fi
    done
  fi
  echo "Missing required tools:$missing"
  case "$manager" in
    pacman) if [ "$node_ok" -eq 1 ]; then set -- sudo pacman -S --needed npm git; else set -- sudo pacman -S --needed nodejs npm git; fi ;;
    apt-get) if [ "$node_ok" -eq 1 ]; then set -- sudo apt-get install npm git; else set -- sudo apt-get install nodejs npm git; fi ;;
    dnf) if [ "$node_ok" -eq 1 ]; then set -- sudo dnf install npm git; else set -- sudo dnf install nodejs npm git; fi ;;
    emerge) if [ "$node_ok" -eq 1 ]; then set -- sudo emerge dev-vcs/git; else set -- sudo emerge net-libs/nodejs dev-vcs/git; fi ;;
    apk) if [ "$node_ok" -eq 1 ]; then set -- sudo apk add npm git; else set -- sudo apk add nodejs npm git; fi ;;
    zypper) if [ "$node_ok" -eq 1 ]; then set -- sudo zypper install npm git; else set -- sudo zypper install nodejs npm git; fi ;;
    brew) if [ "$node_ok" -eq 1 ]; then set -- brew install git; else set -- brew install node git; fi ;;
    *) echo 'Install Node.js 22+, npm and Git with your system package manager, then rerun.' >&2; exit 2 ;;
  esac
  if [ ! -t 0 ] || [ "${DOMAIN_NONINTERACTIVE:-0}" = 1 ]; then
    echo 'Non-interactive mode will not install system packages. Install them and rerun.' >&2
    exit 2
  fi
  printf 'Install the missing dependencies using %s? [y/N] ' "$manager"
  IFS= read -r answer
  case "$answer" in y|Y|yes|YES) "$@"; set -- ;; *) echo 'Dependency installation declined.' >&2; exit 2 ;; esac
  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1 || ! command -v git >/dev/null 2>&1; then
    echo 'Package installation completed, but node, npm or git is still unavailable. Check the package manager output and retry.' >&2
    exit 2
  fi
  node_major=$(node -p 'Number(process.versions.node.split(".")[0])' 2>/dev/null || echo 0)
  if [ "$node_major" -lt 22 ]; then echo "Installed Node.js $node_major; Domain requires 22+. Install a newer runtime without replacing any existing installation." >&2; exit 2; fi
fi

exec node "$ROOT/installer/cli.js" install "$@"
