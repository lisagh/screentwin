# ScreenTwin

Checks that a website and its iOS and Android apps show the same labels in the same colors. It measures real rendered screens, lists what differs, helps find the cause in the code, and asks which differences are on purpose before anything is changed.

Ask, for example: "Does our login screen match on the web and in our Android app?"

## What it needs

Node 20 or later and Google Chrome. Android checks need adb. iOS checks need a Mac with Xcode.

## What it runs and fetches

- The measuring tool is the `screentwin` package from npm, version 0.3.0, run with `npx`. It brings two dependencies, `playwright-core` and `pngjs`. The assistant asks before fetching them the first time.
- The tool opens the pages you name in Google Chrome. For apps it takes screenshots with `adb` or `xcrun simctl`, and reads text in iOS screenshots with a small Swift script on your Mac.
- If you ask for it, `init` adds a short rule to `AGENTS.md` and `CLAUDE.md` after showing it to you.

## Your data

Results and screenshots stay in a folder on your computer. ScreenTwin has no server, account, analytics or upload. The assistant you use reads the results and may look at the screenshots. It never signs in or submits forms.

## Limits

It compares colors and text. It does not check layout or spacing.
