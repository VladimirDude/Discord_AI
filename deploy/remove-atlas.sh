#!/usr/bin/env bash
set -Eeuo pipefail

[[ $EUID -eq 0 ]] || { echo 'Run this remover with sudo.' >&2; exit 1; }
systemctl disable --now domain-deploy.timer 2>/dev/null || true
systemctl stop domain-deploy.service 2>/dev/null || true
rm -f /etc/systemd/system/domain-deploy.service /etc/systemd/system/domain-deploy.timer
rm -f /etc/systemd/system/domain.service.d/10-domain-deploy.conf
rmdir --ignore-fail-on-non-empty /etc/systemd/system/domain.service.d 2>/dev/null || true
rm -f /usr/local/lib/domain-deploy/domain-deploy.sh
rm -f /usr/local/lib/domain-deploy/prepare-release.sh
rm -f /usr/local/lib/domain-deploy/remove-atlas.sh
rmdir --ignore-fail-on-non-empty /usr/local/lib/domain-deploy 2>/dev/null || true
systemctl daemon-reload
systemctl restart domain.service
echo 'Automatic deployment was removed; domain.service now uses its original checkout path.'
echo 'Release and SQLite data under /home/aren/domain-deploy and /home/aren/Discord_AI/data were preserved.'
