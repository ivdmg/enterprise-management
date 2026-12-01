#!/bin/sh
set -eu
landing_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
mkdir -p "$landing_dir/dist"
cp "$landing_dir/index.html" "$landing_dir/style.css" "$landing_dir/flow.js" \
  "$landing_dir/theme.js" "$landing_dir/hero-light.webp" "$landing_dir/brand.svg" "$landing_dir/hero.webp" "$landing_dir/showcase.png" "$landing_dir/dist/"
cp -R "$landing_dir/fonts" "$landing_dir/vendor" "$landing_dir/dist/"
