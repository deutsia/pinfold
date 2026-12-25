# Building Pinfold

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

## Tests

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
