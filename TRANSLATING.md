# Translating Pinfold

English is the source. Pinfold also speaks Arabic, Burmese, Chinese (simplified), French, German, Hindi, Indonesian, Italian, Japanese, Korean, Persian, Portuguese (Brazil), Russian, Spanish, Turkish, Ukrainian and Vietnamese. These were translated by an AI, so corrections from native speakers are very welcome: change the two files of the language and nothing else. A new language needs the same two files, and no code.

| File | What is in it |
| --- | --- |
| `src/languages/en.json` | Nearly everything: screens, messages, spoken labels, topics |
| `android/app/src/main/res/values/strings.xml` | The few texts of the native screens: video player, app lock, title of the share list |

`en.json` is in the go-i18n v2 JSON format. Weblate knows it as "go-i18n v2 JSON file", and any text editor will do. `strings.xml` is Android's own format ("Android String Resource" in Weblate).

## The texts

```json
"all.cancel": "Cancel",
"count.pins": {
	"description": "Under a collection or a board.",
	"one": "{count} picture",
	"other": "{count} pictures"
}
```

- Translate the text, never the key on the left or `description`, which is a note for you. You can leave it out of your file.
- `{name}` stands for something the app puts in. Keep the word in the braces as it is and move it to where your language needs it. Numbers, dates and lists come in the form your language uses.
- For a text with a count, write every form your language has: `zero`, `one`, `two`, `few`, `many`, `other`. Which ones those are is in the [plural rules of Unicode](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html), and `npm test` names those that are missing.
- The `topic.*` texts are also what is searched on Pinterest. Pick words that people would type into its search.
- Pinfold, Pinterest and Binternet are names and stay. The tone is calm and friendly, in short sentences. What Pinterest calls a pin is a picture here.
- What is not translated yet shows in English.

## Add a language

With `xx` for its code, such as `de` or `pt-BR`:

1. Copy `src/languages/en.json` to `src/languages/xx.json` and translate it.
2. Copy `strings.xml` to `android/app/src/main/res/values-b+xx/strings.xml` (`values-b+pt+BR` for `pt-BR`, `values-in` for `id`). Translate it, leave out what is marked `translatable="false"`, but keep `language` and set it to `xx`. It tells the page which file belongs to this one.
3. Add `<locale android:name="xx" />` to `android/app/src/main/res/xml/locales_config.xml`. Android then offers the language in the settings of the app.
4. Run `npm test`. It says what does not fit together.

The app follows the language of the phone, or the one chosen for Pinfold in Android's settings. All languages are in the app; nothing is loaded from the internet. Languages written from right to left turn the screens around by themselves.

The store texts are in `fastlane/metadata/android/en-US`, one folder for each language.

## For developers

- `t('key', { place: value })` from `src/lib/i18n/index.svelte.ts` gives a text. Keys and places are checked by `npm run check`; run `npm run texts` after changing `en.json`.
- Write whole sentences into `en.json` and never join pieces of them. For a link or a bold word inside a sentence there is `pieces()`.
- `npm test` fails on words in the code, on missing and on unused keys.
- Two test languages show what was forgotten: `en-XA` is longer and accented, `ar-XB` runs from right to left. They are in `npm run dev` and in the browser tests, never in a build that ships. Try them with `__pinfold.device.setLanguage('ar-XB')` in the console of the browser. A debug build has Android's own versions of both for the native screens.
