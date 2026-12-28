#!/bin/zsh
set -e
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
swiftc -swift-version 5 -module-cache-path /tmp/bordo-swift-cache apps/macos/Sources/Destinos.swift tests/RouteCheck.swift -o "$tmp/check"
"$tmp/check"
