#!/bin/sh
set -eu

cd "$(dirname "$0")"
root=$(pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

swiftc -module-cache-path "$stage/swift-cache" draw.swift -o "$stage/draw-icons"
"$stage/draw-icons" "$root"
