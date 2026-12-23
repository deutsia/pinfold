# Pinfold

Pinfold is an Android app for looking at public pictures from Pinterest without an account. It has no ads of its own, no trackers and no server behind it: your phone asks Pinterest directly, or over the connection you choose.

It is an independent project and not affiliated with Pinterest.

## What it does

- Home shows pictures for the topics, boards and people you follow. Following happens on the phone; nobody is told.
- Search for pins, videos, boards and people, and look through boards and profiles.
- Save pins, sort them into collections and search what you saved.
- Download pictures and videos to the gallery.
- Pass a collection on as a file, and keep a backup of everything as a file.
- Hide single pins or everything from one person.
- Light, dark and black themes, and text up to 200 percent.

Old share links and codes can still be opened. New ones are no longer made: they put your list on a public website.

## Connections

You choose how Pinfold reaches Pinterest. It never changes this by itself, and when the connection fails it stops and says so.

| Connection | Who sees your internet address | What works |
| --- | --- | --- |
| Direct | Pinterest | Everything |
| Tor, through an app such as Orbot | Not Pinterest | Everything, if Pinterest accepts it |
| Proxy (SOCKS5 or HTTP, without password) | The operator of the proxy | Everything, if Pinterest accepts it |
| [Binternet](https://github.com/AhwxOrg/Binternet) instance | The operator of the instance, unless it is reached through Tor or I2P | Search and pictures |

Whichever you choose, somebody at the other end sees what is searched for. The same follows or a rare search can show that it is you again. Websites open in your browser, which does not use the connection chosen in Pinfold. The app lists what it cannot hide under Settings, Privacy.

What you save is kept on the phone and is not encrypted by Pinfold. The app lock covers the screen; it does not protect the data from somebody who can read the storage of the phone.

## Build it

You need Node 24 or newer, JDK 21 and the Android SDK with platform 37 and build tools 37.0.0.

```sh
npm ci
npm run android:web                       # builds the web app and copies it into the Android project
cd android
./gradlew :app:assembleDebug              # or :app:assembleRelease, :app:assemblePreview
```

`release` and `preview` are unsigned unless you name a properties file with `storeFile`, `storePassword`, `keyAlias` and `keyPassword`:

```sh
./gradlew :app:assembleRelease -PpinfoldKeystore=/path/to/signing.properties
./gradlew :app:assemblePreview -PpinfoldPreviewKeystore=/path/to/preview.properties
```

The preview is the release build as a second app, "Pinfold Preview", which installs beside the normal one and has its own library.

## Test it

```sh
npm run check                             # types
npm test                                  # guard and unit tests
npm run test:browser                      # whole screens in a headless Chromium
cd android
./gradlew :app:testDebugUnitTest          # Java
./gradlew -I "$PWD/app/src/testRobolectric/robolectric.gradle" :app:testDebugUnitTest   # Java with Android classes
```

No test contacts Pinterest. `npm run dev` starts the app in a browser with made-up answers.

Only the code in `android/app/src/main/java/com/deutsia/pinfold/net` may open a connection. `npm run guard` fails when other code does.

## Credits

Pinfold learned how to read Pinterest from [Binternet](https://github.com/AhwxOrg/Binternet) and [py3-pinterest](https://github.com/bstoilov/py3-pinterest). The licenses of everything inside the app are listed under Settings, About.

## Legal

See [LEGAL.md](LEGAL.md).
