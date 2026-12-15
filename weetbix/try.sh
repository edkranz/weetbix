#!/bin/sh
# Checks a change to Weetbix without signing anything: makes the copy, typechecks and builds it, and runs the specs in it.
#   sh weetbix/try.sh              → every weetbix/*.spec.ts
#   sh weetbix/try.sh localAi      → only the specs named
# The copy stays in ~/Library/Caches/weetbix-try (or WEETBIX_TRY_DIR) to read. Editing it changes nothing: edit weetbix/.
set -e
cd "$(dirname "$0")/.."
REPO=$(pwd)
BUILD="${WEETBIX_TRY_DIR:-$HOME/Library/Caches/weetbix-try}"
WEETBIX_KEEP_NATIVE=1 sh weetbix/copy.sh "$BUILD" "$(node weetbix/version.mjs)"
cd "$BUILD/app"
pnpm build
cp "$REPO"/weetbix/*.spec.ts "$REPO"/weetbix/e2e.ts e2e/
[ $# -gt 0 ] || set -- $(cd "$REPO/weetbix" && ls *.spec.ts | sed 's/\.spec\.ts$//')
# one at a time: the first start downloads Electron. And by file name, or upstream's specs with a like name would run too
for s in "$@"; do set -- "$@" "e2e/$s.spec.ts"; shift; done
npx playwright test --workers=1 "$@"
echo "Weetbix: everything passed"
