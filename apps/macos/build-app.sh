#!/bin/zsh
set -euo pipefail
exec /usr/bin/python3 -B "${0:A:h}/sign_install.py" "${1:-build}"
