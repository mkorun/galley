#!/usr/bin/env bash
# Compile and run a consumer of the tarball with only the published files in scope.
set -euo pipefail
directory=$(mktemp -d)
trap 'rm -rf -- "$directory"' EXIT
consumer="$directory/consumer"
package="$consumer/node_modules/@mkorun/galley"
bun pm pack --quiet --ignore-scripts --filename "$directory/galley.tgz"
mkdir -p "$package"
tar -xzf "$directory/galley.tgz" --strip-components=1 -C "$package"
cp tests/support/package-consumer.mts "$consumer/"
tsc="$PWD/node_modules/typescript/bin/tsc"
cd "$consumer"
options=(--noEmit --target ES2022 --strict --skipLibCheck false package-consumer.mts)
node "$tsc" --module NodeNext "${options[@]}"
node "$tsc" --module ESNext --moduleResolution Bundler "${options[@]}"
bun package-consumer.mts
node package-consumer.mts
