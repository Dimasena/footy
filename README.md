# Footy app (iOS + Android)

Capacitor 8 shell around the Footy website in `../site`. One app for players (find and book pitches) and owners
(the venue admin behind sign-in, at "Подключить поле"). Bundle ID `kz.footy.app`.

```
npm install
npm run sync       # copy ../site into www/ (Supabase and Leaflet bundled, no CDNs) and into both apps
npm run ios        # sync + open in Xcode
npm run android    # sync + open in Android Studio
npm run assets     # regenerate icons and splash from assets/ (node scripts/make-assets.mjs redraws those)
```

Run `npm run sync` after every change to the website. App-only behaviour lives in `../site/js/native.js`
(external links open in WhatsApp / Phone / 2GIS, Android back button, status bar); it does nothing on the website.

Needs Node 22+ (Capacitor 8; Capacitor 9 would need Node 24), Xcode for iOS, Android Studio for Android.

Android from the command line (no Studio window needed):
```
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ANDROID_HOME=~/Library/Android/sdk
npm run sync && (cd android && ./gradlew assembleDebug)       # -> android/app/build/outputs/apk/debug/app-debug.apk
~/Library/Android/sdk/emulator/emulator -avd Footy_Pixel &    # Pixel 8, Android 16 emulator
~/Library/Android/sdk/platform-tools/adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```
Android Studio ships Java 25, so the Gradle wrapper is set to 9.2.1 (8.x cannot run on Java 25).
On phones with an Android System WebView older than 140 the page is padded below the status bar (green window
background fills it); on newer ones it draws edge to edge using `env(safe-area-inset-*)`.

## Publishing
- iOS: Apple Developer Program ($99/year) → in Xcode set your Team on the App target → Product → Archive → upload.
  App Store Connect needs screenshots, a privacy policy URL, and a description.
- Android: Google Play Console ($25 once) → Android Studio → Build → Generate Signed App Bundle → upload the .aab.
