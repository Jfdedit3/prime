#!/bin/bash
# Prépare le système Ubuntu KDE : serveur X virtuel, noVNC et session X11.
set -u
export DEBIAN_FRONTEND=noninteractive
export LANG=C.UTF-8

missing=""
[ -x /usr/bin/startplasma-x11 ] || missing="$missing plasma-session-x11"
[ -x /usr/bin/kwin_x11 ] || missing="$missing kwin-x11"
command -v Xvnc >/dev/null 2>&1 || missing="$missing tigervnc-standalone-server"
[ -d /usr/share/novnc ] || missing="$missing novnc"
command -v websockify >/dev/null 2>&1 || missing="$missing websockify"
[ -x /usr/bin/dbus-run-session ] || missing="$missing dbus-x11"

if [ -z "$missing" ]; then
  echo "PROVISION_OK"
  exit 0
fi

echo "Paquets requis :$missing"
# Sous proot, apt ne peut pas changer d'utilisateur pour son bac à sable.
apt_opts="-o APT::Sandbox::User=root -o Acquire::http::Pipeline-Depth=0 -o Dpkg::Options::=--force-confold"
# shellcheck disable=SC2086
apt-get update $apt_opts || exit 1
# shellcheck disable=SC2086
apt-get install -y --no-install-recommends $apt_opts \
  $missing xfonts-base xterm || exit 1

if [ -x /usr/bin/startplasma-x11 ] \
  && [ -x /usr/bin/kwin_x11 ] \
  && command -v Xvnc >/dev/null 2>&1 \
  && [ -d /usr/share/novnc ] \
  && command -v websockify >/dev/null 2>&1; then
  echo "PROVISION_OK"
else
  echo "Des paquets restent absents après apt."
  exit 1
fi
