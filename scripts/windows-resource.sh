#!/bin/sh
set -eu

arch=$1
icon=$2
title=$3
file=$4
output=$5
make_resource() {
    if [ -n "${GO_WINRES_BIN:-}" ]; then
        "$GO_WINRES_BIN" "$@"
    else
        "${GO_BIN:-go}" run github.com/tc-hib/go-winres@v0.3.3 "$@"
    fi
}
make_resource simply --arch "$arch" --icon "$icon" --manifest none \
    --product-name "$title" --file-description "$title" --original-filename "$file" --out "$output"
