# Flare Agent Notes

Flare is a React Native mobile app concept for offline friend finding at crowded festivals and events.

## Product Direction

- Main experience: a compass/radar screen that points toward friends using phone GPS/GNSS, compass/IMU heading, and offline mesh updates.
- Users can create groups, join via QR/invite code, set a username, and choose a unique color within each group.
- Friend location sharing, group chat, pings, Beacon ("everyone come to me", main Home button), SOS (emergency, hold the small header pill), and last-seen/accuracy indicators are core.
- Venue maps are secondary: prefer calibrated event map images for the MVP; consider MapLibre/offline tile packs later.

## Technical Direction

- Use React Native with TypeScript and Bun for package/script workflows.
- Use the mesh SDK as the offline transport layer for encrypted chat, group/location payloads, peer discovery, retries, and transport switching.
- Mesh SDK `@offline-protocol/mesh-sdk@0.26.0` is installed via Bun; full SDK README is at `node_modules/@offline-protocol/mesh-sdk/README.md` (old `reference-dumps/meshsdk.txt` was removed).
- GPS/GNSS and compass/IMU are outside the mesh SDK and should be handled with React Native/native location and sensor APIs.
- BLE/WiFi Direct/Internet/Reticulum from the SDK can complement each other, but the app must degrade cleanly when any signal is weak or unavailable.

## UX Principles

- Be honest about uncertainty: show distance, last seen, and accuracy/confidence instead of implying perfect precision.
- Keep the compass screen uncluttered: friend colors on the rim, optional distance on focus/tap, and detailed map/chat in secondary views.
- Avoid Google Maps offline dependency for MVP; use event-specific assets or offline map packs that the app controls.

## Current Project Status

- Real app (no mocks) in `src/`: `App.tsx` (navigation), `screens/`, `components/`, `services/` (mesh, location, meet, scanner, permissions), `state/` (zustand + MMKV), `protocol/` (wire envelope, QR links), `lib/`.
- Mesh SDK `@offline-protocol/mesh-sdk@0.34.0`. Upgrade guide: `docs/UPGRADING.md` in the SDK's GitHub repo (do not copy into this repo).
- Stack: `react-native-nitro-geolocation` (GPS + compass), `react-native-data-scanner` (QR), `react-native-mmkv`, `react-native-svg`, `react-native-qrcode-svg`, React Navigation. No Expo.
- Home is radar-first (active group). Groups list, group details, chat, find (Bluetooth hot/cold), meeting point (SDK DataStore), status screens.
- Transports: BLE + Wi-Fi Direct (`autoAccept`, `fastLink: 'requestedOnly'`). `advertiseNodeHash` is an Android opt-in toggle on the Status screen (privacy cost).
- Tested on one Android phone (Nothing `eeb57179`) and the iOS simulator (no Bluetooth/compass there). Phone ↔ simulator link over the same Wi-Fi (SDK LAN carrier, Bonjour) verified: group join via `flare://` link + approve, group chat both ways with delivery, location sharing, pause/resume. Nothing ↔ Realme (Android 13, no SIM) over real BLE: personal-QR admin add, chat both ways, location, pings with system notifications. Still untested: Wi-Fi Direct between real phones, photos, rssi, meet/event-map sync, background receipt.
- `flare://` links open the app (Android intent filter, iOS URL type) and go through `src/services/codes.ts`, the same path as a scanned QR. On the simulator: `xcrun simctl openurl <udid> 'flare://join?...'`.
- Background location ("pocket mode") uses the nitro-geolocation foreground service when "Allow all the time" is granted. Location sharing can be paused from Home (sends `loc_off`).
- `FlareNative` (Android `FlareNativeModule.kt`, iOS `ios/Flare/FlareNative.m`): battery state for the SDK and writing images to private files for the map.
- Mesh service tests in `__tests__/mesh.test.ts` mock the SDK; `__mocks__/` holds in-memory MMKV and notification mocks.

## TODO

- Crew code: short, expiring code (e.g. `K7Q-42M`) to join without a camera. The joiner asks nearby peers over the mesh who owns the code; the admin's phone answers with its invite, then the normal join request + admin approval. Rate-limit guesses. Check how the SDK can reach not-yet-known peers first.
- Radar: the MEET label gets clipped under your own marker when the meeting point is very close.
- Radar: a friend right next to you sits under your own marker and can't be tapped.
- UWB ranging (cm-level distance/direction) on phones that have it; needs a UWB phone to test.
- Mesh SDK 0.34 BLE bug: after a peer rotates its Bluetooth address, the dead server link is kept and the new link closed as "duplicate", so nothing gets through. `lib/bleWatchdog.ts` restarts the BLE transport; report upstream.

## Dev Workflow

- Fast Android build: `cd android && ./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a`, or `bun run android` (active arch only).
- Standalone test APK (no Metro, arm64): `bun run android:apk` → `android/app/build/outputs/apk/release/app-release.apk`. Signed with the debug keystore: fine for sideloading, not for the Play Store.
- iOS pods: `cd ios && bundle exec pod install`. Simulator build: `xcodebuild -workspace ios/Flare.xcworkspace -scheme Flare -sdk iphonesimulator -derivedDataPath ios/build/dd build`.
- New files/screens may not hot-reload: force-stop and relaunch the app.
- `adb reverse tcp:8081 tcp:8081` only after reconnects / "Unable to load script".
- Screenshot: `adb exec-out screencap -p > screenshots/flare-current.png`.

## Design

- "Wristband" look (festival flyer / sticker sheet): paper and ink, 2 px ink borders, 3 px hard offset shadows (`boxShadow`), acid lime (`#C8FF1A`) as the action colour, pink for Beacon, red for SOS. Light and dark mode follow the system.
- Tokens and type presets in `src/theme/index.ts` (`palette`, `type`, `fonts`, `hardShadow`). Shared controls in `src/components/ui.tsx` (`Button`, `Chip`, `Card`, `Count`, `TopBar`, `Field`, `Row`, `Sticker`), line icons in `src/components/Icon.tsx`. Pressed controls sink into their shadow.
- Fonts: Archivo Black (display) and static Archivo weights in `assets/fonts` (OFL), linked with `bunx react-native-asset`. Use `fonts.*` / `type.*`, never `fontWeight` (Android picks the wrong face).
- Every screen draws its own `TopBar`; the native stack header is off.
- Copy says "crew", not "group". Minimal or no emojis.
- HTML mockups that the app follows: `design/mockups/` (`wristband.html` Home, `screens.html` Chat/Group/Find, `icon.html`).

## Assets

- `assets/brand/flare-icon.svg`: source for every app icon (radar sticker on lime). 108 grid = Android adaptive size.
- Android launcher: adaptive icon with `@color/ic_launcher_background` (lime) and vector `drawable/ic_launcher_foreground.xml`; legacy PNGs in `mipmap-*` for API 24-25 (rendered with `rsvg-convert`).
- `drawable/ic_launcher_monochrome.xml` (themed icon) and `drawable/ic_notification.xml`: one-colour radar mark.
- iOS app icons in `ios/Flare/Images.xcassets/AppIcon.appiconset` (rendered from the SVG, no alpha); launch screen is lime with `LaunchMark` (custom fonts don't load on iOS launch screens).

## Validation

- `bunx tsc --noEmit`, `bun run lint`, `bun run test -- --runInBand`. Run before handoff, not after every visual tweak.
