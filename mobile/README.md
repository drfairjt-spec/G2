# Legendin mobile apps (Android + iOS)

Capacitor shells that open the live site `https://legendin.ir`
(`capacitor.config.json` → `server.url`). Web changes go live in the apps with
every deploy to the legendin.ir server; rebuild the apps only for icon, name,
URL or native changes. (Before v2.0.0 they opened the Vercel demo.)
`www/offline.html` shows when the site cannot be reached.

## Android (Windows, local)

Needs JDK 21+ and the Android SDK (Android Studio).

```sh
cd mobile
npm ci
npx cap sync android
cd android && gradlew assembleDebug   # JAVA_HOME = JDK 21+
```

APK: `android/app/build/outputs/apk/debug/app-debug.apk` (install on a phone
with "unknown sources" allowed). For Google Play / Cafe Bazaar / Myket build a
signed release: Android Studio → Build → Generate Signed App Bundle.

## iOS (needs macOS + Xcode)

GitHub Actions workflow `Mobile apps` builds on a macOS runner and uploads an
unsigned IPA (sideload with AltStore/Sideloadly, which re-sign it with your
Apple ID) and a simulator build. Run it from the Actions tab.
App Store / TestFlight needs an Apple Developer account ($99/year): open
`ios/App/App.xcodeproj` in Xcode on a Mac, set the Team, then Product → Archive.

## Change the site URL or icon

- URL: `capacitor.config.json` → `server.url`, then `npx cap sync`.
- Icon/splash: replace files in `assets/`, then `npx capacitor-assets generate`.
