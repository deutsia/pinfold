# Pinfold

Pinfold is an Android app for browsing Pinterest ad free. You don't need an account: follow topics you like, save pictures into collections, and keep all of it on your phone. It has no ads of its own and no trackers.

It is an independent project, not affiliated with Pinterest.

## What it does

- Home shows pictures for the topics, boards and people you follow. The list stays on your phone.
- Search for pictures, videos, boards and people, and look through boards and profiles.
- Save pictures, sort them into collections and search what you saved. Saved pictures can be seen without a connection.
- Save a public Pinterest board as a collection.
- Download pictures and videos to the gallery.
- Pass a collection on as a file, and keep a backup of everything as a file.
- Hide single pictures or everything from one person. Pictures that Pinterest labels as AI are left out unless you turn them on; it does not label all of them.
- Light, dark and black themes, and text up to 200 percent.

Share links and codes from older versions still open. Collections are shared as a link or as a file. Behind a link is a small server of Pinfold's own (see `server/`), which keeps the collection encrypted and can't read it.

## Binternet instances

Pictures normally come straight from Pinterest. Like any website, it can see your internet address and what you search for.

If you prefer, turn on a [Binternet](https://github.com/AhwxOrg/Binternet) instance under Settings. It fetches pictures from Pinterest for you. Search works with it; boards, people, videos and the AI labels do not.

- Addresses ending in `.i2p` need an I2P app on the phone with its HTTP proxy at port 4444, addresses ending in `.onion` a Tor app with its SOCKS port at 9050. Pinfold uses them by itself. The operator of such an instance does not see your internet address; the operator of any other instance does. Both see what you search for.
- An instance is turned on only after it has answered.
- While an instance is on, nothing goes to Pinterest around it, also when it does not answer.
- If the I2P or Tor app is not running, another app on the phone could listen at its port and see what is asked for.

Pinfold sends no cookies, but the same follows or a rare search can still show that it is you again. Websites open in your browser, outside Pinfold.

What you save is kept on the phone, together with a copy of each saved picture, and is not encrypted by Pinfold. The app lock covers the screen; it does not protect the data from somebody who can read the storage of the phone.

## Translate it

Pinfold speaks 18 languages and follows the one your phone is set to. [TRANSLATING.md](TRANSLATING.md) says how to correct a translation or add a language.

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
