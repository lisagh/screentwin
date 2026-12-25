# ScreenTwin

Checks that your website and your iOS and Android apps still match: the same labels, in the same colors, with no broken text.

It covers web pages at desktop and phone sizes, Android screens, iOS Simulator screens, screenshots and source code.

## Example

The same button on a website and in an Android app:

```text
1 labels appear on both sides and could be measured: 1 different, 0 accepted, 0 the same
  DIFFERENT "I ALREADY HAVE AN ACCOUNT"  #1cb0f6 on #ffffff  |  #58cc02 on #fffffd
```

A difference is not always a mistake. ScreenTwin measures it, and you decide whether it is on purpose.

## Quick start

Needs Node 20 or later and Google Chrome.

```bash
npx screentwin scan https://example.com --viewport desktop --out desktop.json
npx screentwin scan https://example.com --viewport phone --out phone.json
npx screentwin compare desktop.json phone.json
```

## When to use it

- A button or text color is different on iOS, Android and the web, and you want to know where.
- Design tokens or themes may be out of sync between platforms.
- You changed a shared color and want to check every platform still matches.

It is not a pixel-by-pixel screenshot diff. It finds the same label on both sides and compares the text and background colors that were really drawn, so the two screens can have different sizes and layouts.

## Keep AI-written code consistent

ScreenTwin can add a short rule to your project's `AGENTS.md` and `CLAUDE.md`, so that an AI assistant checks the screens after it changes a shared color:

```bash
npx screentwin init path/to/project --web https://example.com --android com.example.app
```

It shows the rule and the files first, and changes them only when you add `--write`. Running it again updates the same section. To undo it, delete the section between the two `screentwin` markers.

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

Then start either one in your own project. The first check fetches the `screentwin` package from npm, and the assistant asks you before it does.

Ask "does our login screen look the same on the web and on iPhone?", or run `/screentwin:check` in Claude Code. The assistant measures both sides, shows what differs, asks which differences are on purpose, and changes code only after you agree.

Differences you decide to keep go in `.screentwin.json` in your project. They are hidden only while the colours stay exactly the same.

## Use it from the command line

Needs Node 20 or later and Google Chrome.

```bash
npx screentwin scan https://example.com --viewport desktop --out results/desktop.json
npx screentwin scan https://example.com --viewport phone --out results/phone.json
npx screentwin compare results/desktop.json results/phone.json
npx screentwin report Example=results/desktop.json,results/phone.json --out results/report.html
npx screentwin capture results/home --app com.example.app
npx screentwin android results/home --out results/android.json
npx screentwin ios results/iphone --out results/ios.json
npx screentwin image real-iphone.png --out results/ios.json
npx screentwin source ./src --tokens theme.js
```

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
- It never taps, types, signs in or submits forms on the pages and apps it checks.
- Results stay in the folder you choose. The tool has no server, account, analytics or upload. When you use it through Claude Code or Codex, that assistant reads the results and may look at the screenshots.
- It uses two packages from npm, pinned in `package-lock.json`: `playwright-core` to control Chrome and `pngjs` to read images.

## Limits

- Text over images, gradients and some layered backgrounds is reported as "not measured".
- Every background is checked against a screenshot. If they disagree, the item is not measured.
- It sees what is on the page when it loads, up to six screens down, signed out.
- A phone-size browser is not a native app.
- On Android, colours come from the screenshot, text size is estimated, and screens that block screenshots cannot be measured.
- iOS screens and other screenshots are read with Apple's on-device text recognition, so this part needs a Mac with Xcode's command line tools. Recognition can misread or merge words; those labels then do not match and are left out.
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
