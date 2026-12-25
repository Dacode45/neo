#!/usr/bin/env bash
# Fills the iOS project with the editor, then gives it this fork's own name
# and IDs. Run by .github/workflows/neo-mia.yml from the top of the repo on a
# Mac; it edits tracked files, so run it on a throwaway checkout.
set -euo pipefail
: "${BUNDLE_ID:?}" "${TEAM_ID:?}" "${APP_NAME:?}" "${APP_VERSION:?}" "${BUILD_NUMBER:?}"

npm install --ignore-scripts --no-audit --no-fund
node scripts/pocket-www.js
(cd pocket && npm install --no-audit --no-fund && npx cap sync ios)

ios=pocket/ios/App
upstream=com.hughhowey.neo.pocket
perl -pi -e "s/\Q$upstream\E/$BUNDLE_ID/g; s/DEVELOPMENT_TEAM = \w+;/DEVELOPMENT_TEAM = $TEAM_ID;/; s/CURRENT_PROJECT_VERSION = [\d.]+;/CURRENT_PROJECT_VERSION = $BUILD_NUMBER;/; s/MARKETING_VERSION = [\d.]+;/MARKETING_VERSION = $APP_VERSION;/" \
  "$ios/App.xcodeproj/project.pbxproj"
perl -pi -e "s/\Q$upstream\E/$BUNDLE_ID/g; s/NEO Pocket/$APP_NAME/g" "$ios/App/Info.plist" "$ios/App/App.entitlements"

# upstream moved something: stop rather than ship half of one app's IDs
if grep -rn "$upstream" "$ios/App.xcodeproj" "$ios/App/Info.plist" "$ios/App/App.entitlements"; then exit 1; fi
grep -q "PRODUCT_BUNDLE_IDENTIFIER = $BUNDLE_ID;" "$ios/App.xcodeproj/project.pbxproj"
grep -q "DEVELOPMENT_TEAM = $TEAM_ID;" "$ios/App.xcodeproj/project.pbxproj"
grep -q "CURRENT_PROJECT_VERSION = $BUILD_NUMBER;" "$ios/App.xcodeproj/project.pbxproj"
grep -q "MARKETING_VERSION = $APP_VERSION;" "$ios/App.xcodeproj/project.pbxproj"
grep -q "<string>iCloud.$BUNDLE_ID</string>" "$ios/App/App.entitlements"
grep -q "<string>$APP_NAME</string>" "$ios/App/Info.plist"
