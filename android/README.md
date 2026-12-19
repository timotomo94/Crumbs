# Crumbs for Android

The same Crumbs, as an app you install from a file. It exists for one reason: some recipe sites turn away every automated reader, so the web version has to ask you to paste the recipe's text. The app can open the page itself, in a real browser view on your phone, and read the recipe from there.

**Download:** <https://github.com/timotomo94/Crumbs/releases/download/android/crumbs.apk>

## Install it

1. On your Android phone, open the download link above.
2. Open the downloaded file `crumbs.apk`.
3. Android asks whether your browser may install apps. Allow it for this once ("Install unknown apps" → allow).
4. Tap **Install**. If Play Protect says it doesn't know the developer, choose **Install anyway**.

The app is not in the Play Store, which is why Android asks. Needs Android 8 or newer.

The app keeps its own recipe box. Cards saved in the browser version are not in it; share a card to yourself to move it over.

## What is different from the web version

- **Pasting a link opens the page for a moment.** You see the recipe site load, then it closes and the card appears. If the site shows an "are you human" check, answer it; Crumbs waits. **Use this page** takes the page as it is, **Cancel** stops.
- **Share to Crumbs.** In your browser, share a recipe page and pick Crumbs.
- Everything else is the site itself, so changes to Crumbs arrive without reinstalling.

A site can still refuse. Then Crumbs falls back to the public reader and, last, to pasted text, as in the browser.

## One-time setup (repository owner)

Android only installs an update over an app if both carry the same signature. The signature's key is worked out from one passphrase, which you store once as an encrypted secret:

1. Think up a long passphrase: 30 or more random characters, or six or more random words. A password manager's generator is ideal. Keep a copy there.
2. In the repository on GitHub: **Settings → Secrets and variables → Actions → New repository secret**.
3. Name: `CRUMBS_SIGNING_PASSPHRASE`. Secret: your passphrase. **Add secret.**
4. **Actions → Android app → Run workflow** (or merge any change under `android/`). A few minutes later the download link above works.

Do not change the passphrase afterwards. With a different one, the next build has a different signature, and phones refuse to install it over the old app (people would have to uninstall first, which empties their box).

### What is secret, and where it is

- **The passphrase** is the only secret. It exists in GitHub's encrypted secret store and wherever you kept your copy. It is not in this repository, and GitHub never shows it again, not even to you.
- **The signing key** is not stored anywhere. The build works it out from the passphrase each time (`signing/make_keystore.py`), signs the app, and deletes it. The same passphrase always gives the same key.
- **Everything in this repository is public**, including the script that makes the key. That is safe as long as the passphrase is long and random: the script deliberately makes each guess slow.
- Pull requests are only compiled. They never see the passphrase and nothing they build is published.

## How it works

`app/src/main/java/.../MainActivity.java` is the whole app: one screen with two browser views.

- The **app view** shows `https://timotomo94.github.io/Crumbs/` and nothing else; other links open in your browser. Only this view can talk to the phone, through a small bridge (`CrumbsNative`): read a page, share a link, keep the screen on while cooking.
- The **reader view** opens the recipe page when the site asks for it. It is an ordinary browser view with the phone's own user agent, shown on screen while it works. When the page has loaded, its HTML (without scripts and styles) is handed to the site, which builds the card exactly as it does in a browser (`src/native.js`, `src/import.js`).

The app asks for one permission: internet access.

## Build it yourself

Needs JDK 17 or newer, Gradle 8.9 or newer, and the Android SDK (platform 34).

```sh
cd android
gradle assembleDebug        # app/build/outputs/apk/debug/app-debug.apk
```

A debug build has a throwaway signature: it cannot be installed over the released app or the other way round.

To try the app against a copy of the site on your own computer (with the phone or emulator connected, `adb reverse tcp:8000 tcp:8000` makes the computer's port reachable as the phone's own `localhost`):

```sh
gradle assembleDebug -PappUrl=http://localhost:8000/ -PallowHttp=true
```
