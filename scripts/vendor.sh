#!/usr/bin/env bash
# Packs the libraries that this uses out of the repos beside this folder, into vendor/, so that a clone needs none of
# them. Run it after a change to one of them, once that is built.
set -euo pipefail
cd "$(dirname "$0")/.."
beside=..
rm -f vendor/*.tgz
# ygg-ui and ygg-charts are packed as part of their own build.
for name in ygg-ui ygg-charts; do
  version=$(node -p "require('$beside/$name/package.json').version")
  cp "$beside/$name/mozabes-$name-$version.tgz" vendor/
done
for name in ygg-animation ygg-animation-rattle; do
  npm pack --silent --ignore-scripts --pack-destination "$PWD/vendor" "./$beside/$name"
done
# What runs a program of ygg-rattle-wasm. The rest of that repo is only for building one.
cp "$beside/ygg-rattle-wasm/host/host.js" vendor/rattle-host.js
npm install --no-audit --no-fund ./vendor/*.tgz
