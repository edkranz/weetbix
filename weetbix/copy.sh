#!/bin/sh
# Makes the copy of this checkout that Weetbix is built from: sh weetbix/copy.sh <folder> <version>
# Yogurt's files are never changed here. They are copied, then renamed and patched in the copy (rebrand.mjs).
#   WEETBIX_KEEP_NATIVE=1          keep the helper programs an earlier copy in this folder built, if nothing in them changed
set -e
cd "$(dirname "$0")/.."
REPO=$(pwd)
BUILD="$1"
VERSION="$2"
[ -n "$BUILD" ] && [ -n "$VERSION" ] || { echo "usage: sh weetbix/copy.sh <folder> <version>" >&2; exit 1; }
case "$BUILD" in /*) ;; *) echo "the build folder must be a full path" >&2; exit 1;; esac
case "$BUILD" in "$REPO"|"$REPO"/*) echo "the build folder must be outside the repository" >&2; exit 1;; esac
# only ever empties a folder it made itself
if [ -d "$BUILD" ] && [ ! -f "$BUILD/.weetbix-copy" ] && [ -n "$(ls -A "$BUILD")" ]; then
  echo "$BUILD has something else in it" >&2; exit 1
fi
KEPT="$BUILD.native"
NATIVE="app/resources/bin app/resources/vad app/native/.whisper-build app/native/.notification-headers"
rm -rf "$KEPT"
if [ "$WEETBIX_KEEP_NATIVE" = 1 ] && [ -f "$BUILD/.weetbix-native" ]; then
  for d in .weetbix-native $NATIVE; do
    if [ -e "$BUILD/$d" ]; then mkdir -p "$KEPT/$(dirname "$d")"; mv "$BUILD/$d" "$KEPT/$d"; fi
  done
fi
rm -rf "$BUILD"
mkdir -p "$BUILD"
touch "$BUILD/.weetbix-copy"
# the files git knows about, as they are now (edits and deletions that aren't committed too), without build output
git ls-files -z --cached --others --exclude-standard --deduplicate -- . ':!ios' | perl -0 -ne 'chomp; print "$_\0" if -e || -l' | tar --null -T - -cf - | tar -xf - -C "$BUILD"
cd "$BUILD"
pnpm install --frozen-lockfile
node "$REPO/weetbix/rebrand.mjs" "$BUILD" "$VERSION"
# the rules can match and still not fit what upstream changed around them
(cd app && npx tsc -p .)
# Xcode 26.2's Swift gives up on one expression in yogurt-mac that 26.4 (upstream's, and CI's) compiles: let it use more
if xcrun swiftc --version 2>&1 | grep -q 'Swift version 6\.2'; then
  sed -i '' 's/xcrun swiftc -O /xcrun swiftc -O -Xfrontend -solver-expression-time-threshold=6000 -Xfrontend -solver-memory-threshold -Xfrontend 4000000000 /' app/scripts/native.sh
fi
# the speech programs never use OpenMP, as in upstream's releases: CMake takes Homebrew's when a Mac has it, and the signed
# app can't load that
grep -q -- '-DGGML_METAL=ON' app/scripts/native.sh || { echo "native.sh builds whisper.cpp another way now: check OpenMP is still off" >&2; exit 1; }
sed -i '' 's/-DGGML_METAL=ON/-DGGML_OPENMP=OFF -DGGML_METAL=ON/' app/scripts/native.sh
# what the helpers are built from, renamed: the same as last time means last time's are still right
find app/native app/scripts/native.sh app/scripts/native.mjs app/scripts/notification-native.mjs -type f | sort \
  | xargs shasum -a 256 | shasum -a 256 > .weetbix-native
if [ -f "$KEPT/.weetbix-native" ] && cmp -s "$KEPT/.weetbix-native" .weetbix-native; then
  for d in $NATIVE; do
    if [ -e "$KEPT/$d" ]; then rm -rf "$d"; mkdir -p "$(dirname "$d")"; mv "$KEPT/$d" "$d"; fi
  done
  # newer than the sources just copied, so native.sh leaves them alone
  find app/resources/bin app/resources/vad -type f -exec touch {} +
  echo "kept the helper programs"
fi
rm -rf "$KEPT"
