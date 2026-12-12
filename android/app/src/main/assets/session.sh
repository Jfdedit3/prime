#!/bin/bash
# Lance KDE Plasma (session X11) sur un serveur VNC local, puis noVNC.
set -u
export HOME=/root
export USER=root
export LOGNAME=root
export SHELL=/bin/bash
export DISPLAY=:1
export XDG_RUNTIME_DIR=/run/user/0
export XDG_SESSION_TYPE=x11
export XDG_CURRENT_DESKTOP=KDE
export XDG_SESSION_DESKTOP=KDE
export DESKTOP_SESSION=plasma
export KDE_FULL_SESSION=true
export KDE_SESSION_VERSION=6
export QT_QPA_PLATFORM=xcb
export GDK_BACKEND=x11
export QT_FORCE_STDERR_LOGGING=1
# Rendu logiciel : le serveur VNC n'a pas de GPU.
export LIBGL_ALWAYS_SOFTWARE=1
export GALLIUM_DRIVER=llvmpipe
export LANG=C.UTF-8
export LC_ALL=C.UTF-8

logs="$HOME/.ubuntukde/logs"
mkdir -p "$logs" /run/user/0 /tmp/.X11-unix
chmod 700 /run/user/0 2>/dev/null
chmod 1777 /tmp/.X11-unix 2>/dev/null
cd "$HOME" || exit 1

Xvnc :1 -geometry 1280x800 -depth 24 -rfbport 5901 \
  -SecurityTypes None -AlwaysShared -localhost -nolisten tcp -dpi 96 \
  >"$logs/xvnc.log" 2>&1 &

for _ in $(seq 1 60); do
  [ -S /tmp/.X11-unix/X1 ] && break
  sleep 0.5
done

if [ ! -S /tmp/.X11-unix/X1 ]; then
  echo "Xvnc n'a pas démarré." >&2
  cat "$logs/xvnc.log" >&2
  exit 1
fi

websockify --web=/usr/share/novnc 127.0.0.1:6080 127.0.0.1:5901 \
  >"$logs/websockify.log" 2>&1 &

echo "Bureau prêt : VNC 5901, noVNC 6080."
exec dbus-run-session -- startplasma-x11
