#!/usr/bin/env bash
# Puts everything the website needs to RUN into one folder, so the Azure server only has to
# unpack it. Run after `next build`:
#
#   .github/scripts/package-for-azure.sh <output folder>
#
# Why: the server is small and shared with the API. It used to install all ~400 packages and
# build the site again on every deploy, on the machine serving the live site. On Dec 22 2026 that
# install was killed part way and the site was down for about 40 minutes.
#
# How: Azure still runs its installer (Oryx), but build.env tells it to unpack prod_modules.tgz
# instead of running `npm install` and `next build`. If the unpack ever fails, it falls back to
# `npm install`, with package.json trimmed so that installs only what the site runs on.
set -euo pipefail

out="${1:?Usage: package-for-azure.sh <output folder>}"
[ -f .next/BUILD_ID ] || { echo "No finished build in .next. Run 'npm run build' first."; exit 1; }
[ ! -e "$out" ] || { echo "$out already exists. Give a folder that doesn't."; exit 1; }

# /backend/* is proxied to an address fixed at build time, and this build is the one that goes
# live. Without the variable the site would load but every API call would fail.
api="${NEXT_PUBLIC_API_URL:?Set NEXT_PUBLIC_API_URL to the address of the API}"
grep -qF "\"$api/" .next/routes-manifest.json || { echo "The build doesn't point at $api."; exit 1; }

mkdir -p "$out/.next"
tar -cf - --exclude=./cache --exclude=./dev -C .next . | tar -xf - -C "$out/.next"
cp -R public next.config.ts tsconfig.json package.json package-lock.json "$out/"

# Only the packages the site runs on, at the exact versions in package-lock.json.
modules="$(mktemp -d)"
trap 'rm -rf "$modules"' EXIT
cp package.json package-lock.json "$modules/"
(cd "$modules" && npm ci --omit=dev --no-audit --no-fund)
# npm also downloads copies for Alpine Linux ("musl"). The Azure server runs Debian and never loads
# them, and they are a quarter of the total.
rm -rf "$modules"/node_modules/@next/swc-*-musl "$modules"/node_modules/@img/*musl*

# One tar file, because the artifact upload drops symlinks and is slow with thousands of files.
# Don't name it node_modules.tar.gz: Oryx uses that name itself and would skip it.
tar -czf "$out/prod_modules.tgz" -C "$modules" node_modules

# With no "build" script and no devDependencies, the fallback can't build the site on the server.
(cd "$out" && npm pkg delete devDependencies scripts.build)

echo 'CUSTOM_BUILD_COMMAND=tar -xzf prod_modules.tgz && rm -f prod_modules.tgz || npm install' > "$out/build.env"

du -sh "$out" "$out/prod_modules.tgz"
