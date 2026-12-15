#!/bin/sh
# Builds Weetbix for Mac from this checkout, signed with the Developer ID certificate in the keychain:
#   sh weetbix/build.sh            → <build folder>/app/dist/mac-arm64/Weetbix.app and Weetbix-mac-arm64.dmg
# The source is copied to a build folder outside the repository and renamed there (copy.sh); nothing here changes.
# To only check a change, unsigned and quicker: sh weetbix/try.sh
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
sh weetbix/copy.sh "$BUILD" "$VERSION"
cd "$BUILD"
YOGURT_SIGN_ID="${WEETBIX_SIGN_ID:-$TEAM}" YOGURT_NOTARY_PROFILE=weetbix-notary YOGURT_NOTARIZE="${WEETBIX_NOTARIZE:-0}" \
  sh app/scripts/release-mac.sh
APP=app/dist/mac-arm64/Weetbix.app
if otool -L "$APP"/Contents/Resources/bin/* | grep -E '/opt/homebrew|/usr/local'; then echo "a helper needs a library only this Mac has" >&2; exit 1; fi
# updates come from this fork, never from upstream
grep -q "owner: edkranz" "$APP/Contents/Resources/app-update.yml" && grep -q "repo: weetbix" "$APP/Contents/Resources/app-update.yml" \
  || { echo "the app would not update from the fork" >&2; exit 1; }
[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")" = "$VERSION" ] || { echo "the app isn't $VERSION" >&2; exit 1; }
# what Weetbix does differently, tried in the built code with stand-ins for the mic and the call (no window shows)
cp "$REPO"/weetbix/*.spec.ts "$REPO"/weetbix/e2e.ts app/e2e/
(cd app && npx playwright test --workers=1 autoRecord localAi)
echo "Weetbix $VERSION: $BUILD/$APP"
