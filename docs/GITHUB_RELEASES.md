# Automatic Android releases

Commit `.github/workflows/android-release.yml` and the accompanying Gradle/script changes to this repository. Every push to `main` builds phone APKs and publishes a new GitHub Release. You can also run **Android APK release** manually from the Actions tab on `main`. Other branches do not publish releases.

The workflow installs Node 24, Temurin JDK 17, Android SDK/build tools 36 and NDK 27.1.12297006. It runs `npm ci`, TypeScript checking, the Gradle release build, and APK signature verification before publishing. The vendor AAR/JAR dependencies and Gradle wrapper are already tracked in this repository. GitHub's built-in token publishes releases with `contents: write`; no personal access token is needed. Repository/organization policies must permit Actions and these actions.

Each release contains a universal APK, ARM64 and ARMv7 APKs, versioned copies, and SHA-256 checksums. Releases start as drafts and become public/latest only after upload succeeds. A failing build leaves the previous download available. Concurrent publications are serialized; GitHub may replace an older pending run with a newer push while one build is active.

The stable web download URL is:

```text
https://github.com/anasmalikp/TestAndroidApp/releases/latest/download/WeaveBand-latest.apk
```

Set this as `VITE_APK_URL` in the web deployment. Each new release retains this asset name, so the website does not need rebuilding when a new APK is published. The first workflow run must complete before the URL works. Downloads inherit repository visibility: private repository releases require GitHub access; a public portal needs public APK hosting.

## Signing

With no signing secrets, CI uses the same tracked `android/app/debug.keystore` that the existing local release configuration uses. Those APKs remain compatible with builds signed by that key. Release notes identify this as the bundled development key, which is publicly known and unsuitable as a private production identity.

To use your private release keystore, add all four repository **Settings → Secrets and variables → Actions** secrets:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded binary keystore |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Signing alias |
| `ANDROID_KEY_PASSWORD` | Alias/key password |

The workflow fails if only some secrets are configured. It writes the key into the runner's temporary folder, passes passwords through environment variables, and removes the temporary key after the job. No credentials are committed. Use the existing installation's signing key to retain upgrade compatibility. Switching from the development key to a different private key requires reinstalling the app and can remove local app data.

Local builds continue using the existing key unless `WEAVEBAND_RELEASE_STORE_FILE`, `WEAVEBAND_RELEASE_STORE_PASSWORD`, `WEAVEBAND_RELEASE_KEY_ALIAS`, and `WEAVEBAND_RELEASE_KEY_PASSWORD` are supplied together.

## Versions and reruns

CI sets `WEAVEBAND_CI_VERSION` to `1000000 + GITHUB_RUN_NUMBER * 100 + GITHUB_RUN_ATTEMPT`. Both the versionCode and version-name suffix use this number. This gives successive runs and retries increasing versions, without committing generated version counters or creating push loops. The workflow supports attempts 1–99 and validates Android's versionCode limit. Release tags are `android-build-RUN-ATTEMPT`. If publication fails after a draft was created, rerun the workflow: it gets a fresh version/tag.

Normal local builds keep the original counter behavior. After installing a CI APK, a locally built APK with a lower counter cannot upgrade it; increase the local tracked counters above the installed CI code when switching distribution paths. If you recreate/rename the workflow and reset its run counter, choose a higher CI offset before publishing. Keep this workflow's filename stable.

The first real Android build and release publication must run in GitHub Actions after these files are pushed. No release has been published by the local setup itself.
