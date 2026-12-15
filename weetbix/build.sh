#!/bin/sh
# Builds Weetbix for Mac from this checkout, signed with the Developer ID certificate in the keychain:
#   sh weetbix/build.sh            → <build folder>/app/dist/mac-arm64/Weetbix.app and Weetbix-mac-arm64.dmg
# The source is copied to a build folder outside the repository and renamed there (rebrand.mjs); nothing here changes.
# Upstream's own app/scripts/release-mac.sh then builds, signs and checks it.
#   WEETBIX_VERSION=0.3.11901      the version (default: the first build of this Yogurt, see version.mjs)
#   WEETBIX_BUILD_DIR=...          the build folder (default: ~/Library/Caches/weetbix-build)
#   WEETBIX_NOTARIZE=1             also notarize, with the notarytool keychain profile weetbix-notary
set -e
cd "$(dirname "$0")/.."
REPO=$(pwd)
BUILD="${WEETBIX_BUILD_DIR:-$HOME/Library/Caches/weetbix-build}"
VERSION="${WEETBIX_VERSION:-$(node weetbix/version.mjs)}"
TEAM=$(node -p 'require("./weetbix/config.json").teamId')
case "$BUILD" in "$REPO"|"$REPO"/*) echo "the build folder must be outside the repository" >&2; exit 1;; esac
# only ever empties a folder it made itself
if [ -d "$BUILD" ] && [ ! -f "$BUILD/.weetbix-copy" ] && [ -n "$(ls -A "$BUILD")" ]; then
  echo "$BUILD has something else in it" >&2; exit 1
fi
rm -rf "$BUILD"
mkdir -p "$BUILD"
touch "$BUILD/.weetbix-copy"
# the files git knows about, as they are now (edits that aren't committed too), without build output
git ls-files -z --cached --others --exclude-standard --deduplicate -- . ':!ios' | tar --null -T - -cf - | tar -xf - -C "$BUILD"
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
YOGURT_SIGN_ID="${WEETBIX_SIGN_ID:-$TEAM}" YOGURT_NOTARY_PROFILE=weetbix-notary YOGURT_NOTARIZE="${WEETBIX_NOTARIZE:-0}" \
  sh app/scripts/release-mac.sh
APP=app/dist/mac-arm64/Weetbix.app
if otool -L "$APP"/Contents/Resources/bin/* | grep -E '/opt/homebrew|/usr/local'; then echo "a helper needs a library only this Mac has" >&2; exit 1; fi
# updates come from this fork, never from upstream
grep -q "owner: edkranz" "$APP/Contents/Resources/app-update.yml" && grep -q "repo: weetbix" "$APP/Contents/Resources/app-update.yml" \
  || { echo "the app would not update from the fork" >&2; exit 1; }
[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")" = "$VERSION" ] || { echo "the app isn't $VERSION" >&2; exit 1; }
# what Weetbix does differently, tried in the built code with stand-ins for the mic and the call (no window shows)
cp "$REPO"/weetbix/*.spec.ts app/e2e/
(cd app && npx playwright test --workers=1 autoRecord localAi)
echo "Weetbix $VERSION: $BUILD/$APP"
