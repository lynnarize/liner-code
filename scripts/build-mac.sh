#!/usr/bin/env bash
# Builds "Liner Code.app" on Electron: the web app, the shell (desktop/), the engine bundled and
# its one dependency, an icon, the licences, and a signature. The engine runs on Electron's own
# Node, so the app needs no Node installed. Output: build/Liner Code.app
# Signing: a "Developer ID Application" identity in your keychain (or LINER_SIGN_IDENTITY) signs it
# with the hardened runtime; LINER_NOTARY_PROFILE (from `xcrun notarytool store-credentials`) also
# notarizes and staples it. With neither, it's signed ad hoc, like the alphas. Setting them up: docs/SIGNING.md.
#   npm run mac            a release build
#   npm run mac -- --open  …and open it
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
APP="$ROOT/build/Liner Code.app"
STAGE="$ROOT/build/stage"
VERSION="$(node -p "require('./package.json').version")"
# Where the app looks for its updates: package.json's "repository", or this checkout's GitHub origin.
REPO="$(bash scripts/release-repo.sh)"

echo "→ Building the app's pages"
npm run build -w ui >/dev/null

echo "→ Building the shell"
node desktop/build.ts

echo "→ Putting what goes inside together"
rm -rf "$STAGE"
mkdir -p "$STAGE/desktop" "$STAGE/node_modules/@anthropic-ai"
cp -R desktop/dist "$STAGE/desktop/"
cp -R ui/dist "$STAGE/ui"
# The engine bundled, with the files it reads (engine/build.ts): it starts in half the time its source took.
node engine/build.ts "$STAGE"
# The engine's only dependency. Its own Claude Code binary (about 260 MB) stays out: the engine
# drives the claude you installed and signed in to, so your plan and settings come along.
cp -R node_modules/@anthropic-ai/claude-agent-sdk "$STAGE/node_modules/@anthropic-ai/"
# Liner headless, which this app hands to a bot's computer from its own door (engine/src/computers.ts, packageFile): packed
# for this version and put beside the engine as headless/liner-code-headless.tgz.
echo "→ Packing Liner headless"
npm run headless:pack >/dev/null
mkdir -p "$STAGE/headless"
cp "dist/liner-code-headless-$VERSION.tgz" "$STAGE/headless/liner-code-headless.tgz"
# Liner Code's engine for your own server, which this app sends there over SSH (engine/src/servers.ts, serverPackage): packed
# for this version and put beside the engine as server/liner-code-server.tgz.
echo "→ Packing the server engine"
npm run server:pack >/dev/null
mkdir -p "$STAGE/server"
cp "dist/liner-code-server-$VERSION.tgz" "$STAGE/server/liner-code-server.tgz"
cat > "$STAGE/package.json" <<JSON
{ "name": "liner-code", "productName": "Liner Code", "version": "$VERSION", "type": "module", "main": "desktop/dist/main.cjs", "liner": { "releases": "$REPO" } }
JSON
if [[ -z "$REPO" ]]; then echo "  (no GitHub repository yet: this build won't look for updates)"; fi

echo "→ Making the icon"
# The brand's own files (docs/brand/bend): the white finish is the app's icon.
mkdir -p "$ROOT/build"
iconutil -c icns docs/brand/bend/AppIcon.iconset -o "$ROOT/build/AppIcon.icns"
# The four finishes for the Dock while the app is open: the one picked in Settings › Appearance, and before macOS 26, whose
# Dock only knows the .icns, the dark one while the system is dark (desktop/src/app-icon.ts).
mkdir -p "$STAGE/icons"
for finish in white sky cobalt dark; do cp "docs/brand/bend/bend-$finish.png" "$STAGE/icons/$finish.png"; done
# macOS 26 and later switch an app's icon with the appearance only when it comes from an Icon
# Composer icon compiled into Assets.car and named by CFBundleIconName. actool (Xcode 26 or later)
# takes desktop/AppIcon.icon as it is: icon.json with a light and a dark fill for the tile and each
# layer, and the caret's folds as filled outlines (it fills an SVG's stroked paths as shapes). It comes
# out as IconImageStack renditions for NSAppearanceNameAqua, NSAppearanceNameDarkAqua and
# ISAppearanceTintable (`xcrun assetutil --info Assets.car`). The .icns stays for older macOS.
CAR="$ROOT/build/icon-car"
ICON_CAR=""
rm -rf "$CAR" && mkdir -p "$CAR"
if xcrun actool desktop/AppIcon.icon --compile "$CAR" --platform macosx --minimum-deployment-target 13.0 --app-icon AppIcon --output-partial-info-plist "$CAR/partial.plist" >/dev/null 2>&1 && [[ -f "$CAR/Assets.car" ]]; then
  ICON_CAR="$CAR/Assets.car"
else
  echo "  (no actool from Xcode 26 or later here: on macOS 26 the icon won't turn dark with the system)"
fi

echo "→ Gathering the licences"
RES="$ROOT/build/licences"
rm -rf "$RES" && mkdir -p "$RES"
cp LICENSE THIRD_PARTY_NOTICES.md "$RES/"
cp node_modules/electron/dist/LICENSE "$RES/LICENSE.electron"
cp node_modules/electron/dist/LICENSES.chromium.html "$RES/"

if [[ -z "${LINER_SIGN_IDENTITY:-}" ]]; then
  LINER_SIGN_IDENTITY="$(security find-identity -v -p codesigning 2>/dev/null | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)"
fi
export LINER_SIGN_IDENTITY

echo "→ Wrapping it in Electron $(node -p "require('electron/package.json').version")"
if [[ -n "$LINER_SIGN_IDENTITY" ]]; then
  echo "  signing as $LINER_SIGN_IDENTITY${LINER_NOTARY_PROFILE:+, notarizing with $LINER_NOTARY_PROFILE}"
fi
OUT="$(node desktop/package.ts "$STAGE" "$ROOT/build/AppIcon.icns" "$ROOT/build/electron" "$RES"/* ${ICON_CAR:+"$ICON_CAR"})"
rm -rf "$APP"
mv "$OUT/Liner Code.app" "$APP"
rm -rf "$ROOT/build/electron" "$STAGE" "$RES" "$CAR"

if [[ -z "$LINER_SIGN_IDENTITY" ]]; then
  echo "→ Signing (ad hoc: no Developer ID on this Mac)"
  codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || echo "  (signing skipped)"
fi
codesign --verify --deep --strict "$APP" || { echo "The app's signature doesn't check out." >&2; exit 1; }

echo "✓ $APP ($(du -sh "$APP" | cut -f1))"
if [[ " $* " == *" --open "* ]]; then open "$APP"; fi
