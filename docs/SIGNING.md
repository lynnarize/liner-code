# Signing and notarizing the Mac app

A release is built on your own Mac by `npm run release` (`scripts/release.sh`); GitHub Actions only runs the tests.
So the certificate and the password stay in that Mac's login keychain. Nothing goes into the repository, GitHub's
secrets, a file or a chat.

With a Developer ID in the keychain, the script signs the app and the disk image, has Apple notarize both, and stops
if either is refused. Without one it signs ad hoc, and macOS blocks the first open.

## Set it up once

You need a paid [Apple Developer Program](https://developer.apple.com/programs/) membership and Xcode 13 or later
(26 or later for the icon that turns dark).

1. **The certificate.** As the Account Holder, follow Apple's
   [Create Developer ID certificates](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/)
   and choose **Developer ID Application**. Make the signing request on the Mac that builds releases, since the private
   key stays there, then open the downloaded `.cer` so it goes into your login keychain. Check it:

   ```bash
   security find-identity -v -p codesigning    # lists "Developer ID Application: Your Name (TEAMID)"
   ```

2. **The notary's password.** Make an [app-specific password](https://support.apple.com/102654) for your Apple
   Account, then store it in the keychain. This asks for the password and doesn't show it, so don't put it in the
   command, where your shell's history would keep it:

   ```bash
   xcrun notarytool store-credentials "liner-code" --apple-id "YOUR_APPLE_ACCOUNT" --team-id "TEAMID"
   ```

3. **Keep a backup.** In Keychain Access, export the certificate with its private key as a `.p12` and keep it in your
   password manager.

`npm run release` finds both by itself. `LINER_SIGN_IDENTITY` and `LINER_NOTARY_PROFILE` name others.

## The first signed release

1. Run `npm run release` without `--publish`. It ends with the files in `build/release` and publishes nothing.
2. Prove it as a person would meet it: send the `.dmg` through a browser download to a Mac that never ran Liner Code (or
   a new user account), drag the app to Applications and open it. macOS should ask once whether to open an app from the
   internet, with no trip to **Open Anyway**.
3. In the same release, change what says the Mac app isn't signed: `README.md` ("Install the beta", "On a Mac it updates itself" and
   "Updates"), the "macOS first open" tab in `site/src/pages/index.astro` (it is written twice), and a line in
   `docs/CHANGELOG-next.md`.

**There is no way back to ad hoc.** Copies out there now take the first signed release, and from then on accept updates
only from the same Team ID. Every later release has to be signed by the same Apple team. A renewed certificate from that team is fine.
Set `LINER_NOTARY_PROFILE=liner-code` in your shell's profile, and the script stops instead of going ad hoc when the certificate
is missing or has expired.

## When Apple refuses it

The script prints Apple's log, which names each file and why. To read one again:
`xcrun notarytool log SUBMISSION_ID --keychain-profile liner-code`.
