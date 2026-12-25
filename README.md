# ui-drift

Checks whether one product keeps the same visual language on different platforms.

Version 0.1 covers web pages at desktop and phone sizes, Android screens, iOS Simulator screens, screenshots and source code.

## Use

Needs Node 20 or later and Google Chrome.

```bash
npm install
node cli/ui-drift.js scan https://example.com --viewport desktop --out results/desktop.json
node cli/ui-drift.js scan https://example.com --viewport phone --out results/phone.json
node cli/ui-drift.js compare results/desktop.json results/phone.json
node cli/ui-drift.js report Example=results/desktop.json,results/phone.json --out results/report.html
node cli/ui-drift.js capture results/home --app com.example.app
node cli/ui-drift.js android results/home --out results/android.json
node cli/ui-drift.js ios results/iphone --out results/ios.json
node cli/ui-drift.js image real-iphone.png --out results/ios.json
node cli/ui-drift.js source ./src --tokens theme.js
```

## Use it from Claude Code

This folder is also a Claude Code plugin. Run `npm install` here once, then start Claude Code in your own project:

```bash
claude --plugin-dir /path/to/ui-drift
```

Ask "does our login screen look the same on the web and on iPhone?", or run `/ui-drift:check`. Claude measures both sides, shows what differs, asks which differences are on purpose, and changes code only after you agree.

Differences you decide to keep go in `.ui-drift.json` in your project. They are hidden only while the colours stay exactly the same.

## What it checks

| Check | How |
|---|---|
| Contrast | Text against its background, WCAG 2 AA (4.5:1, or 3:1 for large text) |
| Consistency | Share of text and background colours that have a visually equal match on the other side |
| Hard-coded colours | Colour values in source code outside token files and CSS custom properties |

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

## Test

```bash
npm test
```

## License

Copyright 2026 Lisha Chen. Licensed under the [Apache License 2.0](LICENSE). Keep the [NOTICE](NOTICE) file when you redistribute this project.
