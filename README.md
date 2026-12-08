# Flare

Find your friends at gigs, festivals and treks, even with no signal.

Flare puts your crew on a radar and lets you text them phone to phone. No mobile network, no internet, no account and no server.

<p align="center"><img src="media/flare-demo.gif" width="270" alt="Flare: the radar pointing at friends, distance to one of them, crew chat, a meeting point on the map, a friend's Beacon and an SOS"></p>

## Download

**[Get the latest APK](https://github.com/awesamarth/flare/releases/latest)** for Android 7.0 or newer (64-bit phones).

It isn't on the Play Store yet, so Android will ask you to allow installs from your browser or file manager. Everyone in the crew needs Flare.

## What it does

- **Radar:** points to each friend, with the distance and how long ago their position came in.
- **Crew chat:** works with zero signal, and shows how many people got each message.
- **Ping:** makes a friend's phone ring so they look at it.
- **Find:** hot/cold over Bluetooth when a friend is close.
- **Meeting point:** drop it on the map. Save the map area before you lose signal and it works offline.
- **Beacon:** calls the whole crew to where you're standing.
- **SOS:** hold it and the whole crew sees where you are.
- **Join a crew:** scan a QR code or open an invite link. The admin approves.

## How it works

Phones talk to each other directly over Bluetooth and Wi-Fi Direct, using the [Offline Protocol](https://github.com/Offline-Protocol/offline-protocol-sdk) mesh SDK. Your own position comes from the phone's GPS and compass, so the radar needs no network.

Messages are encrypted, and the crew's data stays on the crew's phones. The more phones running Flare nearby, the further messages can travel.

## Status

This is an early release. What has been tested:

- Two Android phones over Bluetooth: joining a crew, chat both ways, location, pings and notifications.
- An Android phone and the iOS simulator on the same Wi-Fi.

Not tested yet: range in a real crowd, three or more phones relaying for each other, Wi-Fi Direct between real phones, and real iPhones. Bug reports from a real gig are very welcome.

## Build it yourself

You need [Bun](https://bun.sh), the Android SDK and JDK 17.

```sh
bun install
bun run start            # Metro
bun run android          # debug build on a connected phone
bun run android:apk      # standalone APK (arm64)
```

The APK ends up in `android/app/build/outputs/apk/release/`.

For iOS: `cd ios && bundle exec pod install`, then open `ios/Flare.xcworkspace` in Xcode.

## Built with

React Native, TypeScript, the [Offline Protocol mesh SDK](https://github.com/Offline-Protocol/offline-protocol-sdk), MapLibre, react-native-nitro-geolocation, MMKV and zustand. Fonts: Archivo and Archivo Black (SIL OFL).

## License

Flare's own code is [MIT](LICENSE). It uses the Offline Protocol mesh SDK, which is licensed under AGPL-3.0, so builds of the app that include the SDK (like the APK) also fall under the AGPL's terms.
