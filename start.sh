#!/bin/sh
# Uruchamia apkę na Linuxie i macOS. Za pierwszym razem potrzebuje internetu (pobiera pyserial).
set -e
cd "$(dirname "$0")"
if [ ! -f .venv/gotowe ]; then
  python3 -m venv .venv
  .venv/bin/python -m pip install -q -r requirements.txt
  touch .venv/gotowe
fi
exec .venv/bin/python -m obdapp "$@"
