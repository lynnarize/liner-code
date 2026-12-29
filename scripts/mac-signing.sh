# How a Mac release is signed and notarized, for scripts/release.sh to source. Kept apart so a test can run it against
# stand-ins for Apple's tools (desktop/test/signing.test.ts). Setting it up once: docs/SIGNING.md.
# Nothing here holds a secret: the certificate and the notary's password stay in the login keychain, and are named only.

# The "Developer ID Application" identity in your keychain, or nothing.
developer_id() {
  security find-identity -v -p codesigning 2>/dev/null | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1
}

# Sets LINER_SIGN_IDENTITY and LINER_NOTARY_PROFILE for this release, or says what's missing and fails. Asked before the
# tests and the build. Signed and not notarized, macOS would still block the first open, and every copy that took the
# release would from then on refuse one not signed by the same developer: so it's both, or neither.
signing_ready() {
  LINER_SIGN_IDENTITY="${LINER_SIGN_IDENTITY:-$(developer_id)}"
  export LINER_SIGN_IDENTITY
  if [[ -z "$LINER_SIGN_IDENTITY" ]]; then
    # A profile and no identity is a certificate that expired or went missing, not a Mac that was never set up.
    if [[ -n "${LINER_NOTARY_PROFILE:-}" ]]; then
      echo "LINER_NOTARY_PROFILE is set, but there's no valid Developer ID Application certificate in your keychain: see docs/SIGNING.md" >&2
      return 1
    fi
    echo "  No Developer ID on this Mac: signed ad hoc, so macOS blocks the first open (docs/SIGNING.md)"
    return 0
  fi
  export LINER_NOTARY_PROFILE="${LINER_NOTARY_PROFILE:-liner-code}"
  if ! xcrun --find stapler >/dev/null 2>&1; then
    echo "Notarizing needs Xcode, and xcrun can't find its stapler: install Xcode, then sudo xcode-select -s /Applications/Xcode.app" >&2
    return 1
  fi
  local said
  if ! said="$(xcrun notarytool history --keychain-profile "$LINER_NOTARY_PROFILE" 2>&1)"; then
    echo "$said" >&2
    echo "Apple's notary didn't take the keychain profile \"$LINER_NOTARY_PROFILE\". To make it: xcrun notarytool store-credentials \"$LINER_NOTARY_PROFILE\" (docs/SIGNING.md)" >&2
    return 1
  fi
  echo "  Signing as $LINER_SIGN_IDENTITY, notarizing with the profile $LINER_NOTARY_PROFILE"
}

# Whether macOS would open the app at $1 as a fresh download: Apple's ticket is on it, and Gatekeeper takes it.
app_opens() {
  xcrun stapler validate -q "$1" && spctl --assess --type execute --verbose=2 "$1"
}

# Signs the disk image at $1, has Apple notarize it, and puts the ticket on it. The app inside has its own, but macOS looks
# at the image first. This changes the file, so its SHA-256 is taken afterwards.
notarize_image() {
  local said id
  codesign --force --timestamp --sign "$LINER_SIGN_IDENTITY" "$1" || return 1
  # Its answer is read, not only its exit code: notarytool can end well on an image Apple refused.
  said="$(xcrun notarytool submit "$1" --keychain-profile "$LINER_NOTARY_PROFILE" --wait --output-format json)" || true
  if ! grep -Eq '"status" *: *"Accepted"' <<<"$said"; then
    echo "Apple didn't notarize $(basename "$1"): $said" >&2
    id="$(sed -n 's/.*"id" *: *"\([^"]*\)".*/\1/p' <<<"$said" | head -1)"
    if [[ -n "$id" ]]; then xcrun notarytool log "$id" --keychain-profile "$LINER_NOTARY_PROFILE" >&2 || true; fi
    return 1
  fi
  xcrun stapler staple -q "$1" && spctl --assess --type open --context context:primary-signature --verbose=2 "$1"
}
