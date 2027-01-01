<div align="center">
<img width="160" height="160" src="icon.png" alt="">

# Pinfold

An unofficial, ad-free Android app for browsing Pinterest. No account needed.

[<img src="https://img.shields.io/badge/Get_it_on_GitHub-181717?style=for-the-badge&logo=github" alt="Get it on GitHub" height="44">](https://github.com/deutsia/pinfold/releases/latest)

[<img src="https://fdroid.gitlab.io/artwork/badge/get-it-on.png" alt="Get it on F-Droid" height="75">](https://f-droid.org/packages/com.deutsia.pinfold/)

<img src="assets/home.png" width="30%" alt="Find pictures you love, ad free">
<img src="assets/library.png" width="30%" alt="Save what you love">
<img src="assets/dark.png" width="30%" alt="Light, dark or black, in six colors">
</div>

## Features

- **Follow** topics, boards and people without an account
- **Search** for pictures, videos, boards and people
- **Local**: what you save, follow and look at is kept on your phone
- **Collections** that also open without a connection
- **Share** collections with other users with a link or file
- **Save** whole public boards, pictures and videos
- **Fewer AI pictures**: AI pictures are hidden by default
- **Light, dark and black** themes in six colors
- **App lock** and backups
- **18 languages**
- No ads, no trackers

## Privacy

**Pinfold is basically just local.** There is no Pinfold account. Your library, follows and history are only on your phone, unless you choose to share or back them up yourself.

Pictures come straight from Pinterest, which will see your IP address and what you search for, like any website. Pinfold sends no cookies. If you have previous activity with Pinterest on the same IP, Pinterest may very well be able to guess it's you from similar interests, IP, etc.

If you don't want that, turn on a [Binternet](https://github.com/AhwxOrg/Binternet) instance under Settings. It gets the pictures for you, and nothing goes to Pinterest directly while it is on. The people who run it see your searches, and your IP address too unless it is an I2P or Tor instance. Only searches and pictures work with it.

A shared link leads to a small [server](server/) of our own. It keeps the collection encrypted and can't read it. If you have qualms with this, just share via a file and everything is local.

The app lock covers the screen. It does not encrypt what you saved.

## Install

Get it on [F-Droid](https://f-droid.org/packages/com.deutsia.pinfold/), download the APK from [Releases](https://github.com/deutsia/pinfold/releases), or add this page to [Obtainium](https://github.com/ImranR98/Obtainium) to get updates. You need Android 8.0 or newer.

**Coming from 0.1.0?** Uninstall it first. The app has a new signing key, so Android can't update the old one, and what you saved there is lost.

### Verifying the release (optional)

Releases are signed with [Sigstore](https://www.sigstore.dev/). Download the `.apk` and the `.apk.sigstore` file from the same release, then run:

```sh
cosign verify-blob \
  --bundle pinfold-v0.2.17.apk.sigstore \
  --certificate-identity siewargottlichschon@gmail.com \
  --certificate-oidc-issuer https://github.com/login/oauth \
  pinfold-v0.2.17.apk
```

## FAQ

**Can I log in to Pinterest?**
No. You can save public boards into Pinfold instead.

**Why can't I do X with Binternet?**
Binternet can only search and show pictures. Additionally, AI pictures aren't hidden, and sharing by link is off while you use it. Turn the instance off to get everything back.

**Why do I still see AI pictures?**
Pinterest doesn't label all of them, so some still get through.

## Build

```sh
git clone https://github.com/deutsia/pinfold.git
cd pinfold
npm ci
npm run android:web
cd android
./gradlew :app:assembleDebug
```

You need Node 24, JDK 21 and the Android SDK.

## Donate

**Monero (XMR):**
```
82v1E5A3FiiVBeKentTguv83RbaHY6etLW4XTFkuFfzb9fGAetSiY6SeAttUSHqZ3XbnTHU1PzHSmGZn3dMfiBE35UgJMhq
```

## Credits

- [Binternet](https://github.com/AhwxOrg/Binternet) and [py3-pinterest](https://github.com/bstoilov/py3-pinterest)
- Built with [Svelte](https://svelte.dev), [Capacitor](https://capacitorjs.com) and [Claude Code](https://github.com/anthropics/claude-code)

## License

[GPL-3.0](LICENSE). Pinfold is an independent project, not affiliated with Pinterest. See [LEGAL.md](LEGAL.md).
