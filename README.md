<div align="center">
<img width="160" height="160" src="icon.png" alt="">

# Pinfold

An unofficial, ad-free Android app for browsing Pinterest. No account needed.

[<img src="https://img.shields.io/badge/Get_it_on_GitHub-181717?style=for-the-badge&logo=github" alt="Get it on GitHub" height="44">](https://github.com/deutsia/pinfold/releases/latest)

<img src="assets/home.png" width="30%" alt="Find pictures you love, ad free">
<img src="assets/library.png" width="30%" alt="Keep them in collections">
<img src="assets/dark.png" width="30%" alt="Light, dark or black, in six colors">
</div>

## Features

- **Follow** topics, boards and people without an account
- **Search** for pictures, videos, boards and people
- **Collections** that also open without a connection
- **Share** a collection as an encrypted link or as a file
- **Save** whole public boards, and download pictures and videos
- **Fewer AI pictures**: the ones Pinterest labels are hidden unless you want them
- **Light, dark and black** themes in six colors
- **App lock** and backups
- **18 languages**
- No ads, no trackers

## Privacy

What you save and follow stays on your phone. Pictures come straight from Pinterest, which can see your IP address and what you search for, like any website. Pinfold sends no cookies, but the same follows can still show that it is you again.

If you don't want that, turn on a [Binternet](https://github.com/AhwxOrg/Binternet) instance under Settings. It gets the pictures for you, and nothing goes to Pinterest directly while it is on. The people who run it see your searches, and your IP address too unless it is an I2P or Tor instance. Only searches and pictures work with it.

A shared link leads to a small [server](server/) of our own. It keeps the collection encrypted and can't read it.

The app lock covers the screen. It does not encrypt what you saved.

## Install

Get the APK from [Releases](https://github.com/deutsia/pinfold/releases), or add this page to [Obtainium](https://github.com/ImranR98/Obtainium) to get updates. You need Android 8.0 or newer.

## FAQ

**Can I log in to Pinterest?**
No. You can save public boards into Pinfold instead.

**How do I use an I2P or Tor instance?**
Start an I2P app (HTTP proxy on port 4444) or a Tor app (SOCKS5 on port 9050), for example [InviZible Pro](https://invizible.net). Then add the `.i2p` or `.onion` address in Pinfold.

**Why do I still see AI pictures?**
Pinterest doesn't label all of them.

## Build

```sh
git clone https://github.com/deutsia/pinfold.git
cd pinfold
npm ci
npm run android:web
cd android
./gradlew :app:assembleDebug
```

You need Node 24, JDK 21 and the Android SDK. [BUILDING.md](BUILDING.md) has the details, and [TRANSLATING.md](TRANSLATING.md) explains how to help with a language.

## Donate

**Monero (XMR):**
```
82v1E5A3FiiVBeKentTguv83RbaHY6etLW4XTFkuFfzb9fGAetSiY6SeAttUSHqZ3XbnTHU1PzHSmGZn3dMfiBE35UgJMhq
```

## Credits

- [Binternet](https://github.com/AhwxOrg/Binternet) and [py3-pinterest](https://github.com/bstoilov/py3-pinterest), which showed how to read Pinterest
- Built with [Svelte](https://svelte.dev), [Capacitor](https://capacitorjs.com) and [Claude Code](https://github.com/anthropics/claude-code)

## License

[GPL-3.0](LICENSE). Pinfold is an independent project, not affiliated with Pinterest. See [LEGAL.md](LEGAL.md).
