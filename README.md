# ScreenTwin

ScreenTwin is a free, open-source tool that checks whether your website and your iOS and Android apps show the same labels in the same colors.

![ScreenTwin compares a login page on desktop and phone. The "Log in" button is blue (#1a4fa0) on desktop but still green (#1f6f43) on phone, so the check fails.](docs/result.png)

This is a real result: a pull request changed the brand color, but one phone style still had the old one. [See the pull request that fails on purpose](https://github.com/lisagh/screentwin-example/pull/1), or [add the check to your own project](#check-every-pull-request).

Version 0.6.0 covers web pages at desktop and phone sizes, Android screens, iOS Simulator screens, screenshots and source code.

## When to use it

Use ScreenTwin when one product ships on more than one platform and you want to know if a shared color changed on only one of them. For example, the "Log in" button is blue on the web but still green in the Android app.

You do not need to write your own script that takes screenshots, finds the matching buttons and compares their colors. ScreenTwin does that, and fails the pull request when they differ.

Use something else to:

- **Find any visual change on one platform:** use a visual regression tool. It usually compares a screen with its own earlier version. ScreenTwin compares two platforms with each other.
- **Check layout, spacing, fonts or images:** ScreenTwin compares the colors of text and its background, and finds broken text such as "NaN".
- **Check screens behind a sign-in in CI:** ScreenTwin never signs in. From the command line, it can read an app screen that you have already opened.

## Example

The same button on a website and in an Android app:

```text
1 labels appear on both sides and could be measured: 1 different, 0 accepted, 0 the same
  DIFFERENT "I ALREADY HAVE AN ACCOUNT"  #1cb0f6 on #ffffff  |  #58cc02 on #fffffd
```

A difference is not always a mistake. ScreenTwin measures it, and you decide whether it is on purpose.

## Use it from Claude Code or Codex

Claude Code:

```bash
claude plugin marketplace add lisagh/screentwin
claude plugin install screentwin@lisagh-tools
```

Codex:

```bash
codex plugin marketplace add lisagh/screentwin
codex plugin add screentwin@lisagh-tools
```

Then start either one in your own project. Codex does not install the two npm packages, so on first use it asks to run `npm ci` in the plugin folder.

Ask "does our login screen look the same on the web and on iPhone?", or run `/screentwin:check` in Claude Code. The assistant measures both sides, shows what differs, asks which differences are on purpose, and changes code only after you agree.

Differences you decide to keep go in `.screentwin.json` in your project. They are hidden only while the colours stay exactly the same.

## Keep AI-written code consistent

ScreenTwin can add a short rule to your project's `AGENTS.md` and `CLAUDE.md`, so that an AI assistant checks the screens after it changes a shared color:

```bash
npx screentwin init path/to/project --web https://example.com --android com.example.app
```

It shows the rule and the files first, and changes them only when you add `--write`. Running it again updates the same section. To undo it, delete the section between the two `screentwin` markers.

## Check every pull request

ScreenTwin is also a GitHub Action. It compares your website with your Android or iOS app, or one web page at desktop and phone size. The check fails when the same label has a different color, or when text is broken, such as "NaN days left".

### Web pages

Save this as `.github/workflows/screentwin.yml`, and change the two commands and the addresses to match your project:

```yaml
name: ScreenTwin
on: pull_request
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: npm ci
      - run: npm start &
      - uses: lisagh/screentwin@v0.6.0
        with:
          pages: |
            Home: http://localhost:3000/
            Login: http://localhost:3000/login
      - uses: actions/upload-artifact@v7
        if: always()
        with:
          name: screentwin-results
          path: screentwin-results
```

### Android and iOS apps

Add `android` or `ios` to a line to compare the page with your app. Alone, it opens the app's first screen. With a link, such as `android:myapp://login`, it opens the screen that link leads to. ScreenTwin starts the emulator or Simulator, installs the app and opens the screen.

These two jobs go in the same workflow file. Change the build steps to match your project:

```yaml
  android:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: ./gradlew assembleDebug
      - uses: lisagh/screentwin@v0.6.0
        with:
          android-app: app/build/outputs/apk/debug/app-debug.apk
          pages: |
            Login: https://staging.example.com/login android:myapp://login
  ios:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v7
      - run: xcodebuild -scheme MyApp -sdk iphonesimulator -derivedDataPath build build
      - uses: lisagh/screentwin@v0.6.0
        with:
          ios-app: build/Build/Products/Debug-iphonesimulator/MyApp.app
          pages: |
            Login: https://staging.example.com/login ios:myapp://login
```

The Android job needs a Linux runner and an app that runs on x86_64. The iOS job needs a macOS runner and an app built for the Simulator. Both take longer than a web check, because a device has to start first.

### Results and settings

The results appear on the run's summary page. The last step keeps the screenshots; leave it out if you do not need them.

| Input | Default | Meaning |
|---|---|---|
| `pages` | required | One page per line: `Name: address`. Add a second address to compare two sites, such as `Login: https://shop.example.com/login https://admin.example.com/login`, or `android` or `ios` to compare with your app |
| `android-app` | none | Path of the built `.apk` |
| `ios-app` | none | Path of the `.app` folder built for the Simulator |
| `android-api-level` | `35` | Android version of the emulator |
| `fail-on` | `differences,broken-text` | Any of `differences`, `broken-text` and `contrast`, or `none` to report without failing |
| `viewport` | `desktop` for two sites, `phone` for an app | Browser size, when a line compares two things |
| `theme` | none | `light` or `dark`, for the pages and the app. Without it, pages are light and the device keeps its own setting. |
| `accepted` | `.screentwin.json` | File with the differences you decided to keep, and [labels to pair](#labels-with-different-words). The summary shows the text to paste for a difference |
| `results` | `screentwin-results` | Folder for measurements and screenshots |

- Start with `fail-on: none` to see what it finds first.
- A page that does not load, or has no labels to compare, always fails, so a pass means something was measured.
- It checks pages and screens that need no sign-in. It never taps or types.
- On iOS, use your app's own link scheme. A web address would open Safari.
- It needs a runner with Node 20 or later and Google Chrome, such as `ubuntu-latest`. If your workflow sets an older Node version, run ScreenTwin in a separate job.

### Labels with different words

ScreenTwin compares labels that have the same words. If a button says "Sign in with Google" on the web and "Continue with Google" in the app, list the two as a pair in `.screentwin.json`:

```json
{
  "pairs": [["Sign in with Google", "Continue with Google"]]
}
```

It never guesses pairs. If a pair is not found on any page, the result says so.

## Use it from the command line

Compare two screenshots, for example the same screen on iOS and Android. This needs Node 20 or later and a Mac with Xcode's command line tools:

```bash
npx screentwin compare ios.png android.png
```

The first time, `npx` asks before it downloads ScreenTwin from npm. Checking a website also needs Google Chrome. All commands:

```bash
npx screentwin scan https://example.com --viewport desktop --out results/desktop.json
npx screentwin scan https://example.com --viewport phone --out results/phone.json
npx screentwin compare results/desktop.json results/phone.json
npx screentwin scan https://example.com --theme dark --out results/dark.json
npx screentwin report Example=results/desktop.json,results/phone.json --out results/report.html
npx screentwin capture results/home --app com.example.app
npx screentwin android results/home --out results/android.json
npx screentwin ios results/iphone --out results/ios.json
npx screentwin image real-iphone.png --out results/ios.json
npx screentwin compare iphone.png android.png
npx screentwin source ./src --tokens theme.js
npx screentwin check "Home: https://example.com"
```

`compare` takes saved results, screenshots, or one of each, such as `compare results/phone.json iphone.png`. Reading screenshots needs a Mac.

### Compare many screens at once

Put the screenshots of each platform in their own folder, and give both files of a screen the same name:

```text
ios/login.png       android/login.png
ios/settings.png    android/settings.png
```

Then compare the two folders:

```bash
npx screentwin compare ios android
```

It lists the differences on each screen, and the files that have no partner in the other folder. Folders inside the two folders are included.

If your UI tests already open your screens, let them save the screenshots. If your screens open with links, ScreenTwin can take them itself, as shown below.

`compare` only lists what it finds. Add `--fail-on differences,broken-text` to make it exit with 1, for example in a script. It then also fails when a screen has no matching label or no partner.

### Compare your iOS and Android apps by link

Give each screen a name and the link that opens it in each app:

```bash
npx screentwin check "Login: ios:myapp://login android:myapp://login" "Account: ios:myapp://account android:myapp://account" --ios-app com.example.app --android-app com.example.app
```

It opens each screen in both apps, waits until it stops moving, compares the labels and exits with 1 when they differ. Without a link, `"Home: ios android"` opens the first screen.

- It needs a Mac, an iPhone Simulator and a running Android emulator or connected phone.
- `--ios-app` and `--android-app` take the identifier of an app that is already installed, or a built `.app` and `.apk` to install.
- Both apps are shown in their light theme. Add `--theme dark` to check the dark one.
- It closes and reopens the app but keeps its data. For a screen behind a sign-in, sign in by hand first.
- This works from the command line. The GitHub Action compares a website with one app at a time.

### Compare a design with the finished page

Export a frame from Figma, or any other design tool, as a PNG. Then give its file and the address of the page:

```bash
npx screentwin compare --design home.png https://example.com
```

It opens the page in a window as large as the design, and compares labels with the same words: their colors, and the size of their text. For a mobile app, give a screenshot instead of an address. This needs a Mac.

- If you exported the design at 2x, add `--scale 2`. A file name such as `home@2x.png` is enough.
- Text size is compared only here, because iOS and Android use different fonts. It finds changes of about 4% or more, such as 17 px instead of 16 px.
- A different font, weight or letter spacing also changes the width of the words, so it can be reported as a different size.
- Placeholder text that is not on the page is not compared. Spacing is not checked.
- A design often shows a chosen option that the page does not have when it opens. That is reported as a different color. To check that state, open it yourself and give a screenshot.
- A section that fills the window, such as a full-height header, becomes as tall as the design.

## What it checks

| Check | How |
|---|---|
| Contrast | Text against its background, WCAG 2 AA (4.5:1, or 3:1 for large text) |
| Consistency | Share of text and background colours that have a visually equal match on the other side |
| Hard-coded colours | Colour values in source code outside token files and CSS custom properties |

## What it runs and what it touches

- Opens the website you name in your installed Google Chrome, without your profile or sign-ins, scrolls it and takes screenshots.
- Android: runs `adb` to take a screenshot and read the text on the open screen. It writes one temporary file to the device and deletes it.
- iOS: runs `xcrun simctl` to take a Simulator screenshot, and `swift` to read its text on your Mac.
- With `theme`, `check` changes the light or dark setting of the emulator or Simulator, and puts the old setting back at the end.
- On Android, `check` closes a system message such as "System UI isn't responding" when it covers the app.
- It never taps, types, signs in or submits forms on the pages and apps it checks.
- Results stay in the folder you choose. The tool has no server, account, analytics or upload. When you use it through Claude Code or Codex, that assistant reads the results and may look at the screenshots.
- It uses two packages from npm, pinned in `package-lock.json`: `playwright-core` to control Chrome and `pngjs` to read images.

## Questions

### How do I check that my website and mobile app use the same colors?

Run ScreenTwin on the same screen of both. It finds the labels that appear on each side, measures their text and background colors, and lists the ones that differ. [Add it to your pull requests](#check-every-pull-request) or [run it from the command line](#use-it-from-the-command-line).

### How is this different from sharing design tokens?

Shared tokens are the source of the colors. ScreenTwin measures what users see on the screen. It catches a token that was not updated in one app, or a color that was written by hand.

### Does it work with React Native, Flutter, Swift or Kotlin?

It reads the finished screen, not the app's source code, so it does not depend on the framework. On Android it needs text that the system can report, which includes Flutter's descriptions. On iOS it reads the text from the screenshot.

### Can it check dark mode?

Yes, with `theme: dark`, if the site and the app follow the system setting.

### What if the button text is different on each platform?

List the two labels as a [pair](#labels-with-different-words).

### Does it upload my screenshots?

ScreenTwin has no server and uploads nothing. In GitHub Actions, the results are stored with your workflow run only if you keep the upload step.

## Limits

- Text over images, visible gradients and some layered backgrounds is not measured. If such a label is on both sides, the result lists it as "not measured", so check it by eye. A gradient too faint to see is treated as one color.
- Every background is checked against a screenshot. If they disagree, the item is not measured.
- It sees what is on the page when it loads, up to six screens down, signed out.
- A phone-size browser is not a native app.
- `theme` tells the page and the device which theme to use. A site or app that ignores that setting, or has its own switch, keeps its own colors.
- On Android, colours come from the screenshot, text size is estimated, and screens that block screenshots cannot be measured.
- iOS screens and other screenshots are read with Apple's on-device text recognition, so this part needs a Mac with Xcode's command line tools. Recognition can misread or merge words; those labels then do not match and are left out. An icon read as one extra letter or number, such as "4 Unpin", is ignored when the other side has "Unpin".
- When both sides are screenshots, a word that is much larger on one side, such as a page title and a menu item, is listed as "not compared". The same word in a similar size can still be two different elements, so check a surprising result against the screenshots.
- iPhone screenshots are converted from Display P3 to sRGB before colours are read.
- Compare matching screens. The overall percentages mean little when the two sides show different content; the label-by-label list is stronger evidence.
- A difference is not always a mistake. Platforms have their own conventions.
- CSS on other domains cannot be read, so variable counts are incomplete on many sites.

## Who's using ScreenTwin?

ScreenTwin sends no data back, so the only way to know is to hear from you. If it helped you, [post in Show and tell](https://github.com/lisagh/screentwin/discussions/new?category=show-and-tell): your project or team, which screens you compare, and what it found. A link to the project helps, if it is public.

Questions and ideas are welcome in [Discussions](https://github.com/lisagh/screentwin/discussions). For a wrong result, please [open an issue](https://github.com/lisagh/screentwin/issues).

## Test

```bash
npm test
```

## License

Copyright 2026 Lisha Chen. Licensed under the [Apache License 2.0](LICENSE). Keep the [NOTICE](NOTICE) file when you redistribute this project.
