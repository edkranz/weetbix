# Weetbix

A personal Mac build of [Yogurt](https://github.com/FrigadeHQ/yogurt), Frigade's private AI meeting notes app, under its own name and with its own updates. For what the app does, read [Yogurt's README](../README.md).

Download: [Weetbix for Mac](https://github.com/edkranz/weetbix/releases/latest/download/Weetbix-mac-arm64.dmg) (Apple silicon, macOS 14.4 or newer). Installed copies check this repository's Releases about once a day, and install a new version when you quit.

## What's different from Yogurt

- **Teams calls record by themselves.** There is no "Take notes?" card: recording starts when Teams uses the microphone and stops when the call ends. Other apps still ask. The list is `autoRecord` in `weetbix/config.json` (`"Teams"`, `"Zoom"`, `"Slack"`…, the names in `app/src/main/detect.ts`). Teams in a browser counts as the browser, so it still asks. Turning meeting reminders Off in Settings turns this off too.
- **It can only record and transcribe.** Settings → Storage → Models → "Summaries and Ask on this computer". Off, the notes model (4.8 GB) and the search model (0.3 GB) aren't downloaded or used, and you can remove them in the list below it. Ask is hidden, and an AI app connected in Settings → Connections → AI apps writes summaries and titles instead (`set_summary`, `rename_meeting`). Changing it restarts the app.

## How the fork stays easy to sync

No upstream file is changed. The fork only adds:

| File | What it does |
| --- | --- |
| `weetbix/config.json` | The name, app id, repository, Apple team and the apps that record by themselves |
| `weetbix/rebrand.mjs` | Renames a throwaway copy of the source at build time, and makes Teams calls record by themselves |
| `weetbix/localAi.mjs`, `weetbix/src/` | The switch that leaves out summaries and Ask |
| `weetbix/*.spec.ts` | Check both in each build |
| `weetbix/developer-id.pem` | The public half of the signing certificate, the one in every signed app |
| `weetbix/version.mjs` | Yogurt 0.3.119 becomes Weetbix 0.3.11900, then 0.3.11901… |
| `weetbix/build.sh` | Copies, renames, builds and signs the app |
| `.github/workflows/weetbix-release.yml` | Builds and publishes each push to `main` |

Keep it that way: put changes in `rebrand.mjs`, not in upstream's files. If upstream moves something the rename relies on, the build stops and says which rule to update.

## Get upstream's changes

Press **Sync fork → Update branch** on GitHub (never **Discard commits**, which removes the files above), or:

```sh
gh api -X POST repos/edkranz/weetbix/merge-upstream -f branch=main
```

That push starts a release.

## Build and sign on this Mac

```sh
sh weetbix/build.sh
```

Needs Node 24, pnpm, CMake, Xcode 26 and the Developer ID certificate in the keychain.

## Set up releases (once)

Add these repository secrets. Without them the workflow stops with a warning and publishes nothing.

| Secret | Value |
| --- | --- |
| `MAC_CERT_P12_BASE64` | The Developer ID Application certificate and its key, exported from Keychain Access as a `.p12`, in base64 |
| `MAC_CERT_PASSWORD` | The password chosen for that export |
| `ASC_KEY_P8` | The text of an App Store Connect API key (`AuthKey_….p8`), used only to notarize: a Team Key with the Developer role |
| `ASC_KEY_ID` | That key's ID |
| `ASC_ISSUER_ID` | The Issuer ID shown above the keys in App Store Connect, Users and Access, Integrations |

Upstream's workflows (Release, Announce, CI and the rest) are switched off with `gh workflow disable`, not deleted, so they don't conflict either.
