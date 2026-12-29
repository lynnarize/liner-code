#!/usr/bin/env bash
# Builds a Liner Code release for GitHub: the app zipped the way its updater wants it, the zip's
# SHA-256 beside it (the updater won't put in a download it can't check), a disk image for a
# first install, and the Windows build as a setup and a zip (scripts/build-win.sh, which needs
# NSIS: brew install makensis).
#   npm run release                      build/release/Liner-Code-<version>-mac-<arch>.zip, .sha256 and .dmg,
#                                        and Liner-Code-<version>-win-x64-setup.exe and .zip, each with a .sha256
#   npm run release -- 0.2.0             sets package.json's version first
#   npm run release -- 0.2.0 --publish   …then publishes them with gh as the release v0.2.0
#   LINER_RELEASE_TITLE, LINER_RELEASE_NOTES (a file) name the release and say what's in it
#   LINER_WHATS_NEW (a folder) holds what the app shows of it: whats-new.json and whats-new.png, below
#   LINER_SIGN_IDENTITY, LINER_NOTARY_PROFILE name the Developer ID and the notary's keychain profile. Neither is needed:
#   the identity in your keychain is found, and the profile is liner-code unless you say another (docs/SIGNING.md)
#   LINER_SKIP_CHECKS=1 skips the type check and the tests (about 12 minutes) and the clean-tree check
# Every copy of the app looks at the repository's latest release (not drafts or pre-releases)
# every six hours, downloads it, and puts it in when you restart or quit.
#
# What's new, the card over the foot of the list and the dialog it opens, is made from two files that go
# up beside the downloads. Without them the app makes it from the release's notes, with no picture.
#   whats-new.json   { "line": "One sentence for the card.",
#                      "points": [{ "icon": "folder", "title": "One folder, one row", "words": "What it does for you." }] }
#                    One to four points. The line has 120 letters at most, a title 60, a point's words 180; plain
#                    words, with no HTML, link or Markdown. The icons are the names in contracts/src/index.ts
#                    NOTE_ICONS. A copy that shows the notes is older than the release: one that doesn't know an icon
#                    yet makes them from the text, so an icon added to that list waits a release before it is used.
#   whats-new.png    960 by 504, 2 MB at most: a real part of the app on the brand's blue shapes. It is shown
#                    whole in the dialog and cropped a little on the card, in the light look and the dark, so what
#                    matters stands in its middle. A page of that size drawn at 480 by 252 and photographed at 2x does.
# Both are checked here by the code the app checks them with (engine/src/release-notes.ts), before anything is built.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"

PUBLISH=0
NEXT=""
for a in "$@"; do
  case "$a" in
    --publish) PUBLISH=1 ;;
    [0-9]*.[0-9]*.[0-9]*) NEXT="$a" ;;
    *) echo "Unknown option: $a" >&2; exit 2 ;;
  esac
done

REPO="$(bash scripts/release-repo.sh)"
if [[ -z "$REPO" ]]; then
  echo "No GitHub repository: set \"repository\" in package.json or add a GitHub origin first," >&2
  echo "so the app knows where to look for its updates." >&2
  exit 1
fi
# Asked now rather than after the Mac build: the Windows setup needs NSIS.
if ! command -v makensis >/dev/null; then
  echo "NSIS isn't installed, and the Windows setup needs it: brew install makensis" >&2
  exit 1
fi

# So is what signs it: with a Developer ID in the keychain the app and the disk image are signed and notarized, with none both are ad hoc.
source scripts/mac-signing.sh
signing_ready

# What the app shows of it (the header above). A folder that was named and isn't right stops here; none named is said, and it goes on.
WHATS_NEW=()
if [[ -n "${LINER_WHATS_NEW:-}" ]]; then
  if ! node --input-type=module -e 'const { folderProblems } = await import(process.argv[1]); const wrong = folderProblems(process.argv[2]); for (const w of wrong) console.error("  " + w); process.exit(wrong.length ? 1 : 0);' "$ROOT/engine/src/release-notes.ts" "$LINER_WHATS_NEW"; then
    echo "The app can't show what is in $LINER_WHATS_NEW: put that right, or leave LINER_WHATS_NEW out." >&2
    exit 1
  fi
  WHATS_NEW=("$(cd "$LINER_WHATS_NEW" && pwd)/whats-new.json" "$(cd "$LINER_WHATS_NEW" && pwd)/whats-new.png")
else
  echo "  No LINER_WHATS_NEW: whats-new.json and whats-new.png are missing, so the app makes What's new from the release's notes, with no picture."
fi

# Every copy of the app takes a published release by itself, so what goes out has passed its checks first.
if [[ "${LINER_SKIP_CHECKS:-}" != 1 ]]; then
  if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
    echo "There are changes that aren't committed. Commit them first, so the release is what's in git." >&2
    exit 1
  fi
  echo "→ Checking types and running the tests (about 12 minutes; LINER_SKIP_CHECKS=1 skips them)"
  npm run typecheck
  npm run test:steady -w engine
  npm test -w desktop
fi

if [[ -n "$NEXT" ]]; then
  npm version "$NEXT" --no-git-tag-version --allow-same-version >/dev/null
fi
VERSION="$(node -p "require('./package.json').version")"
# The website and the release notes are built from CHANGELOG.md: a version with no entry there isn't ready.
if ! grep -q "^## $VERSION " CHANGELOG.md; then
  echo "CHANGELOG.md has no \"## $VERSION\" entry yet." >&2
  exit 1
fi

ARCH="$([[ "$(uname -m)" == "arm64" ]] && echo arm64 || echo x64)"
OUT="$ROOT/build/release"
ZIP="$OUT/Liner-Code-$VERSION-mac-$ARCH.zip"
DMG="$OUT/Liner-Code-$VERSION-mac-$ARCH.dmg"
WIN="$OUT/Liner-Code-$VERSION-win-x64.zip"
SETUP="$OUT/Liner-Code-$VERSION-win-x64-setup.exe"

echo "→ Liner Code $VERSION for $REPO"
bash scripts/build-mac.sh
if [[ -n "$LINER_SIGN_IDENTITY" ]]; then app_opens "$ROOT/build/Liner Code.app"; fi

echo "→ Zipping it"
mkdir -p "$OUT"
rm -f "$ZIP" "$ZIP.sha256"
ditto -c -k --sequesterRsrc --keepParent "$ROOT/build/Liner Code.app" "$ZIP"
( cd "$OUT" && shasum -a 256 "$(basename "$ZIP")" > "$(basename "$ZIP").sha256" )

echo "→ Making the disk image"
# A writable image first, so Finder can lay out its window before it's compressed: the app on the
# left, Applications on the right, and a picture with the arrow and what macOS does the first
# time you open it (make-dmg-background.swift, dmg-layout.applescript). The volume is mounted
# under its own name, or the picture's link in the layout would point at another.
IMG="$ROOT/build/dmg"
RW="$ROOT/build/dmg-rw.dmg"
VOL="Liner Code $VERSION"
rm -rf "$IMG" "$RW" "$DMG" "$ROOT/build/dmg-bg" && mkdir -p "$IMG/.background"
ditto "$ROOT/build/Liner Code.app" "$IMG/Liner Code.app"
ln -s /Applications "$IMG/Applications"
swift scripts/make-dmg-background.swift "$ROOT/build/dmg-bg" ${LINER_SIGN_IDENTITY:+notarized} >/dev/null
tiffutil -cathidpicheck "$ROOT/build/dmg-bg/background.png" "$ROOT/build/dmg-bg/background@2x.png" -out "$IMG/.background/background.tiff" >/dev/null
if [[ -d "/Volumes/$VOL" ]]; then hdiutil detach -quiet "/Volumes/$VOL"; fi
hdiutil create -quiet -volname "$VOL" -srcfolder "$IMG" -size "$(($(du -sm "$IMG" | cut -f1) + 20))m" -fs HFS+ -format UDRW -ov "$RW"
MNT="$(hdiutil attach -readwrite -noverify -noautoopen "$RW" | awk -F'\t' '/Apple_HFS/ {print $NF}')"
if ! osascript scripts/dmg-layout.applescript "$(basename "$MNT")" >/dev/null; then
  echo "  (Finder couldn't lay out the window, so it opens as a plain folder)"
fi
rm -rf "$MNT/.fseventsd"
sync
hdiutil detach -quiet "$MNT"
hdiutil convert -quiet "$RW" -format UDZO -imagekey zlib-level=9 -o "$DMG"
rm -rf "$IMG" "$RW" "$ROOT/build/dmg-bg"
if [[ -n "$LINER_SIGN_IDENTITY" ]]; then
  echo "→ Notarizing the disk image"
  notarize_image "$DMG"
fi
( cd "$OUT" && shasum -a 256 "$(basename "$DMG")" > "$(basename "$DMG").sha256" )

echo "→ Building for Windows"
bash scripts/build-win.sh x64 >/dev/null

echo "✓ $ZIP ($(du -h "$ZIP" | cut -f1))"
echo "  $(cut -d' ' -f1 "$ZIP.sha256")"
echo "✓ $DMG ($(du -h "$DMG" | cut -f1))"
echo "✓ $SETUP ($(du -h "$SETUP" | cut -f1))"
echo "  $(cut -d' ' -f1 "$SETUP.sha256")"
echo "✓ $WIN ($(du -h "$WIN" | cut -f1))"
echo "  $(cut -d' ' -f1 "$WIN.sha256")"

if [[ "$PUBLISH" == 1 ]]; then
  echo "→ Publishing v$VERSION"
  TITLE="${LINER_RELEASE_TITLE:-Liner Code $VERSION}"
  if [[ -n "${LINER_RELEASE_NOTES:-}" ]]; then NOTES=(--notes-file "$LINER_RELEASE_NOTES"); else NOTES=(--generate-notes); fi
  gh release create "v$VERSION" "$DMG" "$DMG.sha256" "$ZIP" "$ZIP.sha256" "$SETUP" "$SETUP.sha256" "$WIN" "$WIN.sha256" ${WHATS_NEW[@]+"${WHATS_NEW[@]}"} --repo "$REPO" --title "$TITLE" "${NOTES[@]}"
else
  echo
  echo "To publish it:"
  echo "  gh release create v$VERSION \"$DMG\" \"$DMG.sha256\" \"$ZIP\" \"$ZIP.sha256\" \"$SETUP\" \"$SETUP.sha256\" \"$WIN\" \"$WIN.sha256\"${WHATS_NEW[*]+ \"${WHATS_NEW[0]}\" \"${WHATS_NEW[1]}\"} --repo $REPO --title \"Liner Code $VERSION\" --generate-notes"
fi
